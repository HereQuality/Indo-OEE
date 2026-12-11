"use strict";
/**
 * controllers/vendor.controller.js
 * ────────────────────────────
 * CRUD for the vendor list used by the entry forms' type-to-search "Vendor
 * Name" box.
 *
 * A copy of machineOperator.controller.js — a name, the processes the vendor
 * is used in (at least one), and an active flag. Same rules otherwise: no
 * duplicate-name check, and delete deactivates first, then removes for good
 * on a second delete of an already inactive vendor.
 */
const mongoose = require("mongoose");
const Vendor = require("../models/Vendor");
const Process = require("../models/Process");
const { sendError, pageParams } = require("../utils/httpErrors");
const { recordAudit, nameMap, plain } = require("../utils/auditTrail");

// The audit trail's view of a vendor: its processes by name.
const VENDOR_FIELDS = { name: "Vendor", processes: "Processes", isActive: "Active" };
const vendorView = async (v) => {
  if (!v) return {};
  const names = await nameMap(Process, [v.processes], "processName");
  return { ...v, processes: (v.processes || []).map((p) => names[String(p)] || String(p)) };
};
const auditVendor = async (req, action, before, after, remark) =>
  recordAudit({ req, entityType: "vendor", entity: (after || before)?._id, label: (after || before)?.name || "", action, before: await vendorView(before), after: await vendorView(after), fields: VENDOR_FIELDS, remark });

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
exports.createVendor = async (req, res) => {
  try {
    const { name, isActive } = req.body;

    if (name !== null && typeof name === "object") {
      return res.status(400).json({ isOk: false, message: "Vendor name must be text" });
    }
    if (!name || !String(name).trim()) {
      return res.status(400).json({ isOk: false, message: "Vendor name is required" });
    }

    const { ids, error } = await pickProcesses(req.body.processes, true);
    if (error) return res.status(400).json({ isOk: false, message: error });

    const created = await Vendor.create({
      name: String(name).trim(),
      processes: ids,
      isActive: isActive !== undefined ? isActive : true,
    });

    await auditVendor(req, "create", null, plain(created));
    res.status(201).json({ isOk: true, data: created, message: "Vendor created successfully" });
  } catch (error) {
    console.error("Error creating vendor:", error);
    sendError(res, error);
  }
};

// ── Update ────────────────────────────────────────────────────────────────
exports.updateVendor = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const { name, isActive } = req.body;

    if (name !== null && typeof name === "object") {
      return res.status(400).json({ isOk: false, message: "Vendor name must be text" });
    }
    if (name !== undefined && !String(name).trim()) {
      return res.status(400).json({ isOk: false, message: "Vendor name cannot be empty" });
    }

    const update = {};
    if (name !== undefined) update.name = String(name).trim();
    if (isActive !== undefined) update.isActive = isActive;
    if (req.body.processes !== undefined) {
      const { ids, error } = await pickProcesses(req.body.processes, true);
      if (error) return res.status(400).json({ isOk: false, message: error });
      update.processes = ids;
    }

    const before = await Vendor.findById(vendorId).lean();
    const vendor = await Vendor.findOneAndUpdate({ _id: vendorId }, update, { new: true });
    if (!vendor) {
      return res.status(404).json({ isOk: false, message: "Vendor not found" });
    }
    await auditVendor(req, "update", before, plain(vendor));

    res.status(200).json({ isOk: true, data: vendor, message: "Vendor updated successfully" });
  } catch (error) {
    console.error("Error updating vendor:", error);
    sendError(res, error);
  }
};

// ── Delete (soft first, then hard) ────────────────────────────────────────
exports.deleteVendor = async (req, res) => {
  try {
    const { vendorId } = req.params;
    const vendor = await Vendor.findById(vendorId);
    if (!vendor) {
      return res.status(404).json({ isOk: false, message: "Vendor not found" });
    }

    const before = plain(vendor);
    if (vendor.isActive) {
      vendor.isActive = false;
      await vendor.save();
      await auditVendor(req, "delete", before, plain(vendor), "Deactivated — the vendor is kept; a second delete removes it");
      return res.status(200).json({ isOk: true, message: "Vendor deactivated successfully" });
    }

    await Vendor.findByIdAndDelete(vendorId);
    await auditVendor(req, "delete", before, null, "Removed");
    return res.status(200).json({ isOk: true, message: "Vendor deleted successfully" });
  } catch (error) {
    console.error("Error deleting vendor:", error);
    sendError(res, error);
  }
};

// ── Get by ID ─────────────────────────────────────────────────────────────
exports.getVendorById = async (req, res) => {
  try {
    const vendor = await Vendor.findById(req.params.vendorId);
    if (!vendor) {
      return res.status(404).json({ isOk: false, message: "Vendor not found" });
    }
    res.status(200).json({ isOk: true, data: vendor });
  } catch (error) {
    console.error("Error fetching vendor:", error);
    sendError(res, error);
  }
};

// ── List all (for the type-to-search box) ─────────────────────────────────
// Each vendor carries its `processes`; every form keeps only its own process's.
exports.listVendors = async (req, res) => {
  try {
    const vendors = await Vendor.find({ isActive: true }).collation({ locale: "en", strength: 2 }).sort({ name: 1 }).lean();
    res.status(200).json({ isOk: true, data: vendors });
  } catch (error) {
    console.error("Error listing vendors:", error);
    sendError(res, error);
  }
};

// ── Search / paginated list ───────────────────────────────────────────────
exports.listVendorsByParams = async (req, res) => {
  try {
    const { skip = 0, per_page = 10, sorton, sortdir, match, isActive } = req.body;
    const page = pageParams(skip, per_page);

    const query = {};
    // Matched as plain text, so a "(" or "*" typed in can't break the search.
    if (match) query.name = { $regex: String(match).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    if (isActive !== undefined) query.isActive = isActive;
    if (req.body.process) query.processes = req.body.process;

    let sortQuery = { createdAt: -1 };
    if (sorton && sortdir) sortQuery = { [sorton]: sortdir === "desc" ? -1 : 1 };

    const [totalCount, vendors] = await Promise.all([
      Vendor.countDocuments(query),
      // Case-insensitive, so "acme" sorts beside "Acme" rather than after every capital.
      Vendor.find(query).collation({ locale: "en", strength: 2 }).sort(sortQuery).skip(page.skip).limit(page.limit).populate("processes", "processName").lean(),
    ]);

    res.status(200).json({ isOk: true, data: [{ count: totalCount, data: vendors }] });
  } catch (error) {
    console.error("Error searching vendors:", error);
    sendError(res, error);
  }
};
