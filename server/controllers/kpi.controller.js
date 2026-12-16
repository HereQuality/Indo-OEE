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
const Process = require("../models/Process");
const { METRICS, METRIC_KEYS, summarizeMetrics, monthsWithFigures } = require("../utils/companyMetrics");
const { UOMS, TARGET_PERIODS, SOURCES } = require("../models/KpiObjective");
const { DIRECTIONS, ROLLUPS, defaultRollup, planStandard, STANDARD, mouProblem } = require("../utils/kpiStandard");
const { pctOfTarget, statusOf, withMonths, summarizeDepartments } = require("../utils/kpiMonths");
const { isAdminUser, adminRecipients } = require("../utils/adminAccess");
const Operator = require("../models/Operator");
const { sendError } = require("../utils/httpErrors");
const { okQtyByProcessMonth, okQtyAllByYearMonth } = require("../utils/kpiOkQty");
const { planCarry } = require("../utils/kpiCarry");
const { recordAudit, nameMap, plain } = require("../utils/auditTrail");

// The audit trail's view of an objective: department and processes by name,
// Baseline / Target as "value unit".
const measureText = (m) => (m && m.value !== null && m.value !== undefined ? `${m.value} ${m.uom || ""}`.trim() : null);
const OBJECTIVE_FIELDS = { objective: "Objective", department: "Department", year: "Year", source: "Figure from", unit: "Unit", direction: "Better when", rollup: "Year adds up as", processes: "Processes", baseline: "Baseline", target: "Target", targetPeriod: "Target period", okQtyUom: "OK Qty unit", owner: "Owner", remarks: "Remarks", isActive: "Active" };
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

const parseYear = (raw) => {
  const y = raw === undefined || raw === "" ? thisYear() : Number(raw);
  return Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null;
};

// A typed { value, uom } — blank value stays unset; a bad one is an error.
const pickMeasure = (raw, label) => {
  const value = raw?.value === "" || raw?.value === null || raw?.value === undefined ? null : Number(raw.value);
  if (value !== null && (!Number.isFinite(value) || value < 0)) return { error: `${label} must be a number of 0 or more` };
  const uom = raw?.uom === undefined ? "Qty" : raw.uom;
  if (!UOMS.includes(uom)) return { error: `${label} unit must be one of ${UOMS.join(", ")}` };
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

// GET /kpi/objectives?year=&department=  — each objective with its 12 months.
exports.listObjectives = async (req, res) => {
  try {
    const year = parseYear(req.query.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const [scope, editable] = await Promise.all([departmentScope(req), editScope(req)]);
    const query = { year, isActive: { $ne: false } };
    if (req.query.department) {
      if (!mongoose.isValidObjectId(req.query.department)) return res.status(400).json({ isOk: false, message: "Invalid department" });
      if (!inScope(scope, req.query.department)) return res.status(403).json({ isOk: false, message: "You don't have access to this department" });
    }
    if (scope) query.department = { $in: [...scope] };

    const [all, byProcess, departments, previous] = await Promise.all([
      KpiObjective.find(query).populate("department", "departmentName").populate("processes", "processName").sort({ createdAt: 1 }).lean(),
      okQtyByProcessMonth(year),
      // Active departments only (an inactive one keeps its old objectives under "All").
      Department.find({ isActive: { $ne: false }, ...(scope ? { _id: { $in: [...scope] } } : {}) }).select("departmentName kpiHiddenFor").sort({ departmentName: 1 }).lean(),
      // Last year's objectives — what "Copy from last year" would bring over.
      KpiObjective.find({ year: year - 1, isActive: { $ne: false }, ...(scope ? { department: { $in: [...scope] } } : {}) }).select("department objective hiddenFor").lean(),
    ]);
    const carryMissing = planCarry(previous.filter((o) => !hiddenFrom(req, o.hiddenFor)), all, year, { departments: new Set(departments.map((d) => String(d._id))) });
    // What this login deleted from its own page stays for everyone else (and still counts
    // for Load standard / Copy, so they don't make it twice).
    const shownDepartments = departments.filter((d) => !hiddenFrom(req, d.kpiHiddenFor));
    const shownIds = new Set(shownDepartments.map((d) => String(d._id)));
    const hiddenDeptIds = new Set(departments.filter((d) => hiddenFrom(req, d.kpiHiddenFor)).map((d) => String(d._id)));
    const everything = all
      .filter((o) => !hiddenFrom(req, o.hiddenFor) && !hiddenDeptIds.has(String(o.department?._id || o.department)))
      .map((o) => { const { hiddenFor, ...rest } = o; return withMonths(rest, byProcess); });
    const wanted = req.query.department ? everything.filter((o) => String(o.department?._id || o.department) === String(req.query.department)) : everything;
    // What "Load standard" would still add for this year (the company's KPI sheet).
    const standardPlan = planStandard(scope ? departments : await Department.find().select("departmentName").lean(), all);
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
      standard: { missingDepartments: scope ? 0 : standardPlan.departments.length, missingObjectives: standardPlan.objectives.filter((o) => !scope || (o.departmentId && scope.has(o.departmentId))).length },
    });
  } catch (error) {
    console.error("Error listing KPI objectives:", error);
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
  const unit = manual ? (body.unit === undefined || body.unit === "" ? "Nos." : body.unit) : "Qty";
  if (!UOMS.includes(unit)) return { error: `Unit must be one of ${UOMS.join(", ")}` };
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
  if (!UOMS.includes(okQtyUom)) return { error: `OK Qty unit must be one of ${UOMS.join(", ")}` };
  const targetPeriod = body.targetPeriod === undefined || body.targetPeriod === "" ? "Monthly" : body.targetPeriod;
  if (!TARGET_PERIODS.includes(targetPeriod)) return { error: `Target period must be one of ${TARGET_PERIODS.join(", ")}` };
  const owner = String(body.owner || "").trim().slice(0, 100);
  const remarks = String(body.remarks || "").trim().slice(0, 500);
  return { data: { objective, department: body.department, year, source, unit, direction, rollup, processes, baseline: baseline.measure, target: target.measure, okQtyUom, targetPeriod, owner, remarks } };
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

// What the standard set (the company's KPI sheet) would add: departments that
// don't exist yet and, for the year, the objectives that don't. Whole set for
// Super Admin / Full access; one of their own departments for anyone else.
const standardPlanFor = async (req, year, departmentId) => {
  const scope = await editScope(req);
  if (departmentId && !mongoose.isValidObjectId(departmentId)) return { error: "Invalid department" };
  if (departmentId && !inScope(scope, departmentId)) return { error: "You don't have access to this department", status: 403 };
  if (!departmentId && scope) return { error: "Pick one of your departments — only a Super Admin or Full access user loads the whole set", status: 403 };
  const [departments, existing] = await Promise.all([
    Department.find().select("departmentName").lean(),
    KpiObjective.find({ year, isActive: { $ne: false } }).select("department objective").lean(),
  ]);
  return { plan: planStandard(departments, existing, { onlyDepartment: departmentId || null }), departments };
};

// GET /kpi/objectives/standard?year=&department=
exports.standardPlan = async (req, res) => {
  try {
    const year = parseYear(req.query.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const { plan, error, status } = await standardPlanFor(req, year, req.query.department);
    if (error) return res.status(status || 400).json({ isOk: false, message: error });
    res.status(200).json({ isOk: true, data: { year, ...plan, set: STANDARD.map((d) => ({ department: d.department, objectives: d.objectives.length })) } });
  } catch (error) {
    console.error("Error planning standard KPI set:", error);
    sendError(res, error);
  }
};

// Makes the plan: departments first (active, remark "KPI sheet"), then the
// objectives as manual ones with no target yet. Returns what was made.
const applyStandardPlan = async (plan, departments, createdByName) => {
  const byName = new Map(departments.map((d) => [String(d.departmentName).trim().toLowerCase(), d]));
  const madeDepartments = [];
  for (const name of plan.departments) {
    const made = await Department.create({ departmentName: name, isActive: true, remark: "From the KPI sheet" });
    byName.set(name.toLowerCase(), made);
    madeDepartments.push(made);
  }
  const docs = plan.objectives.map((o) => {
    const dept = o.departmentId ? { _id: o.departmentId } : byName.get(o.department.toLowerCase());
    return { department: dept._id, objective: o.objective, year: plan.year, source: "manual", unit: o.unit, direction: o.direction, rollup: o.rollup, processes: [], baseline: { value: null, uom: o.unit }, target: { value: null, uom: o.unit }, okQtyUom: o.unit, targetPeriod: "Monthly", owner: "", remarks: "", createdByName };
  });
  const madeObjectives = docs.length ? await KpiObjective.insertMany(docs) : [];
  return { madeDepartments, madeObjectives };
};
exports.applyStandardPlan = applyStandardPlan;

// POST /kpi/objectives/standard { year, department? }
exports.applyStandard = async (req, res) => {
  try {
    const year = parseYear(req.body?.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const { plan, departments, error, status } = await standardPlanFor(req, year, req.body?.department);
    if (error) return res.status(status || 400).json({ isOk: false, message: error });
    if (!plan.departments.length && !plan.objectives.length) return res.status(200).json({ isOk: true, data: { departments: 0, objectives: 0 }, message: `Everything from the KPI sheet is already there for ${year}` });
    const { madeDepartments, madeObjectives } = await applyStandardPlan({ ...plan, year }, departments, nameOf(req));
    for (const d of madeDepartments) await recordAudit({ req, entityType: "department", entity: d._id, label: d.departmentName, action: "create", after: plain(d), fields: { departmentName: "Department", isActive: "Active", remark: "Remark" }, remark: "KPI › Load standard" });
    await recordAudit({ req, entityType: "kpiObjective", label: `KPI standard set ${year}`, action: "import", remark: `${madeDepartments.length} department${madeDepartments.length === 1 ? "" : "s"}, ${madeObjectives.length} objective${madeObjectives.length === 1 ? "" : "s"} from the KPI sheet` });
    res.status(201).json({ isOk: true, data: { departments: madeDepartments.length, objectives: madeObjectives.length }, message: `${madeDepartments.length} department${madeDepartments.length === 1 ? "" : "s"} and ${madeObjectives.length} objective${madeObjectives.length === 1 ? "" : "s"} added for ${year}` });
  } catch (error) {
    console.error("Error loading standard KPI set:", error);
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

// The metric figures of one row / form: { sales: 12.5, … } for the keys given
// (blank = leave as is). A bad number names the metric.
const pickMetricValues = (raw) => {
  const values = {};
  for (const m of METRICS) {
    if (raw?.[m.key] === undefined) continue;
    const n = parseQty(raw[m.key]);
    if (Number.isNaN(n)) return { error: `${m.label} "${raw[m.key]}" is not a number of 0 or more` };
    if (n !== null && m.unit === "%" && n > 100) return { error: `${m.label} must be 0–100%` };
    values[m.key] = n;
  }
  return { values };
};

// POST /kpi/company/import { rows: [{ year, month, okQty?, sales?, salary?, … }] }
// Old sheets, one row per month: OK Qty goes to CompanyHistory (a month with
// data entries keeps the entries); the business figures to CompanyMonthly.
exports.importCompanyHistory = async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) return res.status(400).json({ isOk: false, message: "No rows to import" });
    if (rows.length > 5000) return res.status(400).json({ isOk: false, message: "At most 5,000 rows in one upload" });
    const errors = [];
    let imported = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const line = Number(r.row) || i + 2;
      const year = parseYear(r.year);
      if (!year) { errors.push({ row: line, message: `Year "${r.year}" is not valid` }); continue; }
      const month = parseMonth(r.month);
      if (!month) { errors.push({ row: line, message: `Month "${r.month}" is not valid` }); continue; }
      const okQty = parseQty(r.okQty);
      if (Number.isNaN(okQty)) { errors.push({ row: line, message: `OK Qty "${r.okQty}" is not a number` }); continue; }
      const picked = pickMetricValues(r);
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

// PUT /kpi/company/monthly { year, month, values: { sales, salary, … } } —
// the month's business figures typed on the page; every metric is written
// (blank clears it).
exports.saveCompanyMonthly = async (req, res) => {
  try {
    const year = parseYear(req.body?.year);
    if (!year) return res.status(400).json({ isOk: false, message: "Invalid year" });
    const month = parseMonth(req.body?.month);
    if (!month) return res.status(400).json({ isOk: false, message: "Invalid month" });
    const raw = req.body?.values || {};
    const picked = pickMetricValues(Object.fromEntries(METRIC_KEYS.map((k) => [k, raw[k] ?? ""])));
    if (picked.error) return res.status(400).json({ isOk: false, message: picked.error });
    const before = await CompanyMonthly.findOne({ year, month }).lean();
    const doc = await CompanyMonthly.findOneAndUpdate(
      { year, month },
      { $set: { values: picked.values, updatedByName: nameOf(req), source: "entry" } },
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
      fields: Object.fromEntries(METRICS.map((m) => [m.key, m.unit === "%" ? `${m.label} (%)` : m.label])),
    });
    res.status(200).json({ isOk: true, data: doc, message: "Monthly figures saved" });
  } catch (error) {
    console.error("Error saving company monthly figures:", error);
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
    const [objectives, entriesAll, history, kpis, byProcess, monthlyDocs] = await Promise.all([
      CompanyObjective.find({ year, isActive: { $ne: false } }).sort({ createdAt: 1 }).lean(),
      okQtyAllByYearMonth(),
      CompanyHistory.find().select("year month okQty").lean(),
      KpiObjective.find({ year, isActive: { $ne: false } }).select("processes target targetPeriod source unit direction rollup monthly uploadedMonths").lean(),
      okQtyByProcessMonth(year),
      // This year's business figures and last year's, for the comparisons.
      CompanyMonthly.find({ year: { $in: [year, year - 1] } }).lean(),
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
    const pcts = kpis.map((k) => withMonths(k, byProcess).yearPct).filter((p) => p !== null);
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
