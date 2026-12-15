"use strict";
/**
 * seed/seedKpiStandard.js
 * ─────────────────────────
 * Loads the company's standard KPI set (utils/kpiStandard.js — the departments
 * and objectives of the "INDO (KPI)" Google Sheet) into the database:
 *
 *   node seed/seedKpiStandard.js            this year
 *   node seed/seedKpiStandard.js 2027       another year
 *
 * Idempotent: a department that exists (any case) is kept, an objective that
 * already exists in that department's year is kept; only what's missing is
 * made. The same thing the KPI page's "Load standard" button does.
 */
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const mongoose = require("mongoose");
const connectDB = require("../config/db");
const Department = require("../models/Department");
const KpiObjective = require("../models/KpiObjective");
const { planStandard } = require("../utils/kpiStandard");
const { applyStandardPlan } = require("../controllers/kpi.controller");

(async () => {
  const year = Number(process.argv[2]) || new Date().getFullYear();
  await connectDB();
  const [departments, existing] = await Promise.all([
    Department.find().select("departmentName").lean(),
    KpiObjective.find({ year, isActive: { $ne: false } }).select("department objective").lean(),
  ]);
  const plan = planStandard(departments, existing);
  console.log(`KPI standard set for ${year}: ${plan.departments.length} department(s) and ${plan.objectives.length} objective(s) to add`);
  const { madeDepartments, madeObjectives } = await applyStandardPlan({ ...plan, year }, departments, "seed");
  for (const d of madeDepartments) console.log(`  + department ${d.departmentName}`);
  console.log(`  + ${madeObjectives.length} objective(s)`);
  await mongoose.disconnect();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
