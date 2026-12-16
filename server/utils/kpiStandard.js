"use strict";
/**
 * utils/kpiStandard.js
 * ─────────────────────
 * The company's standard KPI set — the departments and objectives of the
 * "INDO (KPI)" Google Sheet, one tab per department, one column per objective.
 * KPI › "Load standard" (and seed/seedKpiStandard.js) makes the departments
 * that are missing and, for a year, the objectives that are missing; nothing
 * that already exists is touched, so it is safe to run every new year.
 *
 *   unit       what the monthly figure is: "%", "Nos.", "Ratio", "Rs", "Days", "Yes/No"
 *   direction  "up" = higher is better · "down" = lower is better
 *   rollup     how the year adds up: "sum" of the months or their "avg"
 *              (left out = the unit's default, see defaultRollup)
 */
const UNITS = ["Qty", "%", "Nos.", "Ratio", "Rs", "Days", "Yes/No"];
const DIRECTIONS = ["up", "down"];
const ROLLUPS = ["sum", "avg"];

// The rule for each MOU (client utils/kpi.js MOU_RULES, mobile kpi_logic.dart mouRules):
// the most decimals it takes and its top value. Every figure is 0 or more.
const MOU_RULES = {
  Qty: { dp: 0, max: null },
  "Nos.": { dp: 0, max: null },
  "%": { dp: 2, max: 100 },
  Ratio: { dp: 2, max: null },
  Rs: { dp: 2, max: null },
  Days: { dp: 1, max: 366 },
};

// What's wrong with figure n in this MOU, or null (blank is fine). Yes/No is 1 or 0.
const mouProblem = (n, unit) => {
  if (n === null || n === undefined) return null;
  if (!Number.isFinite(n) || n < 0) return "must be a number of 0 or more";
  if (unit === "Yes/No") return n === 0 || n === 1 ? null : "is Yes/No — 1 for Yes or 0 for No";
  const rule = MOU_RULES[unit];
  if (!rule) return null;
  if (rule.max !== null && n > rule.max) return unit === "%" ? "can't be over 100%" : `can't be over ${rule.max} ${unit}`;
  const decimals = (String(n).split(".")[1] || "").length;
  if (decimals > rule.dp) return rule.dp === 0 ? `is ${unit} — a whole number, no decimals` : `takes up to ${rule.dp} decimal${rule.dp === 1 ? "" : "s"} in ${unit}`;
  return null;
};

// A % / ratio / day-count / yes-no averages over the months; a count or an amount adds up.
const defaultRollup = (unit) => (["%", "Ratio", "Days", "Yes/No"].includes(unit) ? "avg" : "sum");

// [objective, unit, direction, rollup?]
const up = (name, unit, rollup) => ({ objective: name, unit, direction: "up", ...(rollup ? { rollup } : {}) });
const down = (name, unit, rollup) => ({ objective: name, unit, direction: "down", ...(rollup ? { rollup } : {}) });
// Snapshot counts (pending, shortages, outstanding) average over the year rather than add up.
const snap = (name, unit = "Nos.") => down(name, unit, "avg");

const STANDARD = [
  {
    department: "HR",
    objectives: [
      up("Compliance of Induction orientation", "%"),
      up("Section wise avg. skill score", "%"),
      up("No. of trainings", "Nos."),
      up("Plans vs actual for training", "%"),
      down("No. of Grievances", "Nos."),
      down("No. of safety incidents major/minor", "Nos."),
      up("5S", "%"),
    ],
  },
  {
    department: "PRODUCTION CASTING",
    objectives: [
      up("Sectional Productivity", "Ratio"),
      up("OEE section wise", "%"),
      down("Section wise unreported time", "Nos."),
      snap("Section wise Pending No. of Job cards within range"),
      snap("Section wise Pending No. of Job cards out of range"),
      up("ROP compliance (without considering max qty)", "%"),
      up("ROP compliance (with considering max qty)", "%"),
      up("ROP compliance (Feeling based overall)", "%"),
      up("ERP Compliance", "%"),
      down("Rejection raw casting (%)", "%"),
      down("Rejection raw casting (Nos.)", "Nos."),
      down("Rejection machining (%)", "%"),
      down("Rejection machining (Nos.)", "Nos."),
      down("Rejection Powder coating (%)", "%"),
      down("Rejection Powder coating (Nos.)", "Nos."),
      down("No. of machine/shift not run", "Nos."),
      down("No. of Hours not utilized", "Nos."),
      up("Section wise avg skill score", "Nos.", "avg"),
      up("5S", "%"),
      snap("Number of shortage items Finish casting"),
      snap("Number of shortage items WIP"),
      down("No. of Nonconforming product", "Nos."),
    ],
  },
  {
    department: "PURCHASE",
    objectives: [
      up("Traceability (ingots)", "%"),
      snap("No. of pending test report"),
      snap("No. of pending Annexure report"),
      snap("Item wise pending PO as per ERP"),
      snap("Actual Item wise pending PO"),
      snap("No. of overdue Item wise PO"),
      snap("No. of overdue P.O preparation against indent raised"),
      snap("Item wise pending WO as per ERP"),
      snap("No. of overdue Item wise WO"),
      up("New Vendor Development", "Nos."),
      up("Plan vs actual of supplier rating", "%"),
      down("No. of average delay days arrival of material WO wise", "Days"),
      down("No. of average delay days arrival of material PO wise", "Days"),
      up("Cost saving against market price", "Rs"),
      snap("Section wise Pending No. of Job cards within range"),
      snap("Section wise Pending No. of Job cards out of range"),
      up("5S", "%"),
      snap("Number of Min-Max shortages"),
      down("Transportation Cost", "Rs"),
      down("To reduce number of overdue P.O preparation against indent raised", "Nos."),
    ],
  },
  {
    department: "QC",
    objectives: [
      up("Timely report sharing (CNC)", "%"),
      up("Timely report sharing (VMC)", "%"),
      up("Timely report sharing (SPM)", "%"),
      up("Timely report sharing (RIVET)", "%"),
      up("Timely report sharing (PRESS)", "%"),
      up("Calibration compliance", "%"),
      up("Timely inspection", "%"),
      up("No. of CAPA prepared (for valid complaints)", "Nos."),
      snap("Section wise Pending No. of Job cards within range"),
      snap("Section wise Pending No. of Job cards out of range"),
      up("5S", "%"),
      up("QC Pass (Nos.) as per Aspro", "Nos."),
      down("QC Fail (Nos.) as per Aspro", "Nos."),
    ],
  },
  {
    department: "STORE",
    objectives: [
      snap("Section wise Pending No. of Job cards within range"),
      snap("Section wise Pending No. of Job cards out of range"),
      up("No. of indent raised on time", "Nos."),
      down("Customer Complaint", "Nos."),
      up("ERP Compliance", "%"),
      up("ROP compliance", "%"),
      snap("Number of shortage items"),
      up("5S score (mainly for 1S, 2S and 4S)", "%"),
      snap("Pending order"),
    ],
  },
  {
    department: "ACCOUNT",
    objectives: [
      up("No. of Days Receivable (compliance %)", "%"),
      up("No. of Payables (compliance %)", "%"),
      down("No. of NCs", "Nos."),
      down("Pending Invoice status", "Yes/No"),
      up("5S", "%"),
      up("Sales", "Rs"),
      up("Purchase", "Rs"),
      snap("Outstanding Receivables", "Rs"),
      up("Receipt of payment of parties", "Rs"),
      up("Payment trend", "Rs"),
      down("Carting expense", "Rs"),
      down("Petrol expense", "Rs"),
      down("Miscellaneous expense", "Rs"),
      down("Office expense", "Rs"),
      down("Courier expense", "Rs"),
      down("Labour welfare expense", "Rs"),
      down("Stationery expense", "Rs"),
      down("Salary expense", "Rs"),
      down("GST expense", "Rs"),
      down("Electricity expense", "Rs"),
      down("PF expense", "Rs"),
    ],
  },
  {
    department: "SALES",
    objectives: [
      down("No. of Incidents/typo error", "Nos."),
      down("Average delay days in S.O. punching", "Days"),
      down("Customer Complaint", "Nos."),
      up("Customer Satisfaction Score", "%"),
      up("5S", "%"),
    ],
  },
  {
    department: "PRODUCTION CONNECTORS",
    objectives: [
      up("Sectional Productivity", "Ratio"),
      down("Rejection", "%"),
      up("Preventive maintenance compliance wherever applicable", "%"),
      up("CLIT compliance", "%"),
      snap("Section wise Pending No. of Job cards within range"),
      snap("Section wise Pending No. of Job cards out of range"),
      up("ROP compliance", "%"),
      up("ERP Compliance", "%"),
      up("Section wise avg skill score", "%"),
      up("5S", "%"),
    ],
  },
  {
    department: "ENGINEERING DEVISION",
    objectives: [
      up("No. of Drawing Prepared", "Nos."),
      up("No. of Drawing Given", "Nos."),
      up("Top Management Signature Compliance in Drawing Sheet", "%"),
    ],
  },
  {
    department: "SCM",
    objectives: [
      up("Sales", "Rs"),
      up("Re-order point Compliance", "%"),
      up("ERP Stock Reliability", "%"),
      down("Average Delay days in S.O. Punching", "Days"),
      down("Dispatch Lead time from customer order date to dispatch", "Days"),
      up("On Time Delivery Against Customer Demand Date", "%"),
      down("Dispatch Lead time from customer demand date", "Days"),
      up("On Time Delivery Against Manufacturing Promise Date", "%"),
      down("Manufacturing Lead time against Manufacturing Promise Date", "Days"),
      up("Labour Productivity Ratio", "Ratio"),
      down("No. of customer complaints", "Nos."),
      up("Inventory Turnover ratio", "Ratio"),
      up("Customer Satisfaction Score", "%"),
      up("Electricity performance ratio", "Ratio"),
      up("5S", "%"),
    ],
  },
];

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

const standardDepartments = () => STANDARD.map((d) => d.department);

// The standard objectives of a department (matched on its name, any case), or [].
const standardObjectives = (departmentName) => {
  const hit = STANDARD.find((d) => norm(d.department) === norm(departmentName));
  return hit ? hit.objectives.map((o) => ({ ...o, rollup: o.rollup || defaultRollup(o.unit) })) : [];
};

// What "Load standard" would make, given the departments and objectives (names
// by department, any case) that already exist for the year.
//   departments: [{ _id, departmentName }]  existing: [{ department: id, objective }]
const planStandard = (departments, existing, { onlyDepartment = null } = {}) => {
  const byName = new Map(departments.map((d) => [norm(d.departmentName), d]));
  const have = new Set(existing.map((o) => `${String(o.department?._id || o.department)}|${norm(o.objective)}`));
  const plan = { departments: [], objectives: [] };
  for (const d of STANDARD) {
    const found = byName.get(norm(d.department));
    if (onlyDepartment && (!found || String(found._id) !== String(onlyDepartment))) continue;
    if (!found) plan.departments.push(d.department);
    for (const o of standardObjectives(d.department)) {
      if (found && have.has(`${String(found._id)}|${norm(o.objective)}`)) continue;
      plan.objectives.push({ department: d.department, departmentId: found ? String(found._id) : null, ...o });
    }
  }
  return plan;
};

module.exports = { MOU_RULES, mouProblem, STANDARD, UNITS, DIRECTIONS, ROLLUPS, defaultRollup, standardDepartments, standardObjectives, planStandard, norm };
