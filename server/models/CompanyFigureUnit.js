const mongoose = require("mongoose");

/**
 * models/CompanyFigureUnit.js
 * ─────────────────────────────
 * A Company Level Objective figure whose MOU was changed with its pencil
 * (utils/companyMetrics.js FIGURES — `key`): the MOU from the KPI sheet's list
 * (%, Nos., Ratio, Rs, Days, Yes/No) or a typed one. It changes the row's label
 * and how its boxes are typed; the figures stay as typed. A figure with no row
 * here has its sheet MOU (FIGURES `mou`). One for the whole company — every
 * login sees the same.
 */
const CompanyFigureUnitSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, trim: true },
    unit: { type: String, required: true, trim: true, maxlength: 20 },
    updatedByName: { type: String, trim: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model("CompanyFigureUnit", CompanyFigureUnitSchema);
