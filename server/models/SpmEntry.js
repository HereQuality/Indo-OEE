const mongoose = require("mongoose");
const { DEFAULT_MAX_SLOTS, entryCommonFields } = require("./entryCommon");
const { STOPPAGE_KEYS } = require("./ProductionEntry");
const { rejectFields } = require("./rejectFields");

/**
 * models/SpmEntry.js
 * ────────────────────
 * One row of the SPM Data Entry sheet. Same idea as ProductionEntry/VmcEntry —
 * keyed by (date, machine, slot), up to three per machine per date, and it only
 * exists while something is typed into it — but with the SPM sheet's own
 * columns: four operation times (Loading, Process, Unloading and Cleaning,
 * Other Operations) that sum to Total Cycle Time, set once on the Part
 * (required there for an SPM part) and copied onto the entry when picked —
 * same mechanism as CNC's own eight operations (excludedOps lets an entry
 * tick one off, subtracting it from this entry's Total Cycle Time only) — and
 * three reference figures (No. of Holes in One Piece, No. of Piece in One
 * Cycle, Stroke Required for One Piece) that are typed and shown on the sheet
 * but don't feed any formula yet — nobody has given us the rule connecting
 * them to Ideal Quantity, so they stay display-only until that's confirmed
 * against real data. A typed Rejected Quantity, same as VMC (no reject-reason
 * split).
 *
 * Only the entered values are stored. Every calculated column (Total Cycle
 * Time, Ideal Qty, Effective Run Time, OEE, …) is derived on display — see
 * client/src/utils/spmSheet.js, which feeds the same formulas the CNC sheet uses.
 */
const HHMM = [/^([01]\d|2[0-3]):([0-5]\d)$/, "Time must be HH:mm"];

const minutes = { type: Number, min: [0, "Minutes cannot be negative"], max: [1440, "Minutes cannot exceed 1440"] };
const seconds = { type: Number, min: [0, "Seconds cannot be negative"] };

const SpmEntrySchema = new mongoose.Schema(
  {
    // UTC midnight of the sheet date.
    date: { type: Date, required: [true, "Date is required"] },
    machine: { type: mongoose.Schema.Types.ObjectId, ref: "Machine", required: [true, "Machine is required"] },
    slot: { type: Number, required: true, min: 1, max: DEFAULT_MAX_SLOTS },

    operator: { type: String, trim: true, maxlength: 60, default: "" },

    item: { type: mongoose.Schema.Types.ObjectId, ref: "Item", default: null },
    itemName: { type: String, trim: true, maxlength: 120, default: "" },
    drawingNo: { type: String, trim: true, maxlength: 70, default: "" },
    // Picked from the sheet's own Setup No. list (utils/setupNumbers.js).
    setupNo: { type: String, trim: true, maxlength: 40, default: "" },

    // Reference figures only — not part of any formula yet.
    noOfHoles: { type: Number, min: [0, "No. of Holes cannot be negative"] },
    piecesPerCycle: { type: Number, min: [0, "No. of Piece In One Cycle cannot be negative"] },
    strokeRequired: { type: Number, min: [0, "Stroke Required cannot be negative"] },

    // Loading, Process, Unloading and Cleaning, Other Operations — copied from
    // the Part when picked (display only, like CNC's own eight operations).
    loadingSec: seconds,
    processSec: seconds,
    unloadingCleaningSec: seconds,
    otherOperationsSec: seconds,
    // The cycle time every formula actually uses, copied from the item's own
    // Total Cycle Time (the four operations' own sum there) — not derived from
    // the operations above, same reasoning as ProductionEntry's own field.
    totalCycleSec: { type: Number, min: [0, "Cycle time cannot be negative"] },
    // Which of the four operations above didn't apply on THIS entry — their
    // seconds are subtracted out of totalCycleSec for this entry only; the
    // item's own master values are never touched. Same mechanism as CNC's
    // ProductionEntry.excludedOps, just this sheet's own four keys.
    excludedOps: {
      type: [{ type: String, enum: ["loadingSec", "processSec", "unloadingCleaningSec", "otherOperationsSec"] }],
      default: [],
    },

    machineOnTime: { type: String, match: HHMM },
    machineOffTime: { type: String, match: HHMM },

    okQty: { type: Number, min: [0, "OK Quantity cannot be negative"] },
    rejectedQty: { type: Number, min: [0, "Rejected Quantity cannot be negative"] },
    // Actual Quantity + the Rejection Master split (rejectedQty above = Actual − OK).
    ...rejectFields,

    plannedOperatorShiftHours: { type: Number, min: [0, "Planned Operator Shift Time cannot be negative"], max: 24 },

    ...Object.fromEntries(STOPPAGE_KEYS.map((k) => [k, minutes])),

    remarks: { type: String, trim: true, maxlength: 500, default: "" },
    // Why "Others" downtime was used — required whenever that box has minutes.
    otherMinRemark: { type: String, trim: true, maxlength: 300, default: "" },

    // Machine Working Status, the server-worked Availability / Performance /
    // Quality, and Admin review state — shared by every sheet (entryCommon.js).
    ...entryCommonFields,

    updatedBy: { type: mongoose.Schema.Types.ObjectId, refPath: "updatedByModel" },
    updatedByModel: { type: String, enum: ["User", "Operator"] },

    // Super Admin's 24-hour override of the 2-working-day lock — see
    // ProductionEntry.unlockedUntil.
    unlockedUntil: { type: Date, default: null },
  },
  { timestamps: true },
);

SpmEntrySchema.index({ date: 1, machine: 1, slot: 1 }, { unique: true });
SpmEntrySchema.index({ "review.status": 1 }, { sparse: true });

module.exports = mongoose.model("SpmEntry", SpmEntrySchema);
