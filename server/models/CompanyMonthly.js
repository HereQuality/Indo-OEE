const mongoose = require("mongoose");
const { STORED_KEYS } = require("../utils/companyMetrics");

/**
 * models/CompanyMonthly.js
 * ──────────────────────────
 * The company's typed figures for one month (Company Level Objective › the
 * sheet / Upload Excel): RM, FG, WIP, sales, salary, electricity bill (all in
 * rupees), on-time delivery %, customer complaints — utils/companyMetrics.js
 * METRICS — plus the earlier board's Target Sales / Order Booking / typed
 * Inventory Turnover, kept as they were. A figure left blank stays null and is
 * simply not counted.
 */
const values = Object.fromEntries(STORED_KEYS.map((k) => [k, { type: Number, min: [0, "Figures cannot be negative"], default: null }]));

const CompanyMonthlySchema = new mongoose.Schema(
  {
    year: { type: Number, required: true, min: 2000, max: 2100 },
    month: { type: Number, required: true, min: 1, max: 12 },
    values: { type: new mongoose.Schema(values, { _id: false }), default: () => ({}) },
    updatedByName: { type: String, trim: true },
    source: { type: String, enum: ["entry", "excel"], default: "entry" },
  },
  { timestamps: true },
);

CompanyMonthlySchema.index({ year: 1, month: 1 }, { unique: true });

module.exports = mongoose.model("CompanyMonthly", CompanyMonthlySchema);
