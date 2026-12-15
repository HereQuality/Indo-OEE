import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Building2, CopyPlus, DownloadCloud, LayoutDashboard, LineChart, Plus, Table2, Trash2 } from "lucide-react";
import { Card, CardBody, Container, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import Select from "react-select";
import DeleteModal from "../Components/Common/DeleteModal";
import KpiGraphPanel from "../Components/Kpi/KpiGraphPanel";
import KpiSheet from "../Components/Kpi/KpiSheet";
import KpiDashboard from "../Components/Kpi/KpiDashboard";
import AddObjectivesModal from "../Components/Kpi/AddObjectivesModal";
import { HowItWorks, PeriodPicker } from "../Components/Kpi/kpiBits";
import { useAlert } from "../context/AlertContext";
import { MenuContext } from "../context/MenuContext";
import { useProcesses } from "../hooks/useProcesses";
import { applyKpiCarry, applyKpiStandard, deleteKpiObjective, getKpiCarryPlan, getKpiObjectives, getKpiStandardPlan, saveKpiMonthly } from "../api/kpi.api";
import { createDepartment, deleteDepartment } from "../api/departments.api";
import { useInvalidateDepartments } from "../hooks/useDepartments";
import { MONTHS, thisMonth, thisYear, unitOf, yearOptions } from "../utils/kpi";
import { cellKey, cellProblem, cellValue, dirtyCells, groupByDepartment, serverCellText, statusCounts } from "../utils/kpiDashboard";

/**
 * Data Entry › KPI — the company's KPI sheet, on the page. Ten departments
 * (HR, Production Casting, Purchase, QC, Store, Account, Sales, Production
 * Connectors, Engineering, SCM — the sheet's tabs, loaded with "Load from
 * KPI sheet"), each with its objectives for a year.
 *
 * The front shows the departments as cards side by side; a click opens that
 * department's own page (?department=<id> — Back returns to the cards):
 *
 *   Sheet      a department's grid — a row per month, a column per objective;
 *              type the month's figures and Save (a typed objective), or read
 *              the OK Qty summed from the data entries (an entries objective)
 *   Dashboard  every department, then each objective's target, latest and
 *              year figure, achievement, status and a Jan → Dec trend strip
 *   Graph      a line per objective (up to six by themselves; pick any others)
 */
const HELP = [
  "The department buttons at the top switch department; each shows its objectives, and a red number when some are Behind (hover for on track / near / behind). The page, view and month stay in the address, so Refresh or Back keeps them.",
  "Copy from last year (shown when last year has objectives this year doesn't): copies them with their unit, target, baseline, owner and remarks — never last year's figures. Super Admin can copy every department at once. Objectives already there are left alone.",
  "Dashboard figure boxes: Enter or ↓ moves to the next objective, ↑ to the one above, Esc undoes the typing; each box saves when you leave it.",
  "Add Objective: pick the department first, then type one objective or many (Add another) and save them together. Say where the figure comes from — typed each month (a %, Nos., Ratio, ₹, Days or Yes/No) or the OK Qty of ticked processes — which way is better, and the Target.",
  "Sheet: a row per month, a column per objective — the KPI sheet's layout. Type a month's figure in its box; the Save bar sends every change together. An entries objective's months are summed from the data entries and can't be typed.",
  "Achievement: higher is better → Figure ÷ Target; lower is better → on track at or under the target, else Target ÷ Figure. On track from 100%, Near from 80%, Behind below. A % or Ratio averages over the year; a count or amount adds up.",
  "Dashboard: every department with its objectives — target, latest month, year, achievement, status and a month-by-month trend strip. Chips narrow it to On track / Near / Behind / No data.",
  "Delete Department (shown when one department is picked) asks first, then takes that department off the KPI page and the department lists; its objectives stay stored with it. Operator Management › Department can bring it back.",
  "Load standard objectives makes the departments and objectives of the company's KPI sheet that aren't there yet — safe to run every new year. Nothing that exists is changed.",
  "Graph: up to six objectives draw by themselves (the first with figures); the Lines on the graph box adds or removes any. Each line reads in its own unit; the table under it has the exact figures.",
  "Download Excel is on each list, never at the top: a department's sheet card downloads that department (a row per month, a column per objective); the Dashboard downloads the objectives listed, one row each with all 12 months; the Graph downloads the lines shown, and as PDF too.",
];

const VIEWS = [
  { key: "sheet", label: "Sheet", icon: Table2 },
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "graph", label: "Graph", icon: LineChart },
];

const Kpi = () => {
  const toast = useAlert();
  const { currentPagePermissions = { view: true, create: true, edit: true, delete: true } } = useContext(MenuContext) || {};
  const { data: processes = [] } = useProcesses();

  const [year, setYearRaw] = useState(thisYear());
  // The picked department lives in the URL (?department=<id>) so a click on
  // a card is a page of its own and Back returns to the cards.
  const [searchParams, setSearchParams] = useSearchParams();
  const departmentId = searchParams.get("department") || "";
  // The view and month live there too, so a refresh or Back keeps them (and a link can be shared).
  const setParams = useCallback((changes, replace = false) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    Object.entries(changes).forEach(([k, v]) => { if (v === "" || v === null || v === undefined) next.delete(k); else next.set(k, String(v)); });
    return next;
  }, { replace }), [setSearchParams]);
  const setDepartmentId = useCallback((id, replace = false) => setParams({ department: id || "" }, replace), [setParams]);
  const view = VIEWS.some((v) => v.key === searchParams.get("view")) ? searchParams.get("view") : "dashboard";
  const setView = useCallback((v) => setParams({ view: v === "dashboard" ? "" : v }), [setParams]);
  // Departments opened by hand while "All departments" is listed (each starts closed so the page stays short).
  const [openDepts, setOpenDepts] = useState(() => new Set());
  const toggleDept = useCallback((d) => setOpenDepts((prev) => { const next = new Set(prev); const id = String(d._id); if (next.has(id)) next.delete(id); else next.add(id); return next; }), []);
  // The month picked on the right of the Department: the Dashboard's figure
  // column is that month's, typed straight in and saved by itself.
  const urlMonth = Number(searchParams.get("month"));
  const month = Number.isInteger(urlMonth) && urlMonth >= 1 && urlMonth <= 12 ? urlMonth : thisMonth();
  const setMonth = useCallback((m) => setParams({ month: m === thisMonth() ? "" : m }, true), [setParams]);
  const [fill, setFill] = useState({}); // { "<id>:<month>": text } being typed on the Dashboard
  const [fillState, setFillState] = useState({}); // { key: "saving" | "saved" | "<error text>" }
  const fillTimers = useRef({});
  const [data, setData] = useState({ objectives: [], departments: [], byDepartment: [], canAddAnyDepartment: false, standard: { missingDepartments: 0, missingObjectives: 0 }, carry: { fromYear: thisYear() - 1, missing: {} } });
  const [loading, setLoading] = useState(true);
  // The sheet's unsaved cells: { "<id>:<month>": text }.
  const [edits, setEdits] = useState({});
  const [savingCells, setSavingCells] = useState(false);
  const [modal, setModal] = useState({ open: false, existing: null, departmentId: "" });
  const [removeId, setRemoveId] = useState(null);
  const [deleting, setDeleting] = useState(false);
  // "Load from KPI sheet": the plan to confirm, for every department or one.
  const [standard, setStandard] = useState({ open: false, plan: null, department: null, busy: false });
  // "+ New department" — typed here, made in Operator Management › Department, picked at once.
  const [newDeptOpen, setNewDeptOpen] = useState(false);
  const [newDeptName, setNewDeptName] = useState("");
  const [newDeptRemark, setNewDeptRemark] = useState("");
  const [newDeptSaving, setNewDeptSaving] = useState(false);
  const invalidateDepartments = useInvalidateDepartments();

  const lastLoad = useRef(0);
  const load = async () => {
    setLoading(true);
    lastLoad.current = Date.now();
    try {
      const res = await getKpiObjectives({ year });
      const objectives = res?.data?.data || [];
      const departments = res?.data?.departments || [];
      setData({ objectives, departments, byDepartment: res?.data?.byDepartment || [], canAddAnyDepartment: !!res?.data?.canAddAnyDepartment, standard: res?.data?.standard || { missingDepartments: 0, missingObjectives: 0 }, carry: res?.data?.carry || { fromYear: year - 1, missing: {} } });
      if (!departmentId && departments.length === 1) setDepartmentId(String(departments[0]._id), true);
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not load KPI objectives");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { setEdits({}); load(); }, [year]); // eslint-disable-line react-hooks/exhaustive-deps

  const department = data.departments.find((d) => String(d._id) === departmentId);
  // A department id in the URL that isn't ours any more (deleted, no access) falls back to the cards.
  useEffect(() => { if (!loading && !departmentId && data.departments.length) setDepartmentId(String(data.departments[0]._id), true); }, [loading, departmentId, data.departments, setDepartmentId]);
  useEffect(() => { if (!loading && departmentId && data.departments.length && !department) setDepartmentId("", true); }, [loading, departmentId, department, data.departments.length, setDepartmentId]);
  const onFront = !departmentId;
  const objectives = useMemo(
    () => data.objectives.filter((o) => !departmentId || String(o.department?._id || o.department) === departmentId),
    [data, departmentId],
  );
  const countOf = (id) => data.objectives.filter((o) => String(o.department?._id || o.department) === String(id)).length;
  const departmentOptions = useMemo(
    () => [
      ...(data.departments.length > 1 ? [{ value: "", label: "← All departments", count: data.objectives.length }] : []),
      ...data.departments.map((d) => ({ value: String(d._id), label: d.departmentName, count: countOf(d._id) })),
    ],
    [data], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const groups = useMemo(() => groupByDepartment(data.objectives, data.departments, data.byDepartment), [data]);
  const shownGroups = useMemo(() => (departmentId ? groups.filter((g) => String(g.department._id) === departmentId) : groups), [groups, departmentId]);
  const folding = !departmentId && shownGroups.length > 1;

  // ── the sheet's typed cells ──
  const dirty = useMemo(() => dirtyCells(edits, data.objectives), [edits, data.objectives]);
  const byId = useMemo(() => new Map(data.objectives.map((o) => [String(o._id), o])), [data.objectives]);
  const badCells = useMemo(() => dirty.filter((c) => cellProblem(c.value ?? "", unitOf(byId.get(c.id)))).length, [dirty, byId]);
  const onCell = (o, month, text) => setEdits((e) => ({ ...e, [cellKey(o._id, month)]: text }));
  const saveCells = async () => {
    if (badCells) return toast.error(`${badCells} cell${badCells === 1 ? " has" : "s have"} a value that isn't a number — fix the red cell${badCells === 1 ? "" : "s"} first`);
    setSavingCells(true);
    try {
      const res = await saveKpiMonthly(dirty.map((c) => ({ id: c.id, month: c.month, value: c.value === null ? null : cellValue(c.value, unitOf(byId.get(c.id))) })));
      toast.success(res?.data?.message || "Saved");
      setEdits({});
      await load();
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not save the figures");
    } finally {
      setSavingCells(false);
    }
  };
  // ── the Dashboard's month column: autosaved cell by cell ──
  const commitFill = async (o, m, text) => {
    const key = cellKey(o._id, m);
    clearTimeout(fillTimers.current[key]);
    const unit = unitOf(o);
    const t = String(text ?? "").trim();
    const current = byId.get(String(o._id)) || o;
    if (t === serverCellText(current, m)) { setFill((f) => { const n = { ...f }; delete n[key]; return n; }); setFillState((st) => { const n = { ...st }; delete n[key]; return n; }); return; }
    const problem = cellProblem(t, unit);
    if (problem) return setFillState((st) => ({ ...st, [key]: problem }));
    setFillState((st) => ({ ...st, [key]: "saving" }));
    try {
      await saveKpiMonthly([{ id: o._id, month: m, value: t === "" ? null : cellValue(t, unit) }]);
      setFillState((st) => ({ ...st, [key]: "saved" }));
      await load();
      setFill((f) => { const n = { ...f }; delete n[key]; return n; });
      setTimeout(() => setFillState((st) => { if (st[key] !== "saved") return st; const n = { ...st }; delete n[key]; return n; }), 2500);
    } catch (ex) {
      const msg = ex?.response?.data?.message || "Could not save";
      setFillState((st) => ({ ...st, [key]: msg }));
      toast.error(msg);
    }
  };
  const onFill = (o, m, text) => {
    const key = cellKey(o._id, m);
    setFill((f) => ({ ...f, [key]: text }));
    setFillState((st) => { if (!st[key]) return st; const n = { ...st }; delete n[key]; return n; });
    clearTimeout(fillTimers.current[key]);
    fillTimers.current[key] = setTimeout(() => commitFill(o, m, text), 900);
  };
  useEffect(() => () => Object.values(fillTimers.current).forEach(clearTimeout), []);
  const monthHasData = useMemo(() => MONTHS.map((_, i) => objectives.some((o) => o.months?.[i]?.value !== null && o.months?.[i]?.value !== undefined)), [objectives]);
  const monthOptions = MONTHS.map((label, i) => ({ value: i + 1, label: `${label} ${year}${monthHasData[i] ? " ·" : ""}` }));

  useEffect(() => {
    if (!dirty.length) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty.length]);

  // A new year clears the sheet's unsaved cells — ask first.
  const setYear = (y) => {
    if (y === year) return;
    if (dirty.length && !window.confirm(`${dirty.length} figure${dirty.length === 1 ? " is" : "s are"} typed on the Sheet but not saved. Change the year and lose ${dirty.length === 1 ? "it" : "them"}?`)) return;
    setYearRaw(y);
  };

  // Back on this tab after a while: fetch again, so figures typed by others show
  // (never while something typed here is waiting to be saved).
  const pendingFill = Object.keys(fill).length;
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState !== "visible" || loading || dirty.length || pendingFill) return;
      if (Date.now() - lastLoad.current > 60000) load();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [loading, dirty.length, pendingFill]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Copy from last year (targets kept, no figures) ──
  const carryHere = department ? data.carry?.missing?.[String(department._id)] || 0 : 0;
  const carryAll = Object.values(data.carry?.missing || {}).reduce((a, n) => a + n, 0);
  const [carry, setCarry] = useState({ open: false, scope: "", plan: null, busy: false });
  const openCarry = async (scope) => {
    setCarry({ open: true, scope, plan: null, busy: true });
    try {
      const res = await getKpiCarryPlan({ year, department: scope });
      setCarry({ open: true, scope, plan: res?.data?.data || { objectives: [] }, busy: false });
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not read last year's objectives");
      setCarry({ open: false, scope: "", plan: null, busy: false });
    }
  };
  const applyCarry = async () => {
    setCarry((c) => ({ ...c, busy: true }));
    try {
      const res = await applyKpiCarry({ year, department: carry.scope });
      toast.success(res?.data?.message || "Copied");
      setCarry({ open: false, scope: "", plan: null, busy: false });
      await load();
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not copy the objectives");
      setCarry((c) => ({ ...c, busy: false }));
    }
  };

  const addDepartment = async () => {
    const name = newDeptName.trim();
    if (!name) return toast.error("Type the department name");
    setNewDeptSaving(true);
    try {
      const res = await createDepartment({ departmentName: name, remark: newDeptRemark.trim(), isActive: true });
      const made = res?.data?.data;
      toast.success(`Department "${name}" added`);
      setNewDeptName("");
      setNewDeptRemark("");
      setNewDeptOpen(false);
      invalidateDepartments();
      await load();
      if (made?._id) {
        setDepartmentId(String(made._id));
        if (modal.open) setModal((m) => ({ ...m, departmentId: String(made._id) }));
      }
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not add the department");
    } finally {
      setNewDeptSaving(false);
    }
  };

  const openAdd = (dept) => setModal({ open: true, existing: null, departmentId: dept?._id ? String(dept._id) : departmentId });
  const openEdit = (o) => setModal({ open: true, existing: o, departmentId: String(o.department?._id || o.department) });
  const onSaved = async (savedYear, savedDept) => {
    if (Number(savedYear) !== year) setYear(Number(savedYear));
    else await load();
    if (savedDept && savedDept !== departmentId && departmentId) setDepartmentId(savedDept);
  };

  // ── Delete department (asks first) ──
  const [deptRemove, setDeptRemove] = useState({ open: false, busy: false });
  const removeDepartment = async () => {
    if (!department) return;
    setDeptRemove({ open: true, busy: true });
    try {
      await deleteDepartment(department._id);
      toast.success(`Department "${department.departmentName}" deleted`);
      setDeptRemove({ open: false, busy: false });
      setDepartmentId("");
      setEdits({});
      invalidateDepartments();
      await load();
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not delete the department");
      setDeptRemove({ open: true, busy: false });
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await deleteKpiObjective(removeId);
      toast.success("Objective deleted");
      setRemoveId(null);
      await load();
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not delete the objective");
    } finally {
      setDeleting(false);
    }
  };

  // ── Load from KPI sheet ──
  const openStandard = async (dept) => {
    setStandard({ open: true, plan: null, department: dept || null, busy: true });
    try {
      const res = await getKpiStandardPlan({ year, ...(dept?._id ? { department: dept._id } : {}) });
      setStandard({ open: true, plan: res?.data?.data || { departments: [], objectives: [] }, department: dept || null, busy: false });
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not read the standard set");
      setStandard({ open: false, plan: null, department: null, busy: false });
    }
  };
  const applyStandard = async () => {
    setStandard((s) => ({ ...s, busy: true }));
    try {
      const res = await applyKpiStandard({ year, ...(standard.department?._id ? { department: standard.department._id } : {}) });
      toast.success(res?.data?.message || "Loaded");
      setStandard({ open: false, plan: null, department: null, busy: false });
      invalidateDepartments();
      await load();
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not load the standard set");
      setStandard((s) => ({ ...s, busy: false }));
    }
  };
  const standardMissingFor = (dept) => {
    const name = String(dept?.departmentName || "").trim().toLowerCase();
    return standard.plan ? standard.plan.objectives.filter((o) => o.department.toLowerCase() === name).length : data.standard.missingObjectives > 0 ? 1 : 0;
  };

  const canLoadStandard = currentPagePermissions.create && (data.canAddAnyDepartment ? data.standard.missingDepartments + data.standard.missingObjectives > 0 : data.standard.missingObjectives > 0);

  const actionBar = (
        <div className="d-flex flex-wrap align-items-center gap-2 kpi-hero__actions">
          {!onFront && (
            <div className="btn-group btn-group-sm" role="group" aria-label="View">
              {VIEWS.map((v) => (
                <button key={v.key} type="button" className={`btn ${view === v.key ? "btn-primary" : "btn-outline-primary"} d-inline-flex align-items-center gap-1`} onClick={() => setView(v.key)} aria-pressed={view === v.key} data-testid={`kpi-view-${v.key}`}>
                  <v.icon size={15} /> {v.label}
                </button>
              ))}
            </div>
          )}
          {canLoadStandard && (
            <button type="button" className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1" onClick={() => openStandard(data.canAddAnyDepartment ? null : department)} disabled={!data.canAddAnyDepartment && !department} title="Make the departments and objectives of the company's KPI sheet that aren't there yet" data-testid="kpi-load-standard">
              <DownloadCloud size={16} /> Load standard objectives
            </button>
          )}
          {currentPagePermissions.create && (carryHere > 0 || (onFront && data.canAddAnyDepartment && carryAll > 0)) && (
            <button type="button" className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1" onClick={() => openCarry(department ? String(department._id) : "all")} title={`Copy ${data.carry.fromYear}'s objectives into ${year} — targets, units and owners kept, no figures`} data-testid="kpi-carry">
              <CopyPlus size={16} /> Copy from {data.carry.fromYear}
            </button>
          )}
          {data.canAddAnyDepartment && (
            <button type="button" className="btn btn-success btn-sm d-inline-flex align-items-center gap-1" onClick={() => setNewDeptOpen(true)} title="Make a new department — it is saved in Operator Management › Department and picked here at once" data-testid="kpi-add-department">
              <Building2 size={16} /> Add Department
            </button>
          )}
          {data.canAddAnyDepartment && currentPagePermissions.delete && department && (
            <button type="button" className="btn btn-outline-danger btn-sm d-inline-flex align-items-center gap-1" onClick={() => setDeptRemove({ open: true, busy: false })} title={`Delete the department "${department.departmentName}" — it asks first`} data-testid="kpi-delete-department">
              <Trash2 size={16} /> Delete Department
            </button>
          )}
          {currentPagePermissions.create && (
            <button type="button" className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1" onClick={() => openAdd()} disabled={!data.departments.length && !data.canAddAnyDepartment} title="Add one objective or many to a department" data-testid="kpi-add-objective">
              <Plus size={16} /> Add Objective
            </button>
          )}
        </div>
  );

  const deptPills = data.departments.length > 0 && (
    <div className="kpi-hero__depts" role="group" aria-label="Departments" data-testid="kpi-dept-pills">
      {groups.map(({ department: d, objectives }) => {
        const c = statusCounts(objectives);
        return (
          <button key={d._id} type="button" className={`kpi-hero__dept ${String(d._id) === departmentId ? "is-active" : ""} ${c.Behind ? "has-behind" : ""}`} onClick={() => setDepartmentId(String(d._id))} aria-pressed={String(d._id) === departmentId} title={`${d.departmentName} · ${year}: ${objectives.length} objective${objectives.length === 1 ? "" : "s"} — ${c["On track"]} on track, ${c.Near} near, ${c.Behind} behind`} data-testid="kpi-dept-pill">
            <em className="kpi-hero__dept-name">{d.departmentName}</em>
            {c.Behind > 0 && <i className="kpi-hero__dept-alert" aria-label={`${c.Behind} behind`}>{c.Behind}</i>}
            <span>{objectives.length}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <Container fluid className="px-2 px-md-3 kpi-page">
      {!onFront && (
        <div className="kpi-hero kpi-hero--dept mb-3" data-testid="kpi-dept-hero">
          <div className="kpi-hero__avatar" aria-hidden="true">{(department?.departmentName || "?").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</div>
          <div className="min-w-0">
            <h4 className="mb-0 text-truncate">{`KPI · ${department?.departmentName || "…"}`}</h4>
            <div className="small kpi-hero__sub">{`${department?.departmentName || "This department"}'s objectives, month by month — the KPI sheet on the page`}</div>
          </div>
          {deptPills}
          {actionBar}
        </div>
      )}
      {onFront && (
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
          <div className="min-w-0">
            <h4 className="mb-0 text-truncate">KPI</h4>
            <div className="text-muted small">Department objectives, month by month — click a department to open its KPI sheet</div>
          </div>
        </div>
      )}
      <HowItWorks storageKey="kpi-help" items={HELP} />

      {onFront && (
        <>
          <div className="kpi-hero mb-3" data-testid="kpi-hero">
            <div className="kpi-hero__main">
              <PeriodPicker years={yearOptions(data.objectives.map((o) => o.year))} year={year} onYear={setYear} />
            </div>
            {data.departments.length === 0 ? (
              <div className="kpi-hero__note">
                {loading ? "Loading…" : data.canAddAnyDepartment ? <>No department yet — click <strong>Load standard objectives</strong> for the company's ten, or Add Department.</> : "No department on your Employee record yet — ask the Super Admin."}
              </div>
            ) : (
              <div className="kpi-hero__stats">
                <div><strong>{data.departments.length}</strong><span>department{data.departments.length === 1 ? "" : "s"}</span></div>
                <div><strong>{data.objectives.length}</strong><span>objective{data.objectives.length === 1 ? "" : "s"} in {year}</span></div>
                <div><strong>{data.objectives.reduce((a, o) => a + (o.monthsWithData || 0), 0)}</strong><span>month figures filled</span></div>
                <div className="kpi-hero__tip">Pick a department to open its objectives</div>
              </div>
            )}
            {actionBar}
            {deptPills}
          </div>
        </>
      )}

      {!onFront && (
      <Card className="mb-3 border-0 shadow-sm">
        <CardBody className="py-2">
          <div className="kpi-period mb-2">
            <PeriodPicker years={yearOptions(data.objectives.map((o) => o.year))} year={year} onYear={setYear} />
            <div className="min-w-0" style={{ flex: "1 1 260px", maxWidth: 420 }}>
              <div className="kpi-period__label">Department</div>
              {data.departments.length === 0 ? (
                <div className="text-muted small">{loading ? "Loading…" : "No department"}</div>
              ) : (
                <Select
                  classNamePrefix="select"
                  aria-label="Department"
                  isSearchable
                  options={departmentOptions}
                  value={departmentOptions.find((o) => o.value === departmentId) || departmentOptions[0]}
                  onChange={(picked) => setDepartmentId(picked?.value || "")}
                  placeholder="Select department…"
                  noOptionsMessage={() => "No department matches"}
                  formatOptionLabel={(o) => (
                    <span className="d-flex justify-content-between align-items-center gap-2">
                      <span className="text-truncate">{o.label}</span>
                      <span className="badge bg-secondary-subtle text-secondary-emphasis">{o.count}</span>
                    </span>
                  )}
                />
              )}
            </div>
            {data.departments.length > 0 && (
              <div className="min-w-0" style={{ flex: "0 1 200px" }}>
                <div className="kpi-period__label">Month</div>
                <Select
                  classNamePrefix="select"
                  aria-label="Month"
                  isSearchable={false}
                  options={monthOptions}
                  value={monthOptions.find((o) => o.value === month)}
                  onChange={(picked) => setMonth(picked?.value || thisMonth())}
                  formatOptionLabel={(o) => <span>{o.label.replace(" ·", "")}{o.label.endsWith("·") && <span className="badge bg-success-subtle text-success-emphasis ms-2" title="Has figures">●</span>}</span>}
                />
              </div>
            )}
          </div>
          {data.departments.length > 0 && (
            <div className="text-muted small mt-1">{currentPagePermissions.edit ? "Type this month's figures in the list below — each saves by itself." : "The list below shows this month's figures."}</div>
          )}
        </CardBody>
      </Card>
      )}

      {!onFront && view === "sheet" && data.departments.length > 0 && (
        <>
          {shownGroups.map((g) => (
            <KpiSheet
              key={g.department._id}
              year={year}
              month={month}
              department={g.department}
              objectives={g.objectives}
              edits={edits}
              onCell={onCell}
              canEdit={currentPagePermissions.edit}
              canDelete={currentPagePermissions.delete}
              onEdit={openEdit}
              onDelete={(o) => setRemoveId(o._id)}
              onAdd={currentPagePermissions.create ? openAdd : null}
              onLoadStandard={currentPagePermissions.create ? openStandard : null}
              standardMissing={standardMissingFor(g.department)}
              collapsed={folding && !openDepts.has(String(g.department._id))}
              onToggle={folding ? toggleDept : undefined}
            />
          ))}
        </>
      )}

      {!onFront && view === "dashboard" && data.departments.length > 0 && (
        <KpiDashboard
          year={year}
          month={month}
          fill={fill}
          fillState={fillState}
          onFill={onFill}
          onFillCommit={commitFill}
          groups={shownGroups}
          canEdit={currentPagePermissions.edit}
          canDelete={currentPagePermissions.delete}
          onEdit={openEdit}
          onDelete={(o) => setRemoveId(o._id)}
          onOpenSheet={(d) => { setDepartmentId(String(d._id)); setView("sheet"); }}
          onAdd={currentPagePermissions.create ? openAdd : null}
          collapsible={folding}
          openIds={openDepts}
          onToggle={toggleDept}
        />
      )}

      {!onFront && view === "graph" && data.departments.length > 0 && (
        <KpiGraphPanel year={year} objectives={objectives} departmentName={department?.departmentName || ""} loading={loading} />
      )}

      {!onFront && dirty.length > 0 && (
        <div className="kpi-savebar" role="status" data-testid="kpi-savebar">
          <div>
            <strong>{dirty.length} change{dirty.length === 1 ? "" : "s"}</strong> on the Sheet not saved yet
            {badCells > 0 && <span className="ms-2 text-warning">· {badCells} cell{badCells === 1 ? "" : "s"} not a number</span>}
          </div>
          <div className="d-flex gap-2">
            <button type="button" className="btn btn-sm btn-outline-light" onClick={() => setEdits({})} disabled={savingCells}>Discard</button>
            <button type="button" className="btn btn-sm btn-success" onClick={saveCells} disabled={savingCells || badCells > 0} data-testid="kpi-save-cells">{savingCells ? "Saving…" : "Save figures"}</button>
          </div>
        </div>
      )}

      <AddObjectivesModal
        isOpen={modal.open}
        toggle={() => setModal((m) => ({ ...m, open: false }))}
        year={year}
        departments={data.departments}
        departmentId={modal.departmentId}
        canAddAnyDepartment={data.canAddAnyDepartment}
        processes={processes}
        existing={modal.existing}
        onSaved={onSaved}
        onAddDepartment={() => setNewDeptOpen(true)}
      />

      <Modal isOpen={newDeptOpen} toggle={() => setNewDeptOpen(false)} centered>
        <ModalHeader toggle={() => setNewDeptOpen(false)}>Add Department</ModalHeader>
        <ModalBody>
          <div className="mb-3">
            <Label htmlFor="kpi-new-dept" className="mb-1">Department name <span className="text-danger">*</span></Label>
            <Input id="kpi-new-dept" value={newDeptName} autoFocus maxLength={100} onChange={(e) => setNewDeptName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addDepartment(); } }} placeholder="e.g. Production, Quality, Sales" />
          </div>
          <div className="mb-1">
            <Label htmlFor="kpi-new-dept-remark" className="mb-1">Remark</Label>
            <Input id="kpi-new-dept-remark" value={newDeptRemark} maxLength={200} onChange={(e) => setNewDeptRemark(e.target.value)} placeholder="Optional" />
          </div>
          <div className="text-muted small mt-2">The department is saved in Operator Management › Department and selected here at once. To give people access to it, add it on their Employee record.</div>
        </ModalBody>
        <ModalFooter>
          <button type="button" className="btn btn-light" onClick={() => setNewDeptOpen(false)} disabled={newDeptSaving}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={addDepartment} disabled={newDeptSaving}>{newDeptSaving ? "Adding…" : "Add Department"}</button>
        </ModalFooter>
      </Modal>

      <Modal isOpen={standard.open} toggle={() => !standard.busy && setStandard({ open: false, plan: null, department: null, busy: false })} centered scrollable>
        <ModalHeader toggle={() => !standard.busy && setStandard({ open: false, plan: null, department: null, busy: false })}>Load from the KPI sheet · {year}</ModalHeader>
        <ModalBody>
          {!standard.plan ? <div className="text-muted">Checking what's missing…</div> : (
            <>
              <p className="small mb-2">
                The company's KPI sheet has {standard.plan.set?.length || 10} departments and {standard.plan.set?.reduce((a, d) => a + d.objectives, 0)} objectives. {standard.department ? `For ${standard.department.departmentName}` : "Across them"}, this will add what isn't there yet for {year} — nothing that exists is changed:
              </p>
              {standard.plan.departments.length > 0 && (
                <div className="mb-2">
                  <div className="fw-semibold small">{standard.plan.departments.length} new department{standard.plan.departments.length === 1 ? "" : "s"}</div>
                  <div className="d-flex flex-wrap gap-1 mt-1">{standard.plan.departments.map((d) => <span key={d} className="badge bg-dark-subtle text-dark-emphasis">{d}</span>)}</div>
                </div>
              )}
              {standard.plan.objectives.length > 0 ? (
                <div>
                  <div className="fw-semibold small">{standard.plan.objectives.length} new objective{standard.plan.objectives.length === 1 ? "" : "s"}, typed each month, with no target yet</div>
                  <ul className="small mb-0 mt-1 ps-3" style={{ maxHeight: 280, overflow: "auto" }}>
                    {[...new Set(standard.plan.objectives.map((o) => o.department))].map((dept) => (
                      <li key={dept}><strong>{dept}</strong>: {standard.plan.objectives.filter((o) => o.department === dept).map((o) => `${o.objective} (${o.unit})`).join(", ")}</li>
                    ))}
                  </ul>
                  <div className="text-muted small mt-2">Set each objective's Target afterwards with its Edit button — until then its figures are tracked without a status.</div>
                </div>
              ) : standard.plan.departments.length === 0 && <div className="text-success small">Everything from the KPI sheet is already there for {year}.</div>}
            </>
          )}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="btn btn-light" onClick={() => setStandard({ open: false, plan: null, department: null, busy: false })} disabled={standard.busy}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={applyStandard} disabled={standard.busy || !standard.plan || (!standard.plan.departments.length && !standard.plan.objectives.length)} data-testid="kpi-load-standard-apply">{standard.busy ? "Working…" : "Add them"}</button>
        </ModalFooter>
      </Modal>

      <Modal isOpen={carry.open} toggle={() => !carry.busy && setCarry({ open: false, scope: "", plan: null, busy: false })} centered scrollable>
        <ModalHeader toggle={() => !carry.busy && setCarry({ open: false, scope: "", plan: null, busy: false })}>Copy {data.carry.fromYear} objectives into {year}</ModalHeader>
        <ModalBody>
          {data.canAddAnyDepartment && department && carryAll > carryHere && (
            <div className="btn-group btn-group-sm mb-3" role="group" aria-label="Which departments">
              <button type="button" className={`btn ${carry.scope !== "all" ? "btn-primary" : "btn-outline-primary"}`} onClick={() => openCarry(String(department._id))} disabled={carry.busy}>{department.departmentName} ({carryHere})</button>
              <button type="button" className={`btn ${carry.scope === "all" ? "btn-primary" : "btn-outline-primary"}`} onClick={() => openCarry("all")} disabled={carry.busy}>Every department ({carryAll})</button>
            </div>
          )}
          {!carry.plan ? <div className="text-muted">Reading {data.carry.fromYear}…</div> : carry.plan.objectives.length === 0 ? (
            <div className="text-success small">Every {data.carry.fromYear} objective is already in {year}.</div>
          ) : (
            <>
              <p className="small mb-2">These {carry.plan.objectives.length} objective{carry.plan.objectives.length === 1 ? "" : "s"} of {data.carry.fromYear} aren't in {year} yet. They are copied with their unit, which way is better, target, baseline, owner and remarks — <strong>not</strong> {data.carry.fromYear}'s figures. Objectives already in {year} are not touched.</p>
              <ul className="small mb-0 ps-3" style={{ maxHeight: 300, overflow: "auto" }}>
                {[...new Set(carry.plan.objectives.map((o) => o.department))].map((dept) => (
                  <li key={dept} className="mb-1"><strong>{dept}</strong>: {carry.plan.objectives.filter((o) => o.department === dept).map((o) => `${o.objective}${o.target !== null && o.target !== undefined ? ` (target ${o.target} ${o.unit})` : ""}`).join(", ")}</li>
                ))}
              </ul>
              <div className="text-muted small mt-2">Change a target for {year} afterwards with the objective's Edit button.</div>
            </>
          )}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="btn btn-light" onClick={() => setCarry({ open: false, scope: "", plan: null, busy: false })} disabled={carry.busy}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={applyCarry} disabled={carry.busy || !carry.plan?.objectives.length} data-testid="kpi-carry-apply">{carry.busy && carry.plan ? "Copying…" : `Copy ${carry.plan?.objectives.length || ""} objective${carry.plan?.objectives.length === 1 ? "" : "s"}`}</button>
        </ModalFooter>
      </Modal>

      <DeleteModal show={!!removeId} handleDelete={remove} toggle={() => setRemoveId(null)} disabled={deleting} />

      <Modal isOpen={deptRemove.open} toggle={() => !deptRemove.busy && setDeptRemove({ open: false, busy: false })} centered>
        <ModalHeader toggle={() => !deptRemove.busy && setDeptRemove({ open: false, busy: false })}>Delete department</ModalHeader>
        <ModalBody>
          <p className="mb-2">Delete <strong>{department?.departmentName}</strong>?</p>
          <ul className="small text-muted mb-0 ps-3">
            <li>It leaves the KPI page and every department dropdown at once.</li>
            <li>Its {objectives.length} objective{objectives.length === 1 ? "" : "s"} for {year} and their typed figures stay stored, hidden with it.</li>
            <li>Operator Management › Department can make it Active again, or delete it there a second time to remove it for good.</li>
          </ul>
        </ModalBody>
        <ModalFooter>
          <button type="button" className="btn btn-light" onClick={() => setDeptRemove({ open: false, busy: false })} disabled={deptRemove.busy}>Cancel</button>
          <button type="button" className="btn btn-danger" onClick={removeDepartment} disabled={deptRemove.busy} data-testid="kpi-delete-department-confirm">{deptRemove.busy ? "Deleting…" : "Yes, delete it"}</button>
        </ModalFooter>
      </Modal>
    </Container>
  );
};

export default Kpi;
