"use strict";
/**
 * controllers/machineOperator.controller.js
 * ────────────────────────────
 * CRUD for the shop-floor operator list used by Production Data Entry's
 * "Operator" dropdown (ProductionEntry.operator).
 *
 * Deliberately separate from operator.controller.js, which owns the
 * Operator MODEL — the platform's people/login records (employeeCode,
 * departments, roles, password). A MachineOperator is just a name on the
 * shop floor and never logs in, so the two are not interchangeable.
 */
const mongoose = require("mongoose");
const MachineOperator = require("../models/MachineOperator");
const Process = require("../models/Process");
const { sendError, pageParams } = require("../utils/httpErrors");
const { recordAudit, nameMap, plain } = require("../utils/auditTrail");

// The audit trail's view of a shop-floor operator: their processes by name.
const OPERATOR_FIELDS = { name: "Operator", processes: "Processes", isActive: "Active" };
const operatorView = async (o) => {
  if (!o) return {};
  const names = await nameMap(Process, [o.processes], "processName");
  return { ...o, processes: (o.processes || []).map((p) => names[String(p?._id || p)] || String(p)) };
};
const auditOperator = async (req, action, before, after, remark) =>
  recordAudit({ req, entityType: "machineOperator", entity: (after || before)?._id, label: (after || before)?.name || "", action, before: await operatorView(before), after: await operatorView(after), fields: OPERATOR_FIELDS, remark });

// The processes this person may pick and see on the Operators page, as a Set
// of id strings, or null when there is no limit. The Operators page is open to
// every process for every login (user decision 2026-12-15): it lists and saves
// all of them, whatever data-entry pages the role can view. Kept as a helper so
// the checks below stay in one place if a limit is ever wanted again.
const visibleProcesses = async () => null;

// Is this operator (its `processes` ids or populated docs) in a process they may see?
const inScope = (operator, allowed) =>
  !allowed || (operator.processes || []).some((p) => allowed.has(String(p?._id || p)));

// The request's processes as a de-duplicated id list, or { error }. A process
// that no longer exists (deleted since this record was saved — the form still
// sends the old link, unseen) is dropped rather than refused, so the record can
// be saved again. Required (at least one) when `required` is set.
const pickProcesses = async (raw, required) => {
  if (raw === undefined) return required ? { error: "Select at least one process" } : { ids: undefined };
  const list = [...new Set((Array.isArray(raw) ? raw : [raw]).map((v) => String(v?._id || v || "").trim()).filter(Boolean))];
  if (list.some((id) => !mongoose.isValidObjectId(id))) return { error: "Unknown process selected" };
  const existing = list.length ? new Set((await Process.find({ _id: { $in: list } }).select("_id").lean()).map((p) => String(p._id))) : new Set();
  const ids = list.filter((id) => existing.has(id));
  if (required && !ids.length) return { error: "Select at least one process" };
  return { ids };
};

// ── Create ────────────────────────────────────────────────────────────────
exports.createMachineOperator = async (req, res) => {
  try {
    const { name, isActive } = req.body;

    if (name !== null && typeof name === "object") {
      return res.status(400).json({ isOk: false, message: "Operator name must be text" });
    }
    if (!name || !String(name).trim()) {
      return res.status(400).json({ isOk: false, message: "Operator name is required" });
    }

    const { ids, error } = await pickProcesses(req.body.processes, true);
    if (error) return res.status(400).json({ isOk: false, message: error });
    const allowed = await visibleProcesses(req);
    if (allowed && ids.some((id) => !allowed.has(String(id)))) {
      return res.status(403).json({ isOk: false, message: "You don't have access to one of the selected processes" });
    }

    const created = await MachineOperator.create({
      name: String(name).trim(),
      processes: ids,
      isActive: isActive !== undefined ? isActive : true,
    });

    await auditOperator(req, "create", null, plain(created));
    res.status(201).json({ isOk: true, data: created, message: "Operator created successfully" });
  } catch (error) {
    console.error("Error creating machine operator:", error);
    sendError(res, error);
  }
};

// ── Update ────────────────────────────────────────────────────────────────
exports.updateMachineOperator = async (req, res) => {
  try {
    const { operatorId } = req.params;
    const { name, isActive } = req.body;

    if (name !== null && typeof name === "object") {
      return res.status(400).json({ isOk: false, message: "Operator name must be text" });
    }
    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ isOk: false, message: "Operator name cannot be empty" });
    }

    const update = {};
    if (name !== undefined) update.name = String(name).trim();
    if (isActive !== undefined) update.isActive = isActive;
    if (req.body.processes !== undefined) {
      const { ids, error } = await pickProcesses(req.body.processes, true);
      if (error) return res.status(400).json({ isOk: false, message: error });
      const allowedNew = await visibleProcesses(req);
      if (allowedNew && ids.some((id) => !allowedNew.has(String(id)))) {
        return res.status(403).json({ isOk: false, message: "You don't have access to one of the selected processes" });
      }
      update.processes = ids;
    }

    const allowed = await visibleProcesses(req);
    if (allowed) {
      const existing = await MachineOperator.findById(operatorId).select("processes").lean();
      if (existing && !inScope(existing, allowed)) return res.status(404).json({ isOk: false, message: "Operator not found" });
    }
    const before = await MachineOperator.findById(operatorId).lean();
    const operator = await MachineOperator.findOneAndUpdate({ _id: operatorId }, update, { new: true });
    if (!operator) {
      return res.status(404).json({ isOk: false, message: "Operator not found" });
    }
    await auditOperator(req, "update", before, plain(operator));

    res.status(200).json({ isOk: true, data: operator, message: "Operator updated successfully" });
  } catch (error) {
    console.error("Error updating machine operator:", error);
    sendError(res, error);
  }
};

// ── Delete (soft first, then hard) ────────────────────────────────────────
exports.deleteMachineOperator = async (req, res) => {
  try {
    const { operatorId } = req.params;
    const operator = await MachineOperator.findById(operatorId);
    if (!operator || !inScope(operator, await visibleProcesses(req))) {
      return res.status(404).json({ isOk: false, message: "Operator not found" });
    }

    const before = plain(operator);
    if (operator.isActive) {
      operator.isActive = false;
      await operator.save();
      await auditOperator(req, "delete", before, plain(operator), "Deactivated — the operator is kept; a second delete removes it");
      return res.status(200).json({ isOk: true, message: "Operator deactivated successfully" });
    }

    await MachineOperator.findByIdAndDelete(operatorId);
    await auditOperator(req, "delete", before, null, "Removed");
    return res.status(200).json({ isOk: true, message: "Operator deleted successfully" });
  } catch (error) {
    console.error("Error deleting machine operator:", error);
    sendError(res, error);
  }
};

// ── Get by ID ─────────────────────────────────────────────────────────────
exports.getMachineOperatorById = async (req, res) => {
  try {
    const operator = await MachineOperator.findById(req.params.operatorId);
    if (!operator || !inScope(operator, await visibleProcesses(req))) {
      return res.status(404).json({ isOk: false, message: "Operator not found" });
    }
    res.status(200).json({ isOk: true, data: operator });
  } catch (error) {
    console.error("Error fetching machine operator:", error);
    sendError(res, error);
  }
};

// ── List all (for dropdown) ───────────────────────────────────────────────
exports.listMachineOperators = async (req, res) => {
  try {
    const operators = await MachineOperator.find({ isActive: true }).collation({ locale: "en", strength: 2 }).sort({ name: 1 }).lean();
    res.status(200).json({ isOk: true, data: operators });
  } catch (error) {
    console.error("Error listing machine operators:", error);
    sendError(res, error);
  }
};

// ── Search / paginated list ───────────────────────────────────────────────
exports.listMachineOperatorsByParams = async (req, res) => {
  try {
    const { skip = 0, per_page = 10, sorton, sortdir, match, isActive } = req.body;
    const page = pageParams(skip, per_page);

    const query = {};
    // Matched as plain text, so a "(" or "*" typed in can't break the search.
    if (match) query.name = { $regex: String(match).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    if (isActive !== undefined) query.isActive = isActive;
    const allowed = await visibleProcesses(req);
    if (allowed) {
      // Only operators of a process this person can see; a process picked in the
      // filter that they can't see gives nothing.
      const mine = [...allowed];
      query.processes = req.body.process ? (allowed.has(String(req.body.process)) ? req.body.process : { $in: [] }) : { $in: mine };
    } else if (req.body.process) query.processes = req.body.process;

    let sortQuery = { createdAt: -1 };
    if (sorton && sortdir) sortQuery = { [sorton]: sortdir === "desc" ? -1 : 1 };

    const [totalCount, operators] = await Promise.all([
      MachineOperator.countDocuments(query),
      // Case-insensitive, so "acme" sorts beside "Acme" rather than after every capital.
      MachineOperator.find(query).collation({ locale: "en", strength: 2 }).sort(sortQuery).skip(page.skip).limit(page.limit).populate("processes", "processName").lean(),
    ]);

    // Badges show only the processes they can see.
    const shown = allowed ? operators.map((o) => ({ ...o, processes: (o.processes || []).filter((p) => allowed.has(String(p?._id || p))) })) : operators;
    res.status(200).json({ isOk: true, data: [{ count: totalCount, data: shown }] });
  } catch (error) {
    console.error("Error searching machine operators:", error);
    sendError(res, error);
  }
};

// ── Excel upload (same steps as Machines') ────────────────────────────────

const { buildTemplate, readUpload, parseActive, NAME_MAX } = require("../utils/operatorImport");

const nameKey = (s) => String(s || "").trim().toLowerCase();

// The template: a Yes column for each active process (in the order the
// software lists processes), and who is already in the software (name,
// processes, active) for the Existing operators sheet.
exports.operatorImportTemplate = async (req, res) => {
  try {
    const allowed = await visibleProcesses(req);
    const processes = await Process.find({}).select("processName isActive").sort({ createdAt: 1, _id: 1 }).lean();
    const operators = await MachineOperator.find({}).collation({ locale: "en", strength: 2 }).sort({ name: 1 }).populate("processes", "processName").lean();
    const buffer = await buildTemplate({
      processNames: processes.filter((p) => p.isActive !== false && (!allowed || allowed.has(String(p._id)))).map((p) => p.processName),
      operators: operators.filter((o) => inScope(o, allowed) || !(o.processes || []).length).map((o) => ({ name: o.name, processes: (o.processes || []).map((p) => p?.processName).filter(Boolean), isActive: o.isActive })),
    });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="Operators-template.xlsx"');
    res.send(buffer);
  } catch (error) {
    console.error("Error building the operator template:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

/**
 * Each uploaded row checked against the Add Operator form's own rules and the
 * database: Operator Name compulsory, at most 100 characters; at least one
 * process (as many as the operator works in), each an active process (any
 * case; repeats ignored); Is Active Yes / No. The same name may be a different person in another process, so a row is
 * only a repeat when that name is already in one of its processes, in the
 * software or higher up the file. Returns { ready: [...], errors: [{ row, message }] }.
 */
const checkOperatorRows = async (req, rows, processes) => {
  const allowed = await visibleProcesses(req);
  const processByName = new Map(processes.map((p) => [nameKey(p.processName), p]));
  const processName = new Map(processes.map((p) => [String(p._id), p.processName]));
  const existing = await MachineOperator.find({}).select("name processes isActive").lean();
  // name → [{ ids: Set, isActive, row? }] for the software, then the file.
  const byName = new Map();
  const remember = (name, entry) => byName.set(nameKey(name), [...(byName.get(nameKey(name)) || []), entry]);
  existing.forEach((o) => remember(o.name, { ids: new Set((o.processes || []).map(String)), isActive: o.isActive !== false }));

  const ready = [];
  const errors = [];
  for (const r of rows) {
    const problems = [...(r.problems || [])];
    const name = r.name;
    if (!name) problems.push("Operator Name is blank (compulsory)");
    else if (name.length > NAME_MAX) problems.push(`Operator Name must be ${NAME_MAX} characters or fewer`);

    const ids = [];
    if (!r.processes.length && !problems.length) problems.push("No process: put Yes under at least one process (compulsory)");
    for (const typed of r.processes) {
      const p = processByName.get(nameKey(typed));
      if (!p) problems.push(`Process "${typed}" not found`);
      else if (p.isActive === false) problems.push(`Process "${p.processName}" is not active`);
      else if (allowed && !allowed.has(String(p._id))) problems.push(`You don't have access to process "${p.processName}"`);
      else if (!ids.includes(String(p._id))) ids.push(String(p._id));
    }

    if (name && name.length <= NAME_MAX && ids.length) {
      for (const other of byName.get(nameKey(name)) || []) {
        // One saved before processes existed is offered in every process.
        if (!other.row && !other.ids.size) {
          problems.push(`Operator "${name}" already exists with no process set (offered in every process): set its process with the pencil instead`);
          break;
        }
        const shared = ids.filter((id) => other.ids.has(id)).map((id) => processName.get(id));
        if (!shared.length) continue;
        if (other.row) problems.push(`"${name}" in ${shared.join(", ")} is also on row ${other.row}`);
        else problems.push(`Operator "${name}" already exists in ${shared.join(", ")}${other.isActive ? "" : ' (inactive: switch "Active only" off to find it)'}`);
        break;
      }
    }

    const isActive = parseActive(r.isActive);
    if (isActive === null) problems.push(`Is Active must be Yes or No (not "${r.isActive}")`);

    if (name && ids.length) remember(name, { ids: new Set(ids), row: r.row });
    if (problems.length) errors.push({ row: r.row, message: problems.join("; ") });
    else ready.push({ row: r.row, name, processes: ids, processNames: ids.map((id) => processName.get(id)), isActive });
  }
  return { ready, errors };
};

/**
 * The filled template. With dryRun=true nothing is saved: { ready, errors,
 * total } for the preview. Without it the good rows are added, one by one,
 * each written to the audit trail: { imported, errors, total }.
 */
exports.importMachineOperators = async (req, res) => {
  try {
    if (!req.file?.buffer) return res.status(400).json({ isOk: false, message: "Choose an Excel file (.xlsx) to upload" });
    // Every process, turned off ones too: a column headed with one is then
    // reported as "not active" instead of being ignored.
    const processes = await Process.find({}).select("processName isActive").lean();
    const { rows, error } = await readUpload(req.file.buffer, { processNames: processes.map((p) => p.processName) });
    if (error) return res.status(400).json({ isOk: false, message: error });
    if (!rows.length) return res.status(400).json({ isOk: false, message: "The file has no operators below the headings" });
    const { ready, errors } = await checkOperatorRows(req, rows, processes);
    const dryRun = String(req.body?.dryRun ?? req.query?.dryRun ?? "") === "true";
    if (dryRun) return res.status(200).json({ isOk: true, data: { ready, errors, total: rows.length } });

    let imported = 0;
    for (const r of ready) {
      try {
        // Checked again here: someone may have added the same operator meanwhile.
        const twin = await MachineOperator.findOne({ name: r.name, $or: [{ processes: { $in: r.processes } }, { processes: { $size: 0 } }, { processes: { $exists: false } }] }).collation({ locale: "en", strength: 2 }).select("_id").lean();
        if (twin) {
          errors.push({ row: r.row, message: `Operator "${r.name}" already exists in ${r.processNames.join(", ")}` });
          continue;
        }
        const created = await MachineOperator.create({ name: r.name, processes: r.processes, isActive: r.isActive });
        await auditOperator(req, "create", null, plain(created), "Added from the Excel upload");
        imported += 1;
      } catch (e) {
        errors.push({ row: r.row, message: e.message });
      }
    }
    errors.sort((a, b) => a.row - b.row);
    res.status(200).json({
      isOk: true,
      data: { imported, errors, total: rows.length },
      message: `${imported} operator${imported === 1 ? "" : "s"} added${errors.length ? `, ${errors.length} row${errors.length === 1 ? "" : "s"} skipped` : ""}`,
    });
  } catch (error) {
    console.error("Error importing machine operators:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};
