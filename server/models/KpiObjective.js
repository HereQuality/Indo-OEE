const mongoose = require("mongoose");
const { UNITS, DIRECTIONS, ROLLUPS } = require("../utils/kpiStandard");

/**
 * models/KpiObjective.js
 * ────────────────────────
 * A department's KPI objective for one year (Data Entry › KPI). Two kinds:
 *
 *   source "entries"  OK Qty is never typed — it's summed each month from the
 *                     data entries of the processes linked here (utils/kpiOkQty.js).
 *   source "manual"   the month's figure is typed on the KPI page — the way the
 *                     company's KPI sheet works (one column per objective, one
 *                     row per month): a %, a count (Nos.), a Ratio, Rs, Days
 *                     or Yes/No. `direction` says which way is good.
 *
 * Baseline and Target are set once per objective, each in the objective's unit.
 */
const UOMS = UNITS;
const TARGET_PERIODS = ["Monthly", "Yearly"];
const SOURCES = ["entries", "manual"];

const measure = {
  value: { type: Number, min: [0, "Value cannot be negative"], default: null },
  uom: { type: String, enum: UOMS, default: "Qty" },
};

const KpiObjectiveSchema = new mongoose.Schema(
  {
    department: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: [true, "Department is required"] },
    objective: { type: String, required: [true, "Objective is required"], trim: true, maxlength: 200 },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    // Where the monthly figure comes from (see above).
    source: { type: String, enum: SOURCES, default: "entries" },
    // Manual: the figure's unit, which way is good, and how the year adds up.
    unit: { type: String, enum: UOMS, default: "Qty" },
    direction: { type: String, enum: DIRECTIONS, default: "up" },
    rollup: { type: String, enum: ROLLUPS, default: "sum" },
    // Manual: the typed figures, one per month (a month not here is blank).
    monthly: [{ _id: false, month: { type: Number, min: 1, max: 12 }, value: { type: Number, min: 0 } }],
    // Entries: whose OK Qty counts toward this objective.
    processes: [{ type: mongoose.Schema.Types.ObjectId, ref: "Process" }],
    baseline: measure,
    target: measure,
    // How the OK Qty column reads: the count itself, or as a % of Target.
    okQtyUom: { type: String, enum: UOMS, default: "Qty" },
    // A Monthly target is compared with each month's figure; a Yearly target
    // with the year so far — the KPI page's Achievement column.
    targetPeriod: { type: String, enum: TARGET_PERIODS, default: "Monthly" },
    // Old month-wise figures loaded from Excel (KPI › Upload Excel): used for a
    // month that has nothing else; a month with entries / a typed figure keeps it.
    uploadedMonths: [{ _id: false, month: { type: Number, min: 1, max: 12 }, okQty: { type: Number, min: 0 } }],
    owner: { type: String, trim: true, maxlength: 100 },
    remarks: { type: String, trim: true, maxlength: 500 },
    isActive: { type: Boolean, default: true },
    // Delete on the KPI page: the logins that took it off their own page. Only
    // theirs — everyone else still sees it, figures and all.
    hiddenFor: [{ type: mongoose.Schema.Types.ObjectId }],
    createdByName: { type: String, trim: true },
  },
  { timestamps: true },
);

KpiObjectiveSchema.index({ department: 1, year: 1 });

module.exports = mongoose.model("KpiObjective", KpiObjectiveSchema);
module.exports.UOMS = UOMS;
module.exports.TARGET_PERIODS = TARGET_PERIODS;
module.exports.SOURCES = SOURCES;
