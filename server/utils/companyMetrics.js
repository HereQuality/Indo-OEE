"use strict";
/**
 * utils/companyMetrics.js
 * ─────────────────────────
 * The Company Level Objective sheet: the company's own sheet "Company Level
 * Objective" (one figure per month), laid out on the page like the KPI sheet —
 * a row per figure, a column per month, the Year last.
 *
 * FIGURES are the sheet's 12 columns in its order. Eight are typed (METRICS,
 * stored per month in models/CompanyMonthly.js); four are worked out from them
 * (`derived`), never stored:
 *   Total Inventory          RM + FG + WIP
 *   Inventory Turnover       Sales × 12 ÷ Total Inventory
 *   Labour Productivity      Sales ÷ Salary
 *   Electricity Performance  Sales ÷ Electricity Bill
 *
 *   name  the figure's short name (errors, the KPI sheet's Auto note)
 *   label the sheet's column heading
 *   unit  "₹" money (stored in rupees; the page types and shows it in Lakhs) ·
 *         "%" · "ratio" · "count"
 *   agg   how the Year column adds up: "sum" (money flows, complaints) or
 *         "avg" (stock values, %, ratios — over the months that have a figure)
 *   dp    decimals the sheet shows
 *   mou   the sheet's MOU. The row's pencil can change it to one from the KPI
 *         sheet's list or a typed one (models/CompanyFigureUnit.js): the label
 *         and the boxes' typing rule follow it; the figures stay as typed.
 *
 * LEGACY_KEYS were typed on the earlier board (Target Sales, Order Booking, a
 * typed Inventory Turnover). They stay in the database untouched; the page no
 * longer shows them (2026-12-17, the user's choice "exactly the sheet's 12").
 */
const FIGURES = [
  { key: "rmValue", name: "RM", label: "RM Rs. (Lakhs)", unit: "₹", agg: "avg", dp: 0, mou: "Rs. (Lakhs)" },
  { key: "fgValue", name: "FG", label: "FG Rs. (Lakhs)", unit: "₹", agg: "avg", dp: 0, mou: "Rs. (Lakhs)" },
  { key: "wipValue", name: "WIP (semi finished)", label: "WIP (semi finished) Rs. (Lakhs)", unit: "₹", agg: "avg", dp: 0, mou: "Rs. (Lakhs)" },
  { key: "totalInventory", name: "Total Inventory", label: "Total Inventory Rs. (Lakhs)", unit: "₹", agg: "avg", dp: 0, mou: "Rs. (Lakhs)", derived: true },
  { key: "sales", name: "Total Sales", label: "Total Sales Rs. (Lakhs)", unit: "₹", agg: "sum", dp: 2, mou: "Rs. (Lakhs)" },
  { key: "inventoryTurnover", name: "Inventory Turnover", label: "Inventory Turnover (Ratio)", unit: "ratio", agg: "avg", dp: 1, mou: "Ratio", derived: true },
  { key: "salary", name: "Total Salary", label: "Total Salary Rs. (Lakhs)", unit: "₹", agg: "sum", dp: 1, mou: "Rs. (Lakhs)" },
  { key: "labourProductivity", name: "Labour Productivity", label: "Labour Productivity (Total Salary) Ratio", unit: "ratio", agg: "avg", dp: 2, mou: "Ratio", derived: true },
  { key: "electricityBill", name: "Electricity Bill", label: "Electricity Bill Rs. (Lakhs)", unit: "₹", agg: "sum", dp: 1, mou: "Rs. (Lakhs)" },
  { key: "electricityPerformance", name: "Electricity Performance", label: "Electricity Performance Ratio", unit: "ratio", agg: "avg", dp: 1, mou: "Ratio", derived: true },
  { key: "onTimeDelivery", name: "On Time Delivery", label: "On Time Delivery (%)", unit: "%", agg: "avg", dp: 1, mou: "%" },
  { key: "customerComplaints", name: "Customer Complaints", label: "Customer Complaints (Nos.)", unit: "count", agg: "sum", dp: 0, mou: "Nos." },
];

// The typed figures.
const METRICS = FIGURES.filter((f) => !f.derived);
const METRIC_KEYS = METRICS.map((m) => m.key);
const FIGURE_BY_KEY = new Map(FIGURES.map((f) => [f.key, f]));
const METRIC_BY_KEY = FIGURE_BY_KEY;

const LEGACY_KEYS = ["targetSales", "orderBooking", "inventoryTurnover"];
// Every key a month's document can hold.
const STORED_KEYS = [...new Set([...METRIC_KEYS, ...LEGACY_KEYS])];

// 1 Lakh = ₹1,00,000. Money is stored in rupees.
const LAKH = 100000;

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// Sum or average of the non-null figures; null when there are none.
const aggregate = (agg, values) => {
  const have = values.filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  if (!have.length) return null;
  const sum = have.reduce((a, b) => a + b, 0);
  return agg === "avg" ? sum / have.length : sum;
};

// Sales ÷ Salary for a month; null unless both are there and salary > 0.
const labourProductivity = (sales, salary) =>
  sales !== null && sales !== undefined && salary > 0 ? sales / salary : null;

/**
 * The worked-out figures of one month from its typed values (rupees):
 * { totalInventory, inventoryTurnover, labourProductivity, electricityPerformance }.
 * Total Inventory adds the stock values that are there (a blank counts as 0,
 * like the sheet's sum); each ratio needs Sales and a divisor above 0.
 */
const derivedFor = (values = {}) => {
  const rm = num(values.rmValue), fg = num(values.fgValue), wip = num(values.wipValue);
  const sales = num(values.sales), salary = num(values.salary), electricity = num(values.electricityBill);
  const totalInventory = rm === null && fg === null && wip === null ? null : (rm ?? 0) + (fg ?? 0) + (wip ?? 0);
  return {
    totalInventory,
    inventoryTurnover: sales !== null && totalInventory > 0 ? (sales * 12) / totalInventory : null,
    labourProductivity: labourProductivity(sales, salary ?? 0),
    electricityPerformance: sales !== null && electricity > 0 ? sales / electricity : null,
  };
};

// A month's figure for any key: typed, worked out, or (legacy) as stored.
const figureOf = (key, values = {}) => {
  const f = FIGURE_BY_KEY.get(key);
  if (f?.derived) return derivedFor(values)[key];
  return num(values[key]);
};

/**
 * The year's figures from its CompanyMonthly docs (and the previous year's):
 *   { rmValue: { months: [12 × number|null], year, prevYear, monthsWithData }, … }
 * Every FIGURES key, plus Target Sales and Order Booking as stored (the app
 * before 1.0.13 still reads them).
 */
const summarizeMetrics = (docs, year) => {
  const row = (y, m) => docs.find((d) => d.year === y && d.month === m)?.values || {};
  const out = {};
  const sheet = [...FIGURES, { key: "targetSales", agg: "sum" }, { key: "orderBooking", agg: "sum" }];
  for (const f of sheet) {
    const months = Array.from({ length: 12 }, (_, i) => figureOf(f.key, row(year, i + 1)));
    const prevMonths = Array.from({ length: 12 }, (_, i) => figureOf(f.key, row(year - 1, i + 1)));
    out[f.key] = {
      months,
      year: aggregate(f.agg, months),
      prevYear: aggregate(f.agg, prevMonths),
      monthsWithData: months.filter((v) => v !== null).length,
    };
  }
  return out;
};

// Every figure's MOU: { key: unit } — the changed ones (CompanyFigureUnit docs
// [{ key, unit }]) over the sheet's own.
const figureUnits = (changed = []) => {
  const out = Object.fromEntries(FIGURES.map((f) => [f.key, f.mou]));
  for (const c of changed || []) if (FIGURE_BY_KEY.has(c?.key) && c.unit) out[c.key] = c.unit;
  return out;
};

// A stored figure as typed on the page: money in Lakhs, the rest as is.
const typedOf = (f, stored) => (stored === null || stored === undefined ? null : f.unit === "₹" ? Number((stored / LAKH).toFixed(6)) : stored);

// The April–March year a month belongs to, by its first year: Apr 2022 – Mar 2023 → 2022.
const financialYearOf = (year, month) => (month >= 4 ? year : year - 1);
// The sheet's Yearly tab heading for it: 2022 → "Avg 22-23".
const yy = (y) => String(((y % 100) + 100) % 100).padStart(2, "0");
const financialYearLabel = (fy) => `Avg ${yy(fy)}-${yy(fy + 1)}`;

// The sheet's Yearly tab starts at Avg 22-23 — the table always has that row on.
const YEARLY_FROM = 2022;

/**
 * The sheet's Yearly tab: a row per April–March year, oldest first —
 * [{ fy, label: "Avg 22-23", months, values: { key: stored|null } }].
 * Every figure is the average of that year's months that have it (money in
 * rupees); the worked-out four are worked out month by month, then averaged —
 * the tab's AVERAGE of each monthly column, minus its #DIV/0! for months not
 * there yet. `months` counts the months with a typed figure.
 * With { from, to } every year in between gets a row too (months 0, figures
 * null), so the table is there before anything is saved; years with figures
 * outside that span still show.
 */
const yearlyAverages = (docs = [], { from, to } = {}) => {
  const byYear = new Map();
  for (const d of docs || []) {
    const values = d?.values || {};
    if (!METRIC_KEYS.some((k) => num(values[k]) !== null)) continue;
    const fy = financialYearOf(d.year, d.month);
    if (!byYear.has(fy)) byYear.set(fy, []);
    byYear.get(fy).push(values);
  }
  if (Number.isInteger(from) && Number.isInteger(to)) {
    for (let fy = from; fy <= to; fy += 1) if (!byYear.has(fy)) byYear.set(fy, []);
  }
  return [...byYear.keys()].sort((a, b) => a - b).map((fy) => {
    const months = byYear.get(fy);
    return {
      fy,
      label: financialYearLabel(fy),
      months: months.length,
      values: Object.fromEntries(FIGURES.map((f) => [f.key, aggregate("avg", months.map((v) => figureOf(f.key, v)))])),
    };
  });
};

// Which months of the year have at least one typed figure.
const monthsWithFigures = (docs, year) =>
  Array.from({ length: 12 }, (_, i) => {
    const values = docs.find((d) => d.year === year && d.month === i + 1)?.values || {};
    return METRIC_KEYS.some((k) => values[k] !== null && values[k] !== undefined);
  });

module.exports = {
  FIGURES,
  FIGURE_BY_KEY,
  METRICS,
  METRIC_KEYS,
  METRIC_BY_KEY,
  LEGACY_KEYS,
  STORED_KEYS,
  LAKH,
  aggregate,
  labourProductivity,
  derivedFor,
  figureOf,
  summarizeMetrics,
  monthsWithFigures,
  financialYearOf,
  financialYearLabel,
  yearlyAverages,
  YEARLY_FROM,
  figureUnits,
  typedOf,
};
