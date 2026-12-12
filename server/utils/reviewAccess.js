const mongoose = require("mongoose");
const Process = require("../models/Process");
const Machine = require("../models/Machine");
const Operator = require("../models/Operator");
const RoleMaster = require("../models/RoleMaster");
const { accessOf, adminRecipients } = require("./adminAccess");
const { pageOf, isWorkerProcess } = require("./processAccess");

/**
 * utils/reviewAccess.js
 * ───────────────────────
 * Who may see and decide an entry held for OEE Review. Super Admin and Full
 * access users (utils/adminAccess.js): every process. A process's OEE review
 * approvers (Process.reviewApprovers — operators by name, or whole roles,
 * picked in Process Master): that process's entries only. Everyone else:
 * nothing. The same scope decides who is notified when an entry is held.
 */

const validId = (id) => !!id && mongoose.isValidObjectId(String(id));

// The processes (active) this person was picked as an approver of.
const approverProcesses = async (req) => {
  const me = String(req.user?._id || "");
  const role = String(req.user?.roleId?._id || req.user?.roleId || "");
  const or = [];
  if (validId(me)) or.push({ "reviewApprovers.operators": me });
  if (validId(role)) or.push({ "reviewApprovers.roles": role });
  if (!or.length) return [];
  return Process.find({ isActive: { $ne: false }, $or: or }).select("processName").sort({ createdAt: 1 }).lean();
};

/**
 * (req) → { isAdmin, role, canReview, processIds, processes }, worked out once
 * per request. `processIds` is null for an admin (every process), else the
 * ids (strings) of the processes this person approves for. `processes` names
 * them for the screens.
 */
const reviewScopeOf = async (req) => {
  if (req._reviewScope) return req._reviewScope;
  const { isAdmin, role } = await accessOf(req);
  let processIds = null;
  let processes = [];
  if (!isAdmin) {
    const list = await approverProcesses(req);
    processIds = list.map((p) => String(p._id));
    processes = list.map((p) => ({ _id: String(p._id), processName: p.processName }));
  }
  req._reviewScope = { isAdmin, role, canReview: isAdmin || processIds.length > 0, processIds, processes };
  return req._reviewScope;
};

// Route guard: 403 unless an admin or an approver of at least one process.
const requireReviewer = async (req, res, next) => {
  try {
    if ((await reviewScopeOf(req)).canReview) return next();
    return res.status(403).json({ isOk: false, message: "Only a Full Access user, Super Admin or the process's OEE review approver can do this" });
  } catch (error) {
    return res.status(500).json({ isOk: false, message: error.message });
  }
};

// Which process an entry belongs to: a worker sheet's entry carries it; a
// machine sheet's entry is on its machine. null when it has neither.
const processIdOfEntry = async (entry) => {
  if (entry?.process) return String(entry.process._id || entry.process);
  if (!entry?.machine) return null;
  const machine = await Machine.findById(entry.machine).select("process").lean();
  return machine?.process ? String(machine.process) : null;
};

// Whether this person may review (list, decide, re-shift) this entry.
const canReviewEntry = async (req, entry) => {
  const scope = await reviewScopeOf(req);
  if (scope.isAdmin) return true;
  if (!scope.processIds.length) return false;
  const processId = await processIdOfEntry(entry);
  return !!processId && scope.processIds.includes(processId);
};

// The approvers of one process, as notification recipients: the operators
// picked by name plus every active operator on a picked role.
const approverRecipients = async (processId) => {
  if (!validId(processId)) return [];
  const process = await Process.findById(processId).select("reviewApprovers").lean();
  const operators = (process?.reviewApprovers?.operators || []).map(String);
  const roles = process?.reviewApprovers?.roles || [];
  const onRoles = roles.length ? await Operator.find({ roleId: { $in: roles }, isActive: { $ne: false } }).select("_id").lean() : [];
  const ids = [...new Set([...operators, ...onRoles.map((o) => String(o._id))])];
  return ids.map((id) => ({ model: "Operator", id }));
};

// Everyone a "review needed" notification goes to for an entry of `processId`:
// every admin, and that process's approvers (each once).
const reviewRecipients = async (processId) => {
  const [admins, approvers] = await Promise.all([adminRecipients(), approverRecipients(processId)]);
  const seen = new Set();
  return [...admins, ...approvers].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
};

// The approvers of a process by name, for the form and the audit trail.
const approverNames = async (reviewApprovers) => {
  const [ops, rls] = await Promise.all([
    Operator.find({ _id: { $in: reviewApprovers?.operators || [] } }).select("employeeName").lean(),
    RoleMaster.find({ _id: { $in: reviewApprovers?.roles || [] } }).select("roleName").lean(),
  ]);
  return { operators: ops.map((o) => o.employeeName).sort(), roles: rls.map((r) => r.roleName).sort() };
};

// A process's data-entry page → the sheet key its entries are logged under
// (utils/entryAudit.js SHEET_LABELS), so an approver's audit log can be
// narrowed to their processes' worker sheets (whose rows carry no machine).
const SHEET_BY_PAGE = {
  "cnc-data-entry": "cnc", "vmc-data-entry": "vmc", "spm-data-entry": "spm", "rivet-data-entry": "rivet", "press-data-entry": "press",
  "contact-data-entry": "contact", "trobe-data-entry": "trobe", "spring-data-entry": "spring", "powder-coating-data-entry": "powder",
  "rubber-data-entry": "rubber", "injection-moulding-data-entry": "injection", "embossing-data-entry": "embossing",
  "before-powder-coating-data-entry": "bpc", "final-assembly-data-entry": "finalAssembly", "printing-data-entry": "printing",
  "raw-casting-data-entry": "rawCasting", "modular-frame-drilling-data-entry": "mfd", "modular-frame-assembly-data-entry": "mfa",
};
const sheetOfProcess = (process) => {
  const page = pageOf(process);
  return page ? SHEET_BY_PAGE[page.split("/").pop()] || null : null;
};

// The audit-log filter for an approver: rows of their processes' machines, of
// their worker processes' sheets (a worker row's "machine" is the worker, so
// the sheet is what places it), or about the processes themselves.
const approverLogFilter = async (processIds) => {
  const [machines, processes] = await Promise.all([
    Machine.find({ process: { $in: processIds } }).select("_id").lean(),
    Process.find({ _id: { $in: processIds } }).select("processName dataEntryMenu").lean(),
  ]);
  const sheets = processes.filter(isWorkerProcess).map(sheetOfProcess).filter(Boolean);
  return {
    $or: [
      { machine: { $in: machines.map((m) => m._id) } },
      ...(sheets.length ? [{ sheet: { $in: sheets } }] : []),
      { entityType: "process", entity: { $in: processIds.map((id) => new mongoose.Types.ObjectId(id)) } },
    ],
  };
};

module.exports = { reviewScopeOf, requireReviewer, processIdOfEntry, canReviewEntry, approverRecipients, reviewRecipients, approverNames, approverLogFilter, sheetOfProcess };
