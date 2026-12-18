import { fmtValue, mouProblem, typedOk } from "./kpi";

// The Company Level Objective sheet's 12 figures — mirrors
// server/utils/companyMetrics.js (keys, labels, units, how the Year adds up,
// the worked-out four). Money is stored in rupees and typed / shown in Lakhs,
// like the company's own sheet. `mou` is the sheet's MOU; a row's pencil can
// change it to one from the KPI list or a typed one (summary.figureUnits) — the
// label and the boxes' typing rule follow it, the figures stay as typed.
export const FIGURES = [
  { key: "rmValue", name: "RM", label: "RM Rs. (Lakhs)", unit: "₹", agg: "avg", dp: 0, mou: "Rs. (Lakhs)" },
  { key: "fgValue", name: "FG", label: "FG Rs. (Lakhs)", unit: "₹", agg: "avg", dp: 0, mou: "Rs. (Lakhs)" },
  { key: "wipValue", name: "WIP (semi finished)", label: "WIP (semi finished) Rs. (Lakhs)", unit: "₹", agg: "avg", dp: 0, mou: "Rs. (Lakhs)" },
  { key: "totalInventory", name: "Total Inventory", label: "Total Inventory Rs. (Lakhs)", unit: "₹", agg: "avg", dp: 0, mou: "Rs. (Lakhs)", derived: true, how: "RM + FG + WIP" },
  { key: "sales", name: "Total Sales", label: "Total Sales Rs. (Lakhs)", unit: "₹", agg: "sum", dp: 2, minDp: 0, mou: "Rs. (Lakhs)" },
  { key: "inventoryTurnover", name: "Inventory Turnover", label: "Inventory Turnover (Ratio)", unit: "ratio", agg: "avg", dp: 1, mou: "Ratio", derived: true, how: "Total Sales × 12 ÷ Total Inventory" },
  { key: "salary", name: "Total Salary", label: "Total Salary Rs. (Lakhs)", unit: "₹", agg: "sum", dp: 1, mou: "Rs. (Lakhs)" },
  { key: "labourProductivity", name: "Labour Productivity", label: "Labour Productivity (Total Salary) Ratio", unit: "ratio", agg: "avg", dp: 2, mou: "Ratio", derived: true, how: "Total Sales ÷ Total Salary" },
  { key: "electricityBill", name: "Electricity Bill", label: "Electricity Bill Rs. (Lakhs)", unit: "₹", agg: "sum", dp: 1, mou: "Rs. (Lakhs)" },
  { key: "electricityPerformance", name: "Electricity Performance", label: "Electricity Performance Ratio", unit: "ratio", agg: "avg", dp: 1, mou: "Ratio", derived: true, how: "Total Sales ÷ Electricity Bill" },
  { key: "onTimeDelivery", name: "On Time Delivery", label: "On Time Delivery (%)", unit: "%", agg: "avg", dp: 1, mou: "%" },
  { key: "customerComplaints", name: "Customer Complaints", label: "Customer Complaints (Nos.)", unit: "count", agg: "sum", dp: 0, mou: "Nos." },
];
// The typed eight.
export const METRICS = FIGURES.filter((f) => !f.derived);
export const figureByKey = (key) => FIGURES.find((f) => f.key === key);

// 1 Lakh = ₹1,00,000.
export const LAKH = 100000;

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const round = (v, dp) => Math.round(v * 10 ** dp) / 10 ** dp;

// Sum or average of the figures that are there; null when none are.
export const aggregate = (agg, values) => {
  const have = values.filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  if (!have.length) return null;
  const sum = have.reduce((a, b) => a + b, 0);
  return agg === "avg" ? sum / have.length : sum;
};

// The worked-out four of a month, from its typed values (rupees): a blank stock
// value counts as 0 in the total; each ratio needs Sales and a divisor above 0.
export const derivedFor = (values = {}) => {
  const rm = num(values.rmValue), fg = num(values.fgValue), wip = num(values.wipValue);
  const sales = num(values.sales), salary = num(values.salary), electricity = num(values.electricityBill);
  const totalInventory = rm === null && fg === null && wip === null ? null : (rm ?? 0) + (fg ?? 0) + (wip ?? 0);
  return {
    totalInventory,
    inventoryTurnover: sales !== null && totalInventory > 0 ? (sales * 12) / totalInventory : null,
    labourProductivity: sales !== null && salary > 0 ? sales / salary : null,
    electricityPerformance: sales !== null && electricity > 0 ? sales / electricity : null,
  };
};

// A month's figure (stored units: rupees for money).
export const figureOf = (f, values = {}) => (f.derived ? derivedFor(values)[f.key] : num(values[f.key]));

// Stored → shown: money in Lakhs, the rest as is.
export const shownOf = (f, v) => (v === null || v === undefined ? null : f.unit === "₹" ? v / LAKH : v);

// A figure's MOU now (the pencil's, else the sheet's) and its row heading: the
// sheet's own heading while the MOU is the sheet's, else "<name> (<MOU>)".
export const unitOfFigure = (f, units) => units?.[f.key] || f.mou;
export const labelOf = (f, unit = f.mou) => (unit === f.mou ? f.label : `${f.name} (${unit})`);

// A figure as the sheet shows it: "221.93", "18.8", "90.0%", "5.9", "1,250" in
// the sheet's MOU; the KPI sheet's way in another ("₹ 1,250", "Yes").
export const fmtFigure = (f, shown, unit = f.mou) => {
  if (shown === null || shown === undefined || !Number.isFinite(Number(shown))) return "—";
  if (unit !== f.mou) return fmtValue(shown, unit);
  const text = Number(shown).toLocaleString("en-IN", { minimumFractionDigits: f.minDp ?? f.dp, maximumFractionDigits: f.dp });
  return f.unit === "%" ? `${text}%` : text;
};

// The text a typed cell's box starts with: the stored figure in shown units,
// plain (no grouping) and exact to the rupee.
export const cellTextOf = (f, stored) => {
  if (stored === null || stored === undefined || !Number.isFinite(Number(stored))) return "";
  return String(f.unit === "₹" ? round(Number(stored) / LAKH, 5) : round(Number(stored), 4));
};

// A keystroke the box takes, by the MOU's rule (the KPI sheet's): digits, a
// point if it takes decimals, never over its top (a % over 100).
export const typedFigureOk = (text, unit = "") => typedOk(text, unit);

const YES_NO = ["1", "0", "yes", "no", "y", "n"];
// What's wrong with a typed cell in its MOU, or "" (blank is fine — it clears the figure).
export const figureProblem = (f, text, unit = f.mou) => {
  const t = String(text ?? "").trim();
  if (t === "") return "";
  if (unit === "Yes/No") return YES_NO.includes(t.toLowerCase()) ? "" : "Pick Yes or No";
  if (!/^\d*\.?\d*$/.test(t) || !Number.isFinite(Number(t))) return "Type a number";
  return mouProblem(Number(t), unit) || "";
};

// A typed cell → the stored value (rupees for money; Yes → 1), or null for blank.
export const storedOf = (f, text, unit = f.mou) => {
  const t = String(text ?? "").trim();
  if (t === "") return null;
  const n = unit === "Yes/No" ? (["1", "yes", "y"].includes(t.toLowerCase()) ? 1 : 0) : Number(t);
  return f.unit === "₹" ? Math.round(n * LAKH * 100) / 100 : n;
};

export const figureCellKey = (key, month) => `${key}:${month}`;

/**
 * The sheet's grid for a year from the stored months (`monthly`: [{ month,
 * values }]) and the cells typed but not saved (`edits`: { "<key>:<month>":
 * text }): { rows: [{ figure, unit, months: [12 × shown|null], year: shown|null }],
 * dirty: [{ key, month, text }], bad }. `units`: each figure's MOU (summary.figureUnits).
 * A typed cell with a problem keeps the stored figure in the worked-out rows.
 */
export const companyGrid = (monthly = [], edits = {}, units = {}) => {
  const stored = Array.from({ length: 12 }, (_, i) => ({ ...(monthly.find((r) => r.month === i + 1)?.values || {}) }));
  const merged = stored.map((v) => ({ ...v }));
  const dirty = [];
  let bad = 0;
  for (const [k, text] of Object.entries(edits)) {
    const [key, m] = k.split(":");
    const f = figureByKey(key);
    const month = Number(m);
    if (!f || f.derived || !(month >= 1 && month <= 12)) continue;
    if (String(text).trim() === cellTextOf(f, stored[month - 1][key])) continue;
    const unit = unitOfFigure(f, units);
    dirty.push({ key, month, text: String(text).trim() });
    if (figureProblem(f, text, unit)) { bad += 1; continue; }
    merged[month - 1][key] = storedOf(f, text, unit);
  }
  const rows = FIGURES.map((f) => {
    const months = merged.map((values) => figureOf(f, values));
    return { figure: f, unit: unitOfFigure(f, units), months: months.map((v) => shownOf(f, v)), year: shownOf(f, aggregate(f.agg, months)) };
  });
  return { rows, dirty, bad };
};

// A row's figure over months from..to (1–12): a total or an average, its own way.
export const rangeFigure = (row, from = 1, to = 12) => aggregate(row.figure.agg, row.months.slice(from - 1, to));

// The dirty cells as the server's Save wants them: [{ month, values: { key: stored|null } }].
export const saveBody = (dirty, units = {}) => {
  const byMonth = new Map();
  for (const c of dirty) {
    const f = figureByKey(c.key);
    byMonth.set(c.month, { ...(byMonth.get(c.month) || {}), [c.key]: storedOf(f, c.text, unitOfFigure(f, units)) });
  }
  return [...byMonth.entries()].sort((a, b) => a[0] - b[0]).map(([month, values]) => ({ month, values }));
};

/**
 * The Yearly table — the sheet's Yearly tab — from summary.yearly ([{ fy,
 * label: "Avg 22-23", months, values: { key: stored } }]): a row per April–March
 * year, oldest first, each figure the average of that year's months (shown
 * units: money in Lakhs) — { fy, label, months, span: "Apr 2022 – Mar 2023",
 * cells: { key: shown|null } }.
 */
export const yearlyRows = (yearly = []) =>
  (Array.isArray(yearly) ? yearly : [])
    .filter((y) => Number.isInteger(Number(y?.fy)))
    .map((y) => {
      const fy = Number(y.fy);
      return {
        fy,
        label: y.label || `Avg ${String(fy % 100).padStart(2, "0")}-${String((fy + 1) % 100).padStart(2, "0")}`,
        months: Number(y.months) || 0,
        span: `Apr ${fy} – Mar ${fy + 1}`,
        cells: Object.fromEntries(FIGURES.map((f) => [f.key, shownOf(f, num(y.values?.[f.key]))])),
      };
    });

// A Yearly figure: money in Lakhs to 2 decimals (the tab shows 255.75), the rest
// as the sheet shows them; in a changed MOU, the KPI sheet's way.
export const fmtYearly = (f, shown, unit = f.mou) => {
  if (unit !== f.mou || f.unit !== "₹" || shown === null || shown === undefined || !Number.isFinite(Number(shown))) return fmtFigure(f, shown, unit);
  return Number(shown).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
};
