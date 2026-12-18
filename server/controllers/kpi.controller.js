"use strict";
/**
 * controllers/kpi.controller.js
 * ───────────────────────────────
 * Data Entry › KPI (department objectives, with their graph) and Company Level Objective.
 *
 * Who sees / edits what: Super Admin and Full access users, every department.
 * Anyone else only the departments on their own Employee record — "the
 * department's own person" adds its objectives. OK Qty is always summed from
 * the entries (utils/kpiOkQty.js); only Baseline, Target and the units are
 * typed.
 */
const mongoose = require("mongoose");
const KpiObjective = require("../models/KpiObjective");
const CompanyObjective = require("../models/CompanyObjective");
const Department = require("../models/Department");
const CompanyHistory = require("../models/CompanyHistory");
const CompanyMonthly = require("../models/CompanyMonthly");
const CompanyFigureUnit = require("../models/CompanyFigureUnit");
const Process = require("../models/Process");
const { FIGURE_BY_KEY, METRICS, STORED_KEYS, summarizeMetrics, monthsWithFigures, yearlyAverages, YEARLY_FROM, financialYearOf, figureUnits, typedOf } = require("../utils/companyMetrics");
const { UOMS, TARGET_PERIODS, SOURCES } = require("../models/KpiObjective");
const { DIRECTIONS, ROLLUPS, defaultRollup, mouProblem, cleanUnit, isUnit, CUSTOM_UNIT_MAX } = require("../utils/kpiStandard");
const { pctOfTarget, statusOf, withMonths, summarizeDepartments } = require("../utils/kpiMonths");
const { isAdminUser, adminRecipients } = require("../utils/adminAccess");
const Operator = require("../models/Operator");
const { sendError } = require("../utils/httpErrors");
const { okQtyByProcessMonth, okQtyAllByYearMonth } = require("../utils/kpiOkQty");
const { planCarry } = require("../utils/kpiCarry");
const { attachAuto } = require("../utils/kpiAuto");
const { todayIST } = require("../utils/sheetDates");
const { recordAudit, nameMap, plain } = require("../utils/auditTrail");
const { sheetWorkbook, figuresWorkbook, figuresPdf, fileName: exportFileName, disposition } = require("../utils/kpiExport");

// The audit trail's view of an objective: department and processes by name,
// Baseline / Target as "value unit".
const measureText = (m) => (m && m.value !== null && m.value !== undefined ? `${m.value} ${m.uom || ""}`.trim() : null);
const OBJECTIVE_FIELDS = { kpi: "KPI", objective: "Objective", department: "Department", year: "Year", source: "Figure from", unit: "Unit", direction: "Better when", rollup: "Year adds up as", processes: "Processes", baseline: "Baseline", target: "Target", targetPeriod: "Target period", okQtyUom: "OK Qty unit", owner: "Owner", remarks: "Remarks", isActive: "Active" };
const objectiveView = async (o) => {
  if (!o) return {};
  const d = plain(o);
  const idOf = (v) => String(v?._id || v);
  const [depts, procs] = await Promise.all([nameMap(Department, [d.department], "departmentName"), nameMap(Process, [d.processes], "processName")]);
  return { ...d, department: d.department ? depts[idOf(d.department)] || idOf(d.department) : null, processes: (d.processes || []).map((p) => procs[idOf(p)] || idOf(p)), baseline: measureText(d.baseline), target: measureText(d.target) };
};
const auditObjective = async (req, action, before, after, remark) =>
  recordAudit({ req, entityType: "kpiObjective", entity: (after || before)?._id, label: (after || before)?.objective || "", action, before: await objectiveView(before), after: await objectiveView(after), fields: OBJECTIVE_FIELDS, remark });
const COMPANY_OBJECTIVE_FIELDS = { objective: "Objective", year: "Year", baseline: "Baseline", target: "Target", owner: "Owner", remarks: "Remarks", isActive: "Active" };
const companyObjectiveView = (o) => (o ? { ...plain(o), baseline: measureText(o.baseline), target: measureText(o.target) } : {});
const auditCompanyObjective = (req, action, before, after, remark) =>
  recordAudit({ req, entityType: "companyObjective", entity: (after || before)?._id, label: (after || before)?.objective || "", action, before: companyObjectiveView(before), after: companyObjectiveView(after), fields: COMPANY_OBJECTIVE_FIELDS, remark });
const MONTH_LABELS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const thisYear = () => new Date().getFullYear();
// Today's April–March year in India: Dec 2026 → 2026 (Avg 26-27), Feb 2027 → 2026 too.
const currentFinancialYear = () => {
  const [y, m] = todayIST().split("-").map(Number);
  return financialYearOf(y, m);
};

const parseYear = (raw) => {
  const y = raw === undefined || raw === "" ? thisYear() : Number(raw);
  return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null;
};

// A typed { value, uom } — blank value stays unset; a bad one is an error.
const pickMeasure = (raw, label) => {
  const value = raw?.value === "" || raw?.value === null || raw?.value === undefined ? null : Number(raw.value);
  if (value !== null && (!Number.isFinite(value) || value < 0)) return { error: `${label} must be a number of 0 or more` };
  const uom = raw?.uom === undefined ? "Qty" : cleanUnit(raw.uom);
  if (!uom) return { error: `${label} unit must be one of ${UOMS.join(", ")} or a custom unit of up to ${CUSTOM_UNIT_MAX} characters` };
  return { measure: { value, uom } };
};

const nameOf = (req) => req.user?.employeeName || req.user?.name || "";

// null = every department; otherwise the Set of department ids this person may use.
// Seeing: the departments on their Employee record, plus those that picked them
// in KPI › Who can see (Department.kpiViewerIds) or Who can edit (kpiEditorIds).
// Editing ({ edit: true }): the Employee-record departments plus Who can edit.
const departmentScope = async (req, { edit = false } = {}) => {
  if (await isAdminUser(req)) return null;
  const own = (req.user?.departmentIds || []).map((d) => String(d?._id || d));
  const me = req.user?._id;
  const query = edit ? { kpiEditorIds: me } : { $or: [{ kpiViewerIds: me }, { kpiEditorIds: me }] };
  const granted = me ? await Department.find(query).select("_id").lean() : [];
  return new Set([...own, ...(granted || []).map((d) => String(d._id))]);
};
const editScope = (req) => departmentScope(req, { edit: true });

const inScope = (scope, departmentId) => !scope || scope.has(String(departmentId));

// Deleted on this login's KPI page (hiddenFor / kpiHiddenFor): only this login stops seeing it.
const hiddenFrom = (req, list) => { const me = String(req.user?._id || ""); return !!me && (list || []).some((id) => String(id) === me); };

// The month arithmetic (withMonths, summarizeDepartments) lives in utils/kpiMonths.js.

// ── KPI objectives ────────────────────────────────────────────────────────

// POST /kpi/departments/:id/hide — Delete Department on the KPI page: off this
// login's page only (with its objectives); everyone else still sees it.
exports.hideDepartment = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ isOk: false, message: "Invalid department" });
    if (!req.user?._id) return res.status(400).json({ isOk: false, message: "Sign in again" });
    const scope = await departmentScope(req);
    if (!inScope(scope, req.params.id)) return res.status(403).json({ isOk: false, message: "You don't have access to this department" });
    const dept = await Department.findOneAndUpdate({ _id: req.params.id }, { $addToSet: { kpiHiddenFor: req.user._id } }, { new: true }).select("departmentName").lean();
    if (!dept) return res.status(404).json({ isOk: false, message: "Department not found" });
    await recordAudit({ req, entityType: "department", entity: dept._id, label: `KPI · ${dept.departmentName}`, action: "delete", remark: "Deleted from this login's KPI page only — others still see it" });
    res.status(200).json({ isOk: true, message: `${dept.departmentName} deleted from your KPI page` });
  } catch (error) {
    console.error("Error hiding KPI department:", error);
    sendError(res, error);
  }
};

// A department id in the query that's bad or not this login's: { status, message }; fine: null.
const departmentProblem = (scope, department) => {
  if (!department) return null;
  if (!mongoose.isValidObjectId(department)) return { status: 400, message: "Invalid department" };
  if (!inScope(scope, department)) return { status: 403, message: "You don't have access to this department" };
  return null;
};

// The objectives this login sees for the year, each with its 12 months (utils/kpiMonths.js),
// and its departments — what GET /objectives lists and the downloads are made from.
// What it deleted from its own page (Delete objective / Delete Department) is left out.
const visibleObjectives = async (req, year, scope, department) => {
  const query = { year, isActive: { $ne: false } };
  if (scope) query.department = { $in: [...scope] };
  const [found, byProcess, departments] = await Promise.all([
    KpiObjective.find(query).populate("department", "departmentName").populate("processes", "processName").sort({ createdAt: 1 }).lean(),
    okQtyByProcessMonth(year),
    // Active departments only (an inactive one keeps its old objectives under "All").
    Department.find({ isActive: { $ne: false }, ...(scope ? { _id: { $in: [...scope] } } : {}) }).select("departmentName kpiHiddenFor").sort({ departmentName: 1 }).lean(),
  ]);
  // Figures the software already has (Company Level Objective, the entries) fill the untyped months.
  const all = await attachAuto(found, { year, byProcess });
  // What this login deleted from its own page stays for everyone else.
  const shownDepartments = departments.filter((d) => !hiddenFrom(req, d.kpiHiddenFor));
  const hiddenDeptIds = new Set(departments.filter((d) => hiddenFrom(req, d.kpiHiddenFor)).map((d) => String(d._id)));
  const everything = all
    .filter((o) => !hiddenFrom(req, o.hiddenFor) && !hiddenDeptIds.has(String(o.department?._id || o.department)))
    .map((o) => { const { hiddenFor, ...rest } = o; return withMonths(rest, byProcess); });
  const wanted = department ? everything.filter((o) => String(o.department?._id || o.department) === String(department)) : everything;
  return { all, departments, shownDepartments, everything, wanted };
};

// GET /kpi/objectives?year=&department=  — each objective with its 12 months.
exports.listObjectives = async (req, res) => {
  try {
    const year = parseYear(req.query.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const [scope, editable] = await Promise.all([departmentScope(req), editScope(req)]);
    const bad = departmentProblem(scope, req.query.department);
    if (bad) return res.status(bad.status).json({ isOk: false, message: bad.message });

    const [{ all, departments, shownDepartments, everything, wanted }, previous] = await Promise.all([
      visibleObjectives(req, year, scope, req.query.department),
      // Last year's objectives — what "Copy from last year" would bring over.
      KpiObjective.find({ year: year - 1, isActive: { $ne: false }, ...(scope ? { department: { $in: [...scope] } } : {}) }).select("department objective hiddenFor").lean(),
    ]);
    // A deleted-for-me objective still counts for Copy, so it isn't made twice.
    const carryMissing = planCarry(previous.filter((o) => !hiddenFrom(req, o.hiddenFor)), all, year, { departments: new Set(departments.map((d) => String(d._id))) });
    res.status(200).json({
      isOk: true,
      data: wanted,
      departments: shownDepartments.map(({ kpiHiddenFor, ...d }) => d),
      // Every department this person can see, whatever the filter — the status summary.
      byDepartment: summarizeDepartments(everything, shownDepartments),
      canAddAnyDepartment: !scope,
      // null = can change every department it sees; else the ids it may change (the rest are view-only).
      editableDepartmentIds: editable ? [...editable] : null,
      units: UOMS,
      // Per department id: how many of last year's objectives aren't in this year yet.
      carry: { fromYear: year - 1, missing: carryMissing.reduce((acc, o) => ({ ...acc, [o.department]: (acc[o.department] || 0) + 1 }), {}) },
    });
  } catch (error) {
    console.error("Error listing KPI objectives:", error);
    sendError(res, error);
  }
};

// GET /kpi/objectives/export?year=&department=&kind=&format=&ids=&how=
// The KPI downloads, the same file on the website and the app (utils/kpiExport.js):
//   kind=sheet                    the department's sheet as Excel (department needed)
//   kind=figures&format=xlsx|pdf  Figures by month: the lines on the graph (ids, in
//                                 their order; none = all), the Year figure as the
//                                 graph's Year button says (how=total|avg)
// Same rules as the list: only the departments this login sees.
exports.exportObjectives = async (req, res) => {
  try {
    const year = parseYear(req.query.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const kind = String(req.query.kind || "");
    if (!["sheet", "figures"].includes(kind)) return res.status(400).json({ isOk: false, message: "kind must be sheet or figures" });
    const format = String(req.query.format || "xlsx");
    if (!["xlsx", "pdf"].includes(format) || (kind === "sheet" && format !== "xlsx")) return res.status(400).json({ isOk: false, message: kind === "sheet" ? "The sheet downloads as xlsx" : "format must be xlsx or pdf" });
    const department = req.query.department ? String(req.query.department) : "";
    if (kind === "sheet" && !department) return res.status(400).json({ isOk: false, message: "Pick a department" });
    const scope = await departmentScope(req);
    const bad = departmentProblem(scope, department);
    if (bad) return res.status(bad.status).json({ isOk: false, message: bad.message });

    const { shownDepartments, wanted } = await visibleObjectives(req, year, scope, department);
    let list = wanted;
    if (kind === "figures" && req.query.ids) {
      const byId = new Map(wanted.map((o) => [String(o._id), o]));
      const ids = [...new Set(String(req.query.ids).split(",").map((s) => s.trim()).filter(Boolean))];
      list = ids.map((id) => byId.get(id)).filter(Boolean);
    }
    if (kind === "figures" && !list.length) return res.status(400).json({ isOk: false, message: "Pick at least one objective for the graph" });
    // The department's name: the one asked for, else the one every line shares.
    const names = [...new Set(list.map((o) => o.department?.departmentName).filter(Boolean))];
    const deptName = department ? shownDepartments.find((d) => String(d._id) === department)?.departmentName || names[0] || "" : names.length === 1 ? names[0] : "";
    const how = req.query.how === "avg" ? "avg" : "total";

    const file = kind === "sheet"
      ? await sheetWorkbook({ objectives: list, year, department: deptName })
      : format === "pdf"
        ? await figuresPdf({ objectives: list, year, department: deptName, how })
        : await figuresWorkbook({ objectives: list, year, how });
    res.setHeader("Content-Type", format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", disposition(exportFileName({ kind, format, year, department: deptName })));
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(file);
  } catch (error) {
    console.error("Error making the KPI download:", error);
    sendError(res, error);
  }
};

// A typed objective (the body of Add / Update, or one row of Add many).
// `source` "entries" needs its processes; "manual" needs a unit and takes a
// direction — its Target and Baseline are in that unit, and may be blank (a
// figure can simply be tracked). The name must be unique in the department's year.
const pickObjective = async (body, scope, { allowNoProcesses = false, skipDepartmentCheck = false } = {}) => {
  const objective = String(body.objective || "").trim();
  if (!objective) return { error: "Objective is required" };
  const kpi = String(body.kpi || "").trim().slice(0, 200);
  if (!mongoose.isValidObjectId(body.department)) return { error: "Select a department" };
  if (!inScope(scope, body.department)) return { error: "You don't have access to this department", status: 403 };
  if (!skipDepartmentCheck && !(await Department.exists({ _id: body.department }))) return { error: "Unknown department" };
  const year = parseYear(body.year);
  if (!year) return { error: "Invalid year" };
  const source = body.source === undefined || body.source === null || body.source === "" ? "entries" : body.source;
  if (!SOURCES.includes(source)) return { error: `Figure source must be one of ${SOURCES.join(", ")}` };
  const manual = source === "manual";
  const processes = manual ? [] : Array.isArray(body.processes) ? [...new Set(body.processes.map(String))] : [];
  if (!manual && !processes.length && !allowNoProcesses) return { error: "Select at least one process — its OK Qty is what the objective counts" };
  if (processes.some((id) => !mongoose.isValidObjectId(id)) || (processes.length && (await Process.countDocuments({ _id: { $in: processes } })) !== processes.length)) {
    return { error: "Unknown process selected" };
  }
  const unit = manual ? (body.unit === undefined || body.unit === "" ? "Nos." : cleanUnit(body.unit)) : "Qty";
  if (!unit) return { error: `MOU must be one of ${UOMS.join(", ")} or a custom unit of up to ${CUSTOM_UNIT_MAX} letters, numbers or % . / ( ) ₹` };
  const direction = body.direction === undefined || body.direction === "" ? "up" : body.direction;
  if (!DIRECTIONS.includes(direction)) return { error: "Better when must be up (higher is better) or down (lower is better)" };
  const rollup = body.rollup === undefined || body.rollup === "" ? defaultRollup(unit) : body.rollup;
  if (!ROLLUPS.includes(rollup)) return { error: `Year adds up as must be one of ${ROLLUPS.join(", ")}` };
  // A manual objective's Baseline / Target are in its unit, whatever the body says.
  const baseline = pickMeasure(manual ? { value: body.baseline?.value ?? body.baseline, uom: unit } : body.baseline, "Baseline");
  if (baseline.error) return baseline;
  const target = pickMeasure(manual ? { value: body.target?.value ?? body.target, uom: unit } : body.target, "Target");
  if (target.error) return target;
  if (unit === "Yes/No" && [baseline.measure.value, target.measure.value].some((v) => v !== null && v !== 0 && v !== 1)) return { error: "A Yes/No figure is 1 (Yes) or 0 (No)" };
  for (const [label, m] of [["Baseline", baseline.measure], ["Target", target.measure]]) {
    const bad = mouProblem(m?.value ?? null, manual ? unit : m?.uom);
    if (bad) return { error: `${label} ${bad}` };
  }
  const okQtyUom = manual ? unit : body.okQtyUom === undefined ? "Qty" : body.okQtyUom;
  if (!isUnit(okQtyUom)) return { error: `OK Qty unit must be one of ${UOMS.join(", ")}` };
  const targetPeriod = body.targetPeriod === undefined || body.targetPeriod === "" ? "Monthly" : body.targetPeriod;
  if (!TARGET_PERIODS.includes(targetPeriod)) return { error: `Target period must be one of ${TARGET_PERIODS.join(", ")}` };
  const owner = String(body.owner || "").trim().slice(0, 100);
  const remarks = String(body.remarks || "").trim().slice(0, 500);
  return { data: { objective, kpi, department: body.department, year, source, unit, direction, rollup, processes, baseline: baseline.measure, target: target.measure, okQtyUom, targetPeriod, owner, remarks } };
};

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sameName = (name) => new RegExp(`^${escapeRegExp(name)}$`, "i");

// Another objective of that name in the department's year (any case)?
const nameTaken = async (data, exceptId) =>
  KpiObjective.exists({ department: data.department, year: data.year, objective: sameName(data.objective), isActive: { $ne: false }, ...(exceptId ? { _id: { $ne: exceptId } } : {}) });

exports.createObjective = async (req, res) => {
  try {
    const scope = await editScope(req);
    const { data, error, status } = await pickObjective(req.body || {}, scope);
    if (error) return res.status(status || 400).json({ isOk: false, message: error });
    if (await nameTaken(data)) return res.status(409).json({ isOk: false, message: `"${data.objective}" is already an objective of this department in ${data.year}` });
    const created = await KpiObjective.create({ ...data, createdByName: nameOf(req) });
    await auditObjective(req, "create", null, created);
    res.status(201).json({ isOk: true, data: created, message: "Objective added" });
  } catch (error) {
    console.error("Error creating KPI objective:", error);
    sendError(res, error);
  }
};

// POST /kpi/objectives/bulk { department, year, objectives: [{ objective, source, unit,
// direction, target, baseline, processes?, targetPeriod?, owner?, remarks? }] }
// Add many at once for one department: every row is checked first, and
// nothing is saved unless all of them pass (the error names the row).
exports.bulkCreateObjectives = async (req, res) => {
  try {
    const scope = await editScope(req);
    const rows = Array.isArray(req.body?.objectives) ? req.body.objectives : [];
    if (!rows.length) return res.status(400).json({ isOk: false, message: "Add at least one objective" });
    if (rows.length > 100) return res.status(400).json({ isOk: false, message: "At most 100 objectives in one go" });
    const picked = [];
    const seen = new Set();
    for (let i = 0; i < rows.length; i++) {
      const { data, error, status } = await pickObjective({ ...(rows[i] || {}), department: req.body.department, year: req.body.year }, scope);
      if (error) return res.status(status || 400).json({ isOk: false, message: `Objective ${i + 1}: ${error}`, row: i });
      const key = data.objective.toLowerCase();
      if (seen.has(key)) return res.status(400).json({ isOk: false, message: `Objective ${i + 1}: "${data.objective}" is typed twice`, row: i });
      seen.add(key);
      if (await nameTaken(data)) return res.status(409).json({ isOk: false, message: `Objective ${i + 1}: "${data.objective}" is already an objective of this department in ${data.year}`, row: i });
      picked.push(data);
    }
    const createdByName = nameOf(req);
    const created = await KpiObjective.insertMany(picked.map((d) => ({ ...d, createdByName })));
    for (const c of created) await auditObjective(req, "create", null, c);
    res.status(201).json({ isOk: true, data: created, message: `${created.length} objective${created.length === 1 ? "" : "s"} added` });
  } catch (error) {
    console.error("Error adding KPI objectives:", error);
    sendError(res, error);
  }
};

// PUT /kpi/objectives/monthly { values: [{ id, month, value }] } — the figures
// typed on the KPI sheet grid; a blank value clears the month. Only a manual
// objective takes them (an entries objective's OK Qty comes from the entries).
exports.saveMonthlyValues = async (req, res) => {
  try {
    const values = Array.isArray(req.body?.values) ? req.body.values : [];
    if (!values.length) return res.status(400).json({ isOk: false, message: "Nothing to save" });
    if (values.length > 2000) return res.status(400).json({ isOk: false, message: "At most 2,000 cells in one save" });
    const scope = await editScope(req);
    const byId = new Map();
    for (let i = 0; i < values.length; i++) {
      const v = values[i] || {};
      const month = Number(v.month);
      if (!mongoose.isValidObjectId(v.id)) return res.status(400).json({ isOk: false, message: `Cell ${i + 1}: unknown objective` });
      if (!Number.isInteger(month) || month < 1 || month > 12) return res.status(400).json({ isOk: false, message: `Cell ${i + 1}: month must be 1–12` });
      const value = parseQty(v.value);
      if (Number.isNaN(value)) return res.status(400).json({ isOk: false, message: `Cell ${i + 1}: "${v.value}" is not a number of 0 or more` });
      if (!byId.has(String(v.id))) byId.set(String(v.id), new Map());
      byId.get(String(v.id)).set(month, value);
    }
    const docs = await KpiObjective.find({ _id: { $in: [...byId.keys()] } });
    if (docs.length !== byId.size) return res.status(404).json({ isOk: false, message: "An objective was not found" });
    for (const doc of docs) {
      if (!inScope(scope, doc.department)) return res.status(403).json({ isOk: false, message: "You don't have access to this department" });
      if (doc.source !== "manual") return res.status(400).json({ isOk: false, message: `"${doc.objective}" takes its OK Qty from the data entries — nothing to type` });
      if (doc.unit === "Yes/No" && [...byId.get(String(doc._id)).values()].some((v) => v !== null && v !== 0 && v !== 1)) return res.status(400).json({ isOk: false, message: `"${doc.objective}" is Yes/No — type 1 for Yes or 0 for No` });
      for (const [month, v] of byId.get(String(doc._id))) {
        const bad = mouProblem(v, doc.unit);
        if (bad) return res.status(400).json({ isOk: false, message: `"${doc.objective}" ${MONTH_NAMES[month - 1] || `month ${month}`}: the figure ${bad}` });
      }
    }
    let saved = 0;
    for (const doc of docs) {
      const changes = byId.get(String(doc._id));
      const before = new Map((doc.monthly || []).map((m) => [m.month, m.value]));
      const after = new Map(before);
      for (const [month, value] of changes) {
        if (value === null) after.delete(month);
        else after.set(month, value);
      }
      doc.monthly = [...after.entries()].sort((a, b) => a[0] - b[0]).map(([month, value]) => ({ month, value }));
      await doc.save();
      saved += changes.size;
      const fmt = (v) => (v === null || v === undefined ? "—" : String(v));
      const remark = [...changes.entries()].sort((a, b) => a[0] - b[0]).map(([m, v]) => `${MONTH_LABELS[m]}: ${fmt(before.get(m))} → ${fmt(v)}`).join("; ");
      await recordAudit({ req, entityType: "kpiObjective", entity: doc._id, label: doc.objective, action: "update", remark: `${doc.year} figures — ${remark}` });
    }
    res.status(200).json({ isOk: true, data: { saved }, message: `${saved} figure${saved === 1 ? "" : "s"} saved` });
  } catch (error) {
    console.error("Error saving KPI monthly figures:", error);
    sendError(res, error);
  }
};

// ── Copy from last year ──
// Last year's objectives that this year doesn't have yet: for one department,
// or (Super Admin / Full access, department "all") for every active department.
const carryPlanFor = async (req, year, departmentId) => {
  const scope = await editScope(req);
  const all = departmentId === "all";
  if (!all && !mongoose.isValidObjectId(departmentId)) return { error: "Pick a department" };
  if (all && scope) return { error: "Pick one of your departments — only a Super Admin or Full access user copies every department", status: 403 };
  if (!all && !inScope(scope, departmentId)) return { error: "You don't have access to this department", status: 403 };
  const active = await Department.find({ isActive: { $ne: false }, ...(all ? {} : { _id: departmentId }) }).select("departmentName").lean();
  if (!active.length) return { error: "Unknown department" };
  const ids = active.map((d) => d._id);
  const [previous, existing] = await Promise.all([
    KpiObjective.find({ year: year - 1, department: { $in: ids }, isActive: { $ne: false } }).sort({ createdAt: 1 }).lean(),
    KpiObjective.find({ year, department: { $in: ids }, isActive: { $ne: false } }).select("department objective").lean(),
  ]);
  const names = new Map(active.map((d) => [String(d._id), d.departmentName]));
  return { docs: planCarry(previous, existing, year, { departments: new Set(names.keys()) }), names };
};

// GET /kpi/objectives/carry?year=&department=<id|all>
exports.carryPlan = async (req, res) => {
  try {
    const year = parseYear(req.query.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const { docs, names, error, status } = await carryPlanFor(req, year, req.query.department);
    if (error) return res.status(status || 400).json({ isOk: false, message: error });
    res.status(200).json({
      isOk: true,
      data: { year, fromYear: year - 1, objectives: docs.map((d) => ({ department: names.get(d.department), objective: d.objective, unit: d.unit, target: d.target.value, direction: d.direction })) },
    });
  } catch (error) {
    console.error("Error planning KPI carry-forward:", error);
    sendError(res, error);
  }
};

// POST /kpi/objectives/carry { year, department: <id|all> }
exports.applyCarry = async (req, res) => {
  try {
    const year = parseYear(req.body?.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const { docs, error, status } = await carryPlanFor(req, year, req.body?.department);
    if (error) return res.status(status || 400).json({ isOk: false, message: error });
    if (!docs.length) return res.status(200).json({ isOk: true, data: { objectives: 0 }, message: `Every ${year - 1} objective is already in ${year}` });
    const createdByName = nameOf(req);
    const made = await KpiObjective.insertMany(docs.map((d) => ({ ...d, createdByName })));
    await recordAudit({ req, entityType: "kpiObjective", label: `KPI copy ${year - 1} → ${year}`, action: "import", remark: `${made.length} objective${made.length === 1 ? "" : "s"} copied from ${year - 1} (targets kept, no figures)` });
    res.status(201).json({ isOk: true, data: { objectives: made.length }, message: `${made.length} objective${made.length === 1 ? "" : "s"} copied from ${year - 1} to ${year}` });
  } catch (error) {
    console.error("Error copying KPI objectives:", error);
    sendError(res, error);
  }
};

const findMine = async (req, id) => {
  if (!mongoose.isValidObjectId(id)) return null;
  const doc = await KpiObjective.findById(id);
  if (!doc || !inScope(await editScope(req), doc.department)) return null;
  return doc;
};

exports.updateObjective = async (req, res) => {
  try {
    const existing = await findMine(req, req.params.id);
    if (!existing) return res.status(404).json({ isOk: false, message: "Objective not found" });
    const scope = await editScope(req);
    const body = { ...existing.toObject(), ...(req.body || {}) };
    const { data, error, status } = await pickObjective(body, scope, { allowNoProcesses: (existing.uploadedMonths || []).length > 0 });
    if (error) return res.status(status || 400).json({ isOk: false, message: error });
    if (await nameTaken(data, existing._id)) return res.status(409).json({ isOk: false, message: `"${data.objective}" is already an objective of this department in ${data.year}` });
    const before = existing.toObject();
    Object.assign(existing, data);
    if (req.body?.isActive !== undefined) existing.isActive = req.body.isActive !== false && req.body.isActive !== "false";
    await existing.save();
    await auditObjective(req, "update", before, existing);
    res.status(200).json({ isOk: true, data: existing, message: "Objective updated" });
  } catch (error) {
    console.error("Error updating KPI objective:", error);
    sendError(res, error);
  }
};

exports.deleteObjective = async (req, res) => {
  try {
    const existing = await findMine(req, req.params.id);
    if (!existing) return res.status(404).json({ isOk: false, message: "Objective not found" });
    // Off this login's page only — everyone else keeps it, figures and all.
    if (!req.user?._id) return res.status(400).json({ isOk: false, message: "Sign in again" });
    await KpiObjective.updateOne({ _id: existing._id }, { $addToSet: { hiddenFor: req.user._id } });
    await recordAudit({ req, entityType: "kpiObjective", entity: existing._id, label: `KPI · ${existing.objective}`, action: "delete", remark: "Deleted from this login's KPI page only — others still see it" });
    res.status(200).json({ isOk: true, message: "Objective deleted from your KPI page" });
  } catch (error) {
    console.error("Error deleting KPI objective:", error);
    sendError(res, error);
  }
};

// "Jan" / "January" / "1" / "01" → 1…12, else null.
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const parseMonth = (raw) => {
  const t = String(raw ?? "").trim().toLowerCase();
  if (/^\d{1,2}$/.test(t)) { const n = Number(t); return n >= 1 && n <= 12 ? n : null; }
  const i = MONTH_NAMES.findIndex((m) => t.startsWith(m));
  return i >= 0 ? i + 1 : null;
};
// A month with its year in one cell — the company sheet's "Apr-22", or
// "Apr 2022", "April-2022", "2022-04", "04/2022": { year, month } or null.
const parseMonthYear = (raw) => {
  const t = String(raw ?? "").trim();
  let m = t.match(/^([A-Za-z]{3,9})\.?[\s\-/']*(\d{2}|\d{4})$/);
  if (m) {
    const month = parseMonth(m[1]);
    const year = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    return month ? { month, year } : null;
  }
  m = t.match(/^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/);
  if (m) return Number(m[2]) >= 1 && Number(m[2]) <= 12 ? { year: Number(m[1]), month: Number(m[2]) } : null;
  m = t.match(/^(\d{1,2})[-/](\d{4})$/);
  if (m) return Number(m[1]) >= 1 && Number(m[1]) <= 12 ? { year: Number(m[2]), month: Number(m[1]) } : null;
  return null;
};
const parseQty = (raw) => {
  if (raw === "" || raw === null || raw === undefined) return null;
  const n = Number(String(raw).replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};

// POST /kpi/objectives/import { rows: [{ department, objective, year, month, okQty,
// baseline?, baselineUom?, target?, targetUom?, targetPeriod?, owner?, processes? }] }
// Old sheets: one row per objective-month. The objective is matched by
// department + name + year (made if missing, with the row's Baseline / Target
// / processes when given), and the month's OK Qty is stored as uploaded.
exports.importObjectives = async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) return res.status(400).json({ isOk: false, message: "No rows to import" });
    if (rows.length > 5000) return res.status(400).json({ isOk: false, message: "At most 5,000 rows in one upload" });
    const scope = await editScope(req);
    const [departments, processes] = await Promise.all([Department.find().select("departmentName").lean(), Process.find().select("processName").lean()]);
    const deptByName = new Map(departments.map((d) => [d.departmentName.trim().toLowerCase(), d]));
    const procByName = new Map(processes.map((p) => [p.processName.trim().toLowerCase(), p]));
    const errors = [];
    const cache = new Map();
    let imported = 0, created = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const line = Number(r.row) || i + 2;
      const dept = deptByName.get(String(r.department || "").trim().toLowerCase());
      if (!dept) { errors.push({ row: line, message: `Department "${r.department || ""}" not found` }); continue; }
      if (!inScope(scope, dept._id)) { errors.push({ row: line, message: `No access to department "${dept.departmentName}"` }); continue; }
      const objective = String(r.objective || "").trim();
      if (!objective) { errors.push({ row: line, message: "Objective is blank" }); continue; }
      const year = parseYear(r.year);
      if (!year) { errors.push({ row: line, message: `Year "${r.year}" is not valid` }); continue; }
      const month = parseMonth(r.month);
      if (!month) { errors.push({ row: line, message: `Month "${r.month}" is not valid` }); continue; }
      const okQty = parseQty(r.okQty);
      if (okQty === null || Number.isNaN(okQty)) { errors.push({ row: line, message: `OK Qty "${r.okQty}" is not a number` }); continue; }
      const key = `${dept._id}|${objective.toLowerCase()}|${year}`;
      let doc = cache.get(key);
      if (!doc) {
        doc = await KpiObjective.findOne({ department: dept._id, year, objective: sameName(objective) });
        if (!doc) {
          const procNames = String(r.processes || "").split(/[,;]/).map((x) => x.trim()).filter(Boolean);
          const procIds = procNames.map((n) => procByName.get(n.toLowerCase())?._id).filter(Boolean);
          if (procNames.length && procIds.length !== procNames.length) { errors.push({ row: line, message: `A process in "${r.processes}" was not found` }); continue; }
          // No processes on the row: a typed (manual) objective in the Target's unit, the sheet's way.
          const manual = !procIds.length;
          const unit = manual ? (UOMS.includes(r.targetUom) ? r.targetUom : UOMS.includes(r.unit) ? r.unit : "Nos.") : "Qty";
          const baseline = pickMeasure({ value: r.baseline ?? "", uom: manual ? unit : r.baselineUom || "Qty" }, "Baseline");
          const target = pickMeasure({ value: r.target ?? "", uom: manual ? unit : r.targetUom || "Qty" }, "Target");
          if (baseline.error || target.error) { errors.push({ row: line, message: baseline.error || target.error }); continue; }
          const targetPeriod = TARGET_PERIODS.includes(r.targetPeriod) ? r.targetPeriod : "Monthly";
          const direction = DIRECTIONS.includes(r.direction) ? r.direction : "up";
          doc = await KpiObjective.create({ department: dept._id, objective, year, source: manual ? "manual" : "entries", unit, direction, rollup: defaultRollup(unit), okQtyUom: unit, processes: procIds, baseline: baseline.measure, target: target.measure, targetPeriod, owner: String(r.owner || "").trim().slice(0, 100), remarks: "Loaded from Excel", createdByName: nameOf(req), uploadedMonths: [] });
          created += 1;
        }
        cache.set(key, doc);
      }
      const badFigure = doc.source === "manual" ? mouProblem(okQty, doc.unit) : null;
      if (badFigure) { errors.push({ row: line, message: `"${doc.objective}": the figure ${badFigure}` }); continue; }
      doc.uploadedMonths = [...(doc.uploadedMonths || []).filter((m) => m.month !== month), { month, okQty }];
      imported += 1;
    }
    await Promise.all([...cache.values()].map((d) => d.save()));
    if (imported) await recordAudit({ req, entityType: "kpiObjective", label: "KPI Excel upload", action: "import", remark: `${imported} rows (${created} new objective${created === 1 ? "" : "s"}, ${cache.size} touched${errors.length ? `, ${errors.length} rows skipped` : ""})` });
    res.status(200).json({ isOk: true, data: { imported, created, objectives: cache.size, errors }, message: `${imported} month figure${imported === 1 ? "" : "s"} loaded` });
  } catch (error) {
    console.error("Error importing KPI objectives:", error);
    sendError(res, error);
  }
};

// The earlier board's figures, still accepted from the app before 1.0.13 (its
// Monthly Figures form sends them) and kept as they were.
const LEGACY_METRICS = [
  { key: "targetSales", name: "Target Sales", unit: "₹" },
  { key: "orderBooking", name: "Order Booking", unit: "₹" },
  { key: "inventoryTurnover", name: "Inventory Turnover", unit: "ratio" },
];
// The figures of one row / form: { sales: 1250000, … } (money in rupees) for
// the keys given (blank = null). A bad number names the figure. `units` (the
// figures' MOUs, figureUnits) — each typed figure keeps its MOU's rule, checked
// on the figure as typed (Lakhs for money): a % up to 100, Nos. whole, …
const pickMetricValues = (raw, metrics = METRICS, units = figureUnits()) => {
  const values = {};
  for (const m of metrics) {
    if (raw?.[m.key] === undefined) continue;
    const n = parseQty(raw[m.key]);
    if (Number.isNaN(n)) return { error: `${m.name} "${raw[m.key]}" is not a number of 0 or more` };
    if (n !== null) {
      const problem = m.mou ? mouProblem(typedOf(m, n), units[m.key] || m.mou) : m.unit === "%" && n > 100 ? "must be 0–100%" : null;
      if (problem) return { error: `${m.name} ${problem}` };
    }
    values[m.key] = n;
  }
  return { values };
};
const loadFigureUnits = async () => figureUnits(await CompanyFigureUnit.find().select("key unit").lean());
const COMPANY_FIGURE_FIELDS = Object.fromEntries([...METRICS, ...LEGACY_METRICS].map((m) => [m.key, m.unit === "₹" ? `${m.name} (₹)` : m.unit === "%" ? `${m.name} (%)` : m.name]));

// POST /kpi/company/import { rows: [{ year?, month, okQty?, rmValue?, sales?, … }] }
// Old sheets, one row per month — the company sheet's own layout: "Month" may
// carry its year ("Apr-22"); money in rupees (the page turns Lakhs into
// rupees). OK Qty goes to CompanyHistory (a month with data entries keeps the
// entries); the figures to CompanyMonthly.
exports.importCompanyHistory = async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) return res.status(400).json({ isOk: false, message: "No rows to import" });
    if (rows.length > 5000) return res.status(400).json({ isOk: false, message: "At most 5,000 rows in one upload" });
    const errors = [];
    let imported = 0;
    const units = await loadFigureUnits();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const line = Number(r.row) || i + 2;
      const noYear = String(r.year ?? "").trim() === "";
      const both = noYear ? parseMonthYear(r.month) : null;
      if (noYear && !both) { errors.push({ row: line, message: `Month "${r.month}" needs its year, like Apr-22` }); continue; }
      const year = both ? both.year : parseYear(r.year);
      if (!year) { errors.push({ row: line, message: `Year "${r.year}" is not valid` }); continue; }
      const month = both ? both.month : parseMonth(r.month);
      if (!month) { errors.push({ row: line, message: `Month "${r.month}" is not valid` }); continue; }
      const okQty = parseQty(r.okQty);
      if (Number.isNaN(okQty)) { errors.push({ row: line, message: `OK Qty "${r.okQty}" is not a number` }); continue; }
      const picked = pickMetricValues(r, METRICS, units);
      if (picked.error) { errors.push({ row: line, message: picked.error }); continue; }
      // Only the figures the sheet has — blank cells never wipe a stored figure.
      const set = Object.fromEntries(Object.entries(picked.values).filter(([, v]) => v !== null).map(([k, v]) => [`values.${k}`, v]));
      if (okQty === null && !Object.keys(set).length) { errors.push({ row: line, message: "No figure on this row" }); continue; }
      if (okQty !== null) await CompanyHistory.findOneAndUpdate({ year, month }, { okQty, uploadedByName: nameOf(req) }, { upsert: true, new: true, setDefaultsOnInsert: true });
      if (Object.keys(set).length) await CompanyMonthly.findOneAndUpdate({ year, month }, { $set: { ...set, updatedByName: nameOf(req), source: "excel" } }, { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true });
      imported += 1;
    }
    if (imported) await recordAudit({ req, entityType: "companyObjective", label: "Company Level Objective Excel upload", action: "import", remark: `${imported} rows${errors.length ? ` (${errors.length} skipped)` : ""}` });
    res.status(200).json({ isOk: true, data: { imported, errors }, message: `${imported} month${imported === 1 ? "" : "s"} loaded` });
  } catch (error) {
    console.error("Error importing company history:", error);
    sendError(res, error);
  }
};

// Writes the given figures of one month (blank → null), leaving the rest as
// they are, and records the change. → the saved doc.
const writeCompanyMonth = async (req, year, month, values) => {
  const before = await CompanyMonthly.findOne({ year, month }).lean();
  const set = Object.fromEntries(Object.entries(values).map(([k, v]) => [`values.${k}`, v]));
  const doc = await CompanyMonthly.findOneAndUpdate(
    { year, month },
    { $set: { ...set, updatedByName: nameOf(req), source: "entry" } },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
  );
  await recordAudit({
    req,
    entityType: "companyMonthly",
    entity: doc?._id,
    label: `${MONTH_LABELS[month]} ${year}`,
    action: "update",
    before: before?.values || {},
    after: plain(doc)?.values || {},
    fields: COMPANY_FIGURE_FIELDS,
  });
  return doc;
};

// PUT /kpi/company/monthly { year, month, values: { sales, salary, … } } — one
// month's figures (money in rupees) from the app before 1.0.13's Monthly
// Figures form: the figures sent are written (blank clears one), the rest stay.
exports.saveCompanyMonthly = async (req, res) => {
  try {
    const year = parseYear(req.body?.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const month = parseMonth(req.body?.month);
    if (!month) return res.status(400).json({ isOk: false, message: "Invalid month" });
    const picked = pickMetricValues(req.body?.values || {}, [...METRICS, ...LEGACY_METRICS], await loadFigureUnits());
    if (picked.error) return res.status(400).json({ isOk: false, message: picked.error });
    if (!Object.keys(picked.values).length) return res.status(400).json({ isOk: false, message: "No figure to save" });
    const doc = await writeCompanyMonth(req, year, month, picked.values);
    res.status(200).json({ isOk: true, data: doc, message: "Monthly figures saved" });
  } catch (error) {
    console.error("Error saving company monthly figures:", error);
    sendError(res, error);
  }
};

// PUT /kpi/company/monthly/bulk { year, months: [{ month, values: { rmValue, sales, … } }] }
// — the sheet's Save: the changed cells of any months (money in rupees; blank
// clears a figure; figures not sent stay). Everything is checked before
// anything is written.
exports.saveCompanyFigures = async (req, res) => {
  try {
    const year = parseYear(req.body?.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const list = Array.isArray(req.body?.months) ? req.body.months : [];
    if (!list.length) return res.status(400).json({ isOk: false, message: "No figure to save" });
    const byMonth = new Map();
    const units = await loadFigureUnits();
    for (const row of list) {
      const month = parseMonth(row?.month);
      if (!month) return res.status(400).json({ isOk: false, message: `Month "${row?.month}" is not valid` });
      const picked = pickMetricValues(row?.values || {}, METRICS, units);
      if (picked.error) return res.status(400).json({ isOk: false, message: `${MONTH_LABELS[month]} ${year}: ${picked.error}` });
      byMonth.set(month, { ...(byMonth.get(month) || {}), ...picked.values });
    }
    const months = [...byMonth.entries()].filter(([, v]) => Object.keys(v).length).sort((a, b) => a[0] - b[0]);
    if (!months.length) return res.status(400).json({ isOk: false, message: "No figure to save" });
    for (const [month, values] of months) await writeCompanyMonth(req, year, month, values);
    const cells = months.reduce((a, [, v]) => a + Object.keys(v).length, 0);
    res.status(200).json({ isOk: true, data: { months: months.length, cells }, message: `${cells} figure${cells === 1 ? "" : "s"} saved` });
  } catch (error) {
    console.error("Error saving company figures:", error);
    sendError(res, error);
  }
};

// PUT /kpi/company/figures/:key { unit } — a figure's pencil: its MOU, one of
// the KPI sheet's list (%, Nos., Ratio, Rs, Days, Yes/No) or a typed one (up to
// 20 characters). Changes the row's label and how its boxes are typed; the
// figures stay as typed. Refused while a saved month breaks the new MOU's rule
// (a % over 100, a decimal in Nos., …) — that figure is named. The sheet's own
// MOU back again = no row kept.
exports.saveCompanyFigureUnit = async (req, res) => {
  try {
    const f = FIGURE_BY_KEY.get(String(req.params.key || ""));
    if (!f) return res.status(404).json({ isOk: false, message: "No such figure on the Company Level Objective sheet" });
    const unit = cleanUnit(req.body?.unit);
    if (!unit) return res.status(400).json({ isOk: false, message: `Pick the MOU — %, Nos., Ratio, Rs, Days, Yes/No — or type one (up to ${CUSTOM_UNIT_MAX} characters)` });
    if (!f.derived) {
      const docs = await CompanyMonthly.find({ [`values.${f.key}`]: { $ne: null } }).select(`year month values.${f.key}`).sort({ year: 1, month: 1 }).lean();
      for (const d of docs) {
        const typed = typedOf(f, d.values?.[f.key]);
        const problem = typed === null ? null : mouProblem(typed, unit);
        if (problem) return res.status(400).json({ isOk: false, message: `Can't change the MOU to ${unit}: ${f.name} of ${MONTH_LABELS[d.month]} ${d.year} is ${typed}, and in ${unit} it ${problem}. Change or clear that figure first.` });
      }
    }
    const before = (await CompanyFigureUnit.findOne({ key: f.key }).lean())?.unit || f.mou;
    if (unit === f.mou) await CompanyFigureUnit.deleteOne({ key: f.key });
    else await CompanyFigureUnit.findOneAndUpdate({ key: f.key }, { unit, updatedByName: nameOf(req) }, { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true });
    if (before !== unit) await recordAudit({ req, entityType: "companyObjective", label: `${f.name} — MOU`, action: "update", before: { unit: before }, after: { unit }, fields: { unit: "MOU" } });
    res.status(200).json({ isOk: true, data: { key: f.key, unit }, message: `${f.name}: MOU is ${unit}` });
  } catch (error) {
    console.error("Error saving a company figure's MOU:", error);
    sendError(res, error);
  }
};

// ── Company level objectives ──────────────────────────────────────────────

// GET /kpi/company?year=  — the year's objectives plus the OK Qty totals:
// by month for that year, by year for all time, the grand total, and the
// average achievement % across the year's department objectives.
exports.companySummary = async (req, res) => {
  try {
    const year = parseYear(req.query.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const [objectives, entriesAll, history, kpis, byProcess, monthlyDocs, figureYears, units] = await Promise.all([
      CompanyObjective.find({ year, isActive: { $ne: false } }).sort({ createdAt: 1 }).lean(),
      okQtyAllByYearMonth(),
      CompanyHistory.find().select("year month okQty").lean(),
      KpiObjective.find({ year, isActive: { $ne: false } }).select("kpi objective processes target targetPeriod source unit direction rollup monthly uploadedMonths").lean(),
      okQtyByProcessMonth(year),
      // The business figures: every month (a dozen a year) — this year's and
      // last year's for the sheet and the comparisons, all of them for the Yearly.
      CompanyMonthly.find().lean(),
      // Every year with typed figures, so the page's Date reaches old ones.
      CompanyMonthly.distinct("year"),
      loadFigureUnits(),
    ]);
    // Entries first; an uploaded month only counts where the entries have nothing.
    const have = new Set(entriesAll.filter((r) => r.okQty > 0).map((r) => `${r.year}-${r.month}`));
    const all = [...entriesAll, ...history.filter((h) => !have.has(`${h.year}-${h.month}`)).map((h) => ({ ...h, source: "excel" }))];
    const byMonth = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, okQty: 0, source: null }));
    const byYear = new Map();
    let total = 0;
    for (const r of all) {
      if (r.year === year) { byMonth[r.month - 1].okQty += r.okQty; if (r.source === "excel") byMonth[r.month - 1].source = "excel"; }
      byYear.set(r.year, (byYear.get(r.year) || 0) + r.okQty);
      total += r.okQty;
    }
    const yearOkQty = byMonth.reduce((a, m) => a + m.okQty, 0);
    // Average achievement %: each department objective's own year achievement
    // (withMonths), averaged over the objectives that have one.
    const pcts = (await attachAuto(kpis, { year, byProcess })).map((k) => withMonths(k, byProcess).yearPct).filter((p) => p !== null);
    const avgAchievementPct = pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null;
    const onTrack = pcts.filter((p) => p >= 100).length;
    res.status(200).json({
      isOk: true,
      data: {
        year,
        objectives: objectives.map((o) => {
          const achievedPct = pctOfTarget(yearOkQty, o.target);
          return { ...o, achievedPct, status: statusOf(achievedPct) };
        }),
        byMonth,
        byYear: [...byYear.entries()].map(([y, okQty]) => ({ year: y, okQty })).sort((a, b) => a.year - b.year),
        yearOkQty,
        totalOkQty: total,
        avgAchievementPct,
        kpiObjectiveCount: kpis.length,
        kpiOnTrack: onTrack,
        kpiBehind: pcts.filter((p) => p < 80).length,
        // The business figures: { sales: { months[12], year, prevYear }, … }.
        metrics: summarizeMetrics(monthlyDocs, year),
        monthsWithFigures: monthsWithFigures(monthlyDocs, year),
        figureYears: (figureYears || []).filter(Number.isFinite).sort((a, b) => a - b),
        // Each figure's MOU ({ key: unit }) — the sheet's own unless changed with the pencil.
        figureUnits: units,
        // The sheet's Yearly tab: a row per April–March year ("Avg 22-23"), each figure its months' average —
        // every year from Avg 22-23 to this one, empty ones too, so the table is there before anything is saved.
        yearly: yearlyAverages(monthlyDocs, { from: YEARLY_FROM, to: currentFinancialYear() }),
        monthly: monthlyDocs.filter((d) => d.year === year).map((d) => ({ month: d.month, values: d.values || {}, source: d.source, updatedByName: d.updatedByName })).sort((a, b) => a.month - b.month),
      },
    });
  } catch (error) {
    console.error("Error loading company summary:", error);
    sendError(res, error);
  }
};

const pickCompany = (body) => {
  const objective = String(body.objective || "").trim();
  if (!objective) return { error: "Objective is required" };
  const year = parseYear(body.year);
  if (!year) return { error: "Invalid year" };
  const target = pickMeasure(body.target, "Target");
  if (target.error) return target;
  const baseline = pickMeasure(body.baseline, "Baseline");
  if (baseline.error) return baseline;
  const owner = String(body.owner || "").trim().slice(0, 100);
  const remarks = String(body.remarks || "").trim().slice(0, 500);
  return { data: { objective, year, target: target.measure, baseline: baseline.measure, owner, remarks } };
};

exports.createCompanyObjective = async (req, res) => {
  try {
    const { data, error } = pickCompany(req.body || {});
    if (error) return res.status(400).json({ isOk: false, message: error });
    const created = await CompanyObjective.create({ ...data, createdByName: nameOf(req) });
    await auditCompanyObjective(req, "create", null, created);
    res.status(201).json({ isOk: true, data: created, message: "Objective added" });
  } catch (error) {
    console.error("Error creating company objective:", error);
    sendError(res, error);
  }
};

exports.updateCompanyObjective = async (req, res) => {
  try {
    const existing = mongoose.isValidObjectId(req.params.id) ? await CompanyObjective.findById(req.params.id) : null;
    if (!existing) return res.status(404).json({ isOk: false, message: "Objective not found" });
    const { data, error } = pickCompany({ ...existing.toObject(), ...(req.body || {}) });
    if (error) return res.status(400).json({ isOk: false, message: error });
    const before = existing.toObject();
    Object.assign(existing, data);
    await existing.save();
    await auditCompanyObjective(req, "update", before, existing);
    res.status(200).json({ isOk: true, data: existing, message: "Objective updated" });
  } catch (error) {
    console.error("Error updating company objective:", error);
    sendError(res, error);
  }
};

exports.deleteCompanyObjective = async (req, res) => {
  try {
    const existing = mongoose.isValidObjectId(req.params.id) ? await CompanyObjective.findById(req.params.id) : null;
    if (!existing) return res.status(404).json({ isOk: false, message: "Objective not found" });
    await existing.deleteOne();
    await auditCompanyObjective(req, "delete", existing, null);
    res.status(200).json({ isOk: true, message: "Objective deleted" });
  } catch (error) {
    console.error("Error deleting company objective:", error);
    sendError(res, error);
  }
};


// ── KPI › Who can see (Super Admin / Full access only) ────────────────────

// GET /kpi/departments/:id/access — every active login, and what it can do with
// this department's KPI: everything (Super Admin / Full access), see and edit
// from its Employee record, or what was picked here (see / edit).
const getDepartmentAccess = async (req, res) => {
  try {
    if (!(await isAdminUser(req))) return res.status(403).json({ isOk: false, message: "Only a Full Access user or Super Admin can change who sees a department's KPI" });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ isOk: false, message: "Invalid department" });
    const department = await Department.findById(req.params.id).select("departmentName kpiViewerIds kpiEditorIds").lean();
    if (!department) return res.status(404).json({ isOk: false, message: "Department not found" });
    const [people, admins] = await Promise.all([
      Operator.find({ isActive: { $ne: false } }).select("employeeName employeeCode username departmentIds roleId").populate("roleId", "roleName").sort({ employeeName: 1 }).lean(),
      adminRecipients(),
    ]);
    const adminIds = new Set(admins.filter((a) => a.model === "Operator").map((a) => a.id));
    const viewers = new Set((department.kpiViewerIds || []).map(String));
    const editors = new Set((department.kpiEditorIds || []).map(String));
    const id = String(department._id);
    return res.json({
      isOk: true,
      data: {
        department: { _id: department._id, departmentName: department.departmentName },
        people: (people || []).map((p) => ({
          _id: p._id,
          employeeName: p.employeeName,
          employeeCode: p.employeeCode || "",
          username: p.username || "",
          role: p.roleId?.roleName || "",
          seesAll: adminIds.has(String(p._id)),
          fromRecord: (p.departmentIds || []).some((d) => String(d?._id || d) === id),
          granted: viewers.has(String(p._id)) || editors.has(String(p._id)),
          canEdit: editors.has(String(p._id)),
        })),
      },
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const idList = (raw) => (Array.isArray(raw) && raw.every((x) => mongoose.isValidObjectId(x)) ? [...new Set(raw.map(String))] : null);

// PUT /kpi/departments/:id/access { viewerIds, editorIds } — the logins picked to
// see it, and those picked to edit it (an editor also sees it). The older body
// { operatorIds } still sets just the viewers.
const saveDepartmentAccess = async (req, res) => {
  try {
    if (!(await isAdminUser(req))) return res.status(403).json({ isOk: false, message: "Only a Full Access user or Super Admin can change who sees a department's KPI" });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ isOk: false, message: "Invalid department" });
    const body = req.body || {};
    const viewerIds = idList(body.viewerIds ?? body.operatorIds);
    const editorIds = body.editorIds === undefined ? undefined : idList(body.editorIds);
    if (!viewerIds || editorIds === null) return res.status(400).json({ isOk: false, message: "viewerIds and editorIds must be lists of logins" });
    const department = await Department.findById(req.params.id);
    if (!department) return res.status(404).json({ isOk: false, message: "Department not found" });
    const editors = editorIds ?? (department.kpiEditorIds || []).map(String);
    // An editor sees it anyway — keep the "see" list to the see-only logins.
    const viewers = viewerIds.filter((i) => !editors.includes(i));
    const unique = [...new Set([...viewers, ...editors])];
    const found = unique.length ? await Operator.find({ _id: { $in: unique } }).select("employeeName").lean() : [];
    if (found.length !== unique.length) return res.status(400).json({ isOk: false, message: "One of those logins doesn't exist any more — reopen the list" });
    const beforeViewers = (department.kpiViewerIds || []).map(String);
    const beforeEditors = (department.kpiEditorIds || []).map(String);
    const beforeNames = beforeViewers.length || beforeEditors.length ? await nameMap(Operator, [[...beforeViewers, ...beforeEditors]], "employeeName") : {};
    department.kpiViewerIds = viewers;
    department.kpiEditorIds = editors;
    await department.save();
    const afterNames = Object.fromEntries(found.map((o) => [String(o._id), o.employeeName]));
    const names = (ids, map) => ids.map((i) => map[i] || i).sort().join(", ");
    await recordAudit({
      req, entityType: "department", entity: department._id, label: department.departmentName, action: "update",
      before: { kpiViewers: names(beforeViewers, beforeNames), kpiEditors: names(beforeEditors, beforeNames) },
      after: { kpiViewers: names(viewers, afterNames), kpiEditors: names(editors, afterNames) },
      fields: { kpiViewers: "KPI · who can see", kpiEditors: "KPI · who can edit" },
    });
    return res.json({
      isOk: true,
      message: `${department.departmentName}: ${viewers.length + editors.length} login${viewers.length + editors.length === 1 ? "" : "s"} see its KPI, ${editors.length} of them can edit`,
      data: { viewerIds: viewers, editorIds: editors },
    });
  } catch (error) {
    return sendError(res, error);
  }
};

exports.departmentScope = departmentScope;
exports.getDepartmentAccess = getDepartmentAccess;
exports.saveDepartmentAccess = saveDepartmentAccess;
