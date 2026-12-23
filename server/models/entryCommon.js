const mongoose = require("mongoose");

/**
 * models/entryCommon.js
 * ───────────────────────
 * Fields every sheet's entry carries (CNC, VMC, SPM, RIVET, PRESS, CONTACT, TROBE, SPRING FOR PINS,
 * AFTER POWDER COATING, RUBBER),
 * spread into each entry schema so the six stay identical.
 */

// Machine Working Status — any of these, ticked on the entry form. Kept in
// step with MACHINE_STATUSES in client/src/utils/productionSheet.js.
const MACHINE_STATUSES = ["Machine Breakdown", "No Manpower", "No Planning"];

const REVIEW_STATUSES = ["pending", "approved", "rejected"];

// Entries one machine (or worker) can have on one date, on every sheet that
// doesn't set its own (MFA, MFD, BPC, RAW CASTING, PRINTING, FINAL ASSEMBLY
// do). Each entry takes a numbered slot 1..DEFAULT_MAX_SLOTS. Kept in step with
// MAX_ENTRIES_PER_DAY in client/src/utils/entryValidation.js. Was 3 until
// 2026-12-02; raised for all machines until per-machine limits exist.
const DEFAULT_MAX_SLOTS = 12;

const reviewerSchema = new mongoose.Schema(
  {
    id: { type: mongoose.Schema.Types.ObjectId },
    model: { type: String, enum: ["User", "Operator"] },
    name: { type: String, default: "" },
    role: { type: String, default: "" },
  },
  { _id: false },
);

const entryCommonFields = {
  // Vendor Name — optional, offered only on processes the vendor is ticked for
  // in Vendor Master (see utils/entryVendor.js). The vendor's name is saved
  // with it, so a renamed or removed vendor still reads right.
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: "Vendor", default: undefined },
  vendorName: { type: String, trim: true, maxlength: 100, default: undefined },
  // Whether this entry's Planned Operator Shift came from Process Master's lock
  // (set by utils/plannedShift.js, never by the request). A locked shift is
  // the machine's whole day, so the day figures count it once however many
  // entries share that date; hours typed on each entry add up instead.
  // Absent on entries saved before this existed.
  plannedLocked: { type: Boolean, default: undefined },
  // Set when the entry's Planned Operator Shift was typed by hand on a locked
  // process that allows it (Process Master's "manual shift" tick) — `lockedHours`
  // is what the lock said then. Set by utils/plannedShift.js, never by the
  // request. Such an entry is always held for OEE Review (utils/entryAudit.js).
  manualShift: {
    type: new mongoose.Schema({ lockedHours: { type: Number } }, { _id: false }),
    default: undefined,
  },
  // "Non Working" = the machine did not run (see utils/workingMode.js); absent = Working.
  workingMode: { type: String, enum: ["Non Working"], default: undefined },
  machineStatus: {
    type: [{ type: String, enum: MACHINE_STATUSES }],
    default: undefined,
  },
  // Availability / Performance / Quality, and the OEE figures, as last saved (fractions, 1 = 100%)
  // — worked out by the server on every save (utils/oeeMetrics.js), so the
  // review list and reports don't depend on the browser's figures.
  oee: {
    availability: { type: Number, default: null },
    performance: { type: Number, default: null },
    quality: { type: Number, default: null },
    // The OEE figures (the day's — see dayOeeFor in utils/oeeMetrics.js): a machine
    // sheet's three, BEFORE POWDER COATING's two, a worker sheet's two Productivity
    // figures. Only the sheet's own are stored.
    oeeLosses: { type: Number, default: undefined },
    oeeLunch: { type: Number, default: undefined },
    oeeLunchCot: { type: Number, default: undefined },
    productivity: { type: Number, default: undefined },
    productivityLunch: { type: Number, default: undefined },
  },
  // Set only while one of those is (or was, when reviewed) above 100% or at
  // 50% and under, or the entry carries a manual shift: the entry is held for
  // OEE Review — see utils/entryAudit.js. The figures themselves are never
  // capped. Pending and rejected entries are left out of every total (the
  // dashboards, the summary mails, the KPI pages — utils/countedEntries.js)
  // until approved.
  review: {
    type: new mongoose.Schema(
      {
        status: { type: String, enum: REVIEW_STATUSES, required: true },
        flagged: { type: [{ metric: String, value: Number, _id: false }], default: [] },
        // The manual Planned Operator Shift this review is for (hours typed, and
        // the locked hours they replaced) — absent when the shift is the lock's.
        manualShift: {
          type: new mongoose.Schema({ hours: Number, lockedHours: Number }, { _id: false }),
          default: undefined,
        },
        flaggedAt: { type: Date },
        // "Approval pending" reminders sent to the approvers (jobs/reviewReminders.js):
        // how many (at most 3) and when the last went.
        remindersSent: { type: Number, default: undefined },
        lastRemindedAt: { type: Date, default: undefined },
        decidedBy: { type: reviewerSchema, default: undefined },
        decidedAt: { type: Date },
        remark: { type: String, trim: true, maxlength: 500, default: "" },
      },
      { _id: false },
    ),
    default: undefined,
  },
};

module.exports = { MACHINE_STATUSES, REVIEW_STATUSES, DEFAULT_MAX_SLOTS, entryCommonFields };
