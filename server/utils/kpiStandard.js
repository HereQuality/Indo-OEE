"use strict";
/**
 * utils/kpiStandard.js
 * ─────────────────────
 * The KPI rules shared by every objective (website and app read the same):
 *
 *   unit       what the monthly figure is: "%", "Nos.", "Ratio", "Rs", "Days", "Yes/No"
 *   direction  "up" = higher is better · "down" = lower is better
 *   rollup     how the year adds up: "sum" of the months or their "avg"
 *              (left out = the unit's default, see defaultRollup)
 *
 * Departments and objectives are not hard-coded: users add them on the KPI page.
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

// A unit: one of UNITS, or a custom one the user typed on the Add Objectives
// form ("Kg", "Hours", "Ltr") — up to 20 characters. A custom unit's figures are
// 0 or more with no other rule, and its year adds up as a sum by default.
// "rs" / "NOS." etc. map to the standard unit. Returns the unit, or null if bad.
const CUSTOM_UNIT_MAX = 20;
const cleanUnit = (u) => {
  if (typeof u !== "string") return null;
  const t = u.trim().replace(/\s+/g, " ");
  if (!t || t.length > CUSTOM_UNIT_MAX) return null;
  const std = UNITS.find((x) => x.toLowerCase() === t.toLowerCase() || x.replace(/\.$/, "").toLowerCase() === t.toLowerCase());
  if (std) return std;
  return /^[\p{L}\p{N} %./()₹$&+-]+$/u.test(t) ? t : null;
};
const isUnit = (u) => cleanUnit(u) === u;

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");

module.exports = { MOU_RULES, mouProblem, UNITS, CUSTOM_UNIT_MAX, cleanUnit, isUnit, DIRECTIONS, ROLLUPS, defaultRollup, norm };
