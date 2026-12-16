import React, { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Col, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader, Row } from "reactstrap";
import { useAlert } from "../../context/AlertContext";
import { createKpiObjective, createKpiObjectives, updateKpiObjective } from "../../api/kpi.api";
import { UOMS, defaultRollup, mouProblem } from "../../utils/kpi";

/**
 * Add Objectives / Update Objective. Add: pick the department, then one line
 * per objective — its name, Target, Baseline and MOU — with "+ Add objective"
 * for more; the year is the page's. They're typed each month with a Monthly
 * target, and the year figure follows the MOU. Update (the pencil) is the same
 * form for one objective — Department, KPI, Objective, Target, Baseline, MOU;
 * what it doesn't show (Target is, Year figure, Owner, Remarks, the year) is
 * kept as saved.
 */
let nextGroup = 1;
export const blankRow = (gid = nextGroup++) => ({ gid, kpi: "", objective: "", source: "manual", unit: "", direction: "up", rollup: "avg", processes: [], okQtyUom: "Qty", target: "", targetUom: "Qty", baseline: "", baselineUom: "Qty", targetPeriod: "Monthly", owner: "", remarks: "" });

export const rowFromObjective = (o) => ({
  kpi: o.kpi || "",
  objective: o.objective || "",
  source: o.source === "manual" ? "manual" : "entries",
  unit: o.unit || "Nos.",
  direction: o.direction || "up",
  rollup: o.rollup || defaultRollup(o.unit || "Nos."),
  processes: (o.processes || []).map((p) => String(p._id || p)),
  okQtyUom: o.okQtyUom || "Qty",
  target: o.target?.value ?? "",
  targetUom: o.target?.uom || "Qty",
  baseline: o.baseline?.value ?? "",
  baselineUom: o.baseline?.uom || "Qty",
  targetPeriod: o.targetPeriod || "Monthly",
  owner: o.owner || "",
  remarks: o.remarks || "",
});

// The body one row sends (the server's pickObjective shape).
// The MOU list: the standard units, then "Custom…" to type one ("Kg", "Hours").
export const STD_MOUS = UOMS.filter((u) => u !== "Qty");
export const CUSTOM_MOU_MAX = 20;
export const isCustomMou = (r) => Boolean(r.customMou) || (r.source === "manual" && Boolean(r.unit) && !STD_MOUS.includes(r.unit));
// Pick a MOU ("__custom" opens the box to type one), or type the custom one.
export const mouChange = (v) => (v === "__custom" ? { customMou: true, unit: "", rollup: "sum" } : { customMou: false, unit: v, rollup: defaultRollup(v) });
export const customMouChange = (text) => ({ customMou: true, unit: text.slice(0, CUSTOM_MOU_MAX), rollup: defaultRollup(text.trim()) });

export const rowToBody = (r) => {
  const manual = r.source === "manual";
  const unit = manual ? (r.unit || "").trim() : "Qty";
  return {
    kpi: (r.kpi || "").trim(),
    objective: r.objective.trim(),
    source: r.source,
    unit,
    direction: manual ? r.direction : "up",
    rollup: manual ? r.rollup : "sum",
    processes: manual ? [] : r.processes,
    okQtyUom: manual ? unit : r.okQtyUom,
    target: { value: r.target, uom: manual ? unit : r.targetUom },
    baseline: { value: r.baseline, uom: manual ? unit : r.baselineUom },
    targetPeriod: r.targetPeriod,
    owner: r.owner.trim(),
    remarks: r.remarks.trim(),
  };
};

// What's wrong with a row before it's sent, or null.
export const rowProblem = (r, { needKpi = false } = {}) => {
  if (needKpi && !(r.kpi || "").trim()) return "Type the KPI";
  if (!r.objective.trim()) return "Type the objective";
  if (r.source === "entries" && !r.processes.length) return "Tick at least one process — its OK Qty is what the objective counts";
  if (r.source === "manual" && !(r.unit || "").trim()) return r.customMou ? "Type the MOU — e.g. Kg, Hours" : "Pick the MOU — %, Nos., Ratio, Rs, Days, Yes/No or Custom";
  if (r.target === "" || r.target === null || r.target === undefined) return "Type the Target — Achievement is measured against it";
  for (const [label, v] of [["Target", r.target], ["Baseline", r.baseline]]) {
    if (v === "" || v === null || v === undefined) continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return `${label} must be a number of 0 or more`;
    if (r.source === "manual" && r.unit === "Yes/No" && n !== 0 && n !== 1) return `${label}: a Yes/No figure is 1 (Yes) or 0 (No)`;
    const unit = r.source === "manual" ? r.unit : label === "Target" ? r.targetUom : r.baselineUom;
    const bad = mouProblem(n, unit);
    if (bad) return `${label}: ${bad}`;
  }
  return null;
};

const AddObjectivesModal = ({ isOpen, toggle, year, departments, departmentId, canAddAnyDepartment, existing, onSaved, onAddDepartment }) => {
  const toast = useAlert();
  const [dept, setDept] = useState("");
  const [yr, setYr] = useState(year);
  const [rows, setRows] = useState([blankRow()]);
  const [saving, setSaving] = useState(false);
  const [badRow, setBadRow] = useState(null);
  const editing = !!existing;

  useEffect(() => {
    if (!isOpen) return;
    setBadRow(null);
    if (existing) {
      setDept(String(existing.department?._id || existing.department));
      setYr(existing.year);
      setRows([{ ...rowFromObjective(existing), gid: nextGroup++ }]);
    } else {
      setDept(departmentId || (departments.length === 1 ? String(departments[0]._id) : ""));
      setYr(year);
      setRows([blankRow()]);
    }
  }, [isOpen, existing, departmentId, year, departments]);

  // "+ Add department" from inside: the page makes it and hands the id back.
  useEffect(() => { if (isOpen && departmentId && !existing) setDept((d) => d || departmentId); }, [departmentId, isOpen, existing]);

  const update = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setUnit = (i, unit) => update(i, mouChange(unit));
  const remove = (i) => setRows((rs) => (rs.length === 1 ? [{ ...blankRow(rs[0].gid), kpi: rs[0].kpi }] : rs.filter((_, j) => j !== i)));
  // Add: KPI blocks — the KPI once, its objectives under it (rows of one block share gid and kpi).
  const setKpi = (gid, kpi) => setRows((rs) => rs.map((r) => (r.gid === gid ? { ...r, kpi } : r)));
  const addObjective = (gid) => setRows((rs) => {
    const last = rs.map((r) => r.gid).lastIndexOf(gid);
    return [...rs.slice(0, last + 1), { ...blankRow(gid), kpi: rs[last].kpi }, ...rs.slice(last + 1)];
  });
  const addKpi = () => setRows((rs) => [...rs, blankRow()]);
  const blocks = rows.reduce((acc, r, i) => {
    const b = acc[acc.length - 1];
    if (b && b.gid === r.gid) b.items.push({ r, i });
    else acc.push({ gid: r.gid, kpi: r.kpi, items: [{ r, i }] });
    return acc;
  }, []);

  const save = async () => {
    if (!dept) return toast.error("Select the department first");
    for (let i = 0; i < rows.length; i++) {
      const problem = rowProblem(rows[i], { needKpi: !editing });
      if (problem) { setBadRow(i); return toast.error(rows.length > 1 ? `Objective ${i + 1}: ${problem}` : problem); }
    }
    const names = rows.map((r) => r.objective.trim().toLowerCase());
    const dup = names.findIndex((n, i) => names.indexOf(n) !== i);
    if (dup >= 0) { setBadRow(dup); return toast.error(`Objective ${dup + 1}: "${rows[dup].objective.trim()}" is typed twice`); }
    setSaving(true);
    setBadRow(null);
    try {
      if (editing) {
        await updateKpiObjective(existing._id, { ...rowToBody(rows[0]), department: dept, year: yr });
        toast.success("Objective updated");
      } else if (rows.length === 1) {
        await createKpiObjective({ ...rowToBody(rows[0]), department: dept, year: yr });
        toast.success("Objective added");
      } else {
        const res = await createKpiObjectives({ department: dept, year: yr, objectives: rows.map(rowToBody) });
        toast.success(res?.data?.message || `${rows.length} objectives added`);
      }
      onSaved?.(yr, dept);
      toggle();
    } catch (ex) {
      if (Number.isInteger(ex?.response?.data?.row)) setBadRow(ex.response.data.row);
      toast.error(ex?.response?.data?.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const deptName = departments.find((d) => String(d._id) === dept)?.departmentName;

  return (
    <Modal isOpen={isOpen} toggle={toggle} centered scrollable size="lg" data-testid="kpi-objectives-modal">
      <ModalHeader toggle={toggle}>{editing ? "Update Objective" : "Add Objectives"}</ModalHeader>
      <ModalBody>
        <Row className="align-items-end">
          <Col xs="12" className="mb-3">
            <Label htmlFor="kpi-department" className="mb-1">1. Department <span className="text-danger">*</span></Label>
            <Input id="kpi-department" type="select" value={dept} disabled={editing ? !canAddAnyDepartment : !canAddAnyDepartment && departments.length === 1} onChange={(e) => setDept(e.target.value)}>
              <option value="">Select department</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.departmentName}</option>)}
            </Input>
            {canAddAnyDepartment && onAddDepartment && !editing && (
              <button type="button" className="btn btn-sm btn-link p-0 mt-1 text-decoration-none d-inline-flex align-items-center gap-1" onClick={onAddDepartment}><Plus size={14} /> New department</button>
            )}
          </Col>
        </Row>

        <div className="d-flex align-items-center justify-content-between mb-2">
          <div className="fw-semibold">2. {editing ? `KPI${deptName ? ` for ${deptName}` : ""}` : `KPIs${deptName ? ` for ${deptName}` : ""}`} <span className="text-muted fw-normal small">{editing ? "" : `· ${blocks.length} KPI${blocks.length === 1 ? "" : "s"}, ${rows.length} objective${rows.length === 1 ? "" : "s"}`}</span></div>
        </div>
        {!dept && <div className="alert alert-light border py-2 small mb-2">Pick the department first — the objectives below are added to it.</div>}

        {blocks.map((b, bi) => (
          <div key={b.gid} className={`border rounded p-2 p-sm-3 mb-3 ${b.items.some((x) => x.i === badRow) ? "border-danger" : ""}`} data-testid="kpi-add-block">
            <div className="d-flex align-items-end gap-2 mb-2">
              <div className="flex-grow-1">
                <Label htmlFor={`kpi-kpi-${bi}`} className="mb-1 fw-semibold">{editing ? "KPI" : <>KPI {bi + 1} <span className="text-danger">*</span></>}</Label>
                <Input id={`kpi-kpi-${bi}`} value={b.kpi} maxLength={200} autoFocus={!editing && bi === blocks.length - 1} onChange={(e) => setKpi(b.gid, e.target.value)} placeholder="e.g. PO Compliance" />
              </div>
            </div>
            {b.items.map(({ r, i }, oi) => (
              <div key={i} className={`kpi-add-obj rounded p-2 mb-2 ${badRow === i ? "border border-danger" : "bg-body-tertiary"}`} data-testid="kpi-objective-row">
                <Row className="g-2 align-items-start">
                  <Col xs="12" md={editing ? 12 : 11}>
                    <Label htmlFor={`kpi-objective-${i}`} className="mb-1 small">Objective{editing ? "" : ` ${oi + 1}`} <span className="text-danger">*</span></Label>
                    <Input id={`kpi-objective-${i}`} value={r.objective} maxLength={200} onChange={(e) => update(i, { objective: e.target.value })} placeholder="e.g. To reduce no. of overdue PO" />
                  </Col>
                  {!editing && <Col md="1" className="text-end d-none d-md-block">
                    <button type="button" className="btn btn-light border text-danger" title="Remove this objective" aria-label={`Remove objective ${oi + 1} of KPI ${bi + 1}`} onClick={() => remove(i)}><Trash2 size={15} /></button>
                  </Col>}
                  <Col xs="4" md="4">
                    <Label htmlFor={`kpi-target-${i}`} className="mb-1 small">Target <span className="text-danger">*</span></Label>
                    <Input id={`kpi-target-${i}`} type="number" inputMode="decimal" min="0" step="any" value={r.target} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => update(i, { target: e.target.value })} placeholder="Value" />
                  </Col>
                  <Col xs="4" md="4">
                    <Label htmlFor={`kpi-baseline-${i}`} className="mb-1 small">Baseline</Label>
                    <Input id={`kpi-baseline-${i}`} type="number" inputMode="decimal" min="0" step="any" value={r.baseline} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => update(i, { baseline: e.target.value })} placeholder="Today" />
                  </Col>
                  <Col xs="4" md="3">
                    <Label htmlFor={`kpi-mou-${i}`} className="mb-1 small">MOU <span className="text-danger">*</span></Label>
                    {r.source === "entries" ? <Input id={`kpi-mou-${i}`} value="OK Qty" disabled title="Its figure is the OK Qty of its processes" /> : <Input id={`kpi-mou-${i}`} type="select" value={isCustomMou(r) ? "__custom" : r.unit} onChange={(e) => setUnit(i, e.target.value)}>
                      <option value="">Select</option>
                      {STD_MOUS.map((u) => <option key={u} value={u}>{u}</option>)}
                      <option value="__custom">Custom…</option>
                    </Input>}
                    {isCustomMou(r) && <Input id={`kpi-mou-custom-${i}`} className="mt-1" bsSize="sm" maxLength={CUSTOM_MOU_MAX} value={r.unit} onChange={(e) => update(i, customMouChange(e.target.value))} placeholder="Type MOU, e.g. Kg" aria-label={`Custom MOU for objective ${oi + 1}`} autoFocus={!r.unit} />}
                  </Col>
                  {!editing && <Col xs="12" className="text-end d-md-none">
                    <button type="button" className="btn btn-sm btn-light border text-danger d-inline-flex align-items-center gap-1" aria-label={`Remove objective ${oi + 1} of KPI ${bi + 1}`} onClick={() => remove(i)}><Trash2 size={14} /> Remove</button>
                  </Col>}
                </Row>
              </div>
            ))}
            {!editing && (
              <button type="button" className="btn btn-sm btn-link text-decoration-none p-0 d-inline-flex align-items-center gap-1" onClick={() => addObjective(b.gid)} data-testid="kpi-add-objective">
                <Plus size={15} /> Add objective under this KPI
              </button>
            )}
          </div>
        ))}
        {!editing && (
          <button type="button" className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1" onClick={addKpi} data-testid="kpi-add-another">
            <Plus size={15} /> Add KPI
          </button>
        )}
      </ModalBody>
      <ModalFooter>
        <button type="button" className="btn btn-light" onClick={toggle} disabled={saving}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
          {saving ? "Saving…" : editing ? "Update" : rows.length > 1 ? `Save ${rows.length} objectives` : "Save"}
        </button>
      </ModalFooter>
    </Modal>
  );
};

export default AddObjectivesModal;
