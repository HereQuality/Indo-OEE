// Shared bits of the KPI, Graph and Company Level Objective pages.

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// The units a figure can be in (server/utils/kpiStandard.js UNITS). An entries
// objective (OK Qty from the data entries) uses Qty / %; a typed one any of them.
export const UOMS = ["Qty", "%", "Nos.", "Ratio", "Rs", "Days", "Yes/No"];
export const ENTRY_UOMS = ["Qty", "%"];
export const SOURCES = [
  { value: "manual", label: "Typed each month", hint: "You type the month's figure on the sheet — a %, a count, a ratio, ₹, days or Yes/No." },
  { value: "entries", label: "Data entries (OK Qty)", hint: "The month's OK Qty is summed from the processes you tick — nobody types it." },
];
export const DIRECTIONS = [
  { value: "up", label: "Higher is better", short: "↑ higher" },
  { value: "down", label: "Lower is better", short: "↓ lower" },
];
export const ROLLUPS = [
  { value: "sum", label: "Add up the months" },
  { value: "avg", label: "Average of the months" },
];

// A % / ratio / day-count / yes-no averages over the year; a count or an amount adds up.
export const defaultRollup = (unit) => (["%", "Ratio", "Days", "Yes/No"].includes(unit) ? "avg" : "sum");

export const thisYear = () => new Date().getFullYear();
export const thisMonth = () => new Date().getMonth() + 1;

// The years a picker offers: three back, one ahead, plus any the data has.
export const yearOptions = (extra = []) => {
  const y = thisYear();
  return [...new Set([...extra, y + 1, y, y - 1, y - 2, y - 3])].filter(Number.isFinite).sort((a, b) => b - a);
};

// The years a form's Year box offers: ten back, five ahead, plus the record's
// own year if it's outside that (so an old objective still shows its year).
export const yearRange = (extra = []) => {
  const y = thisYear();
  const all = [...extra.filter(Number.isFinite)];
  for (let i = y + 5; i >= y - 10; i--) all.push(i);
  return [...new Set(all)].sort((a, b) => b - a);
};

const qtyFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

export const fmtQty = (n) => (Number.isFinite(Number(n)) && n !== null && n !== "" ? qtyFmt.format(Number(n)) : "—");
export const fmtPct = (n) => (Number.isFinite(Number(n)) && n !== null ? `${Number(n).toFixed(1)}%` : "—");

// A figure in its unit: "85%", "₹ 60,000", "1.25", "Yes", "12" (Nos. / Days / Qty).
export const fmtValue = (n, unit) => {
  if (n === null || n === undefined || n === "" || !Number.isFinite(Number(n))) return "—";
  const v = Number(n);
  if (unit === "%") return fmtPct(v);
  if (unit === "Rs") return `₹ ${qtyFmt.format(v)}`;
  if (unit === "Ratio") return v.toFixed(2);
  if (unit === "Yes/No") return v >= 1 ? "Yes" : "No";
  return qtyFmt.format(v);
};

// "1,200 Qty" / "85%" / "—" for a { value, uom }.
export const measureText = (m) => {
  if (!m || m.value === null || m.value === undefined || m.value === "") return "—";
  return fmtValue(m.value, m.uom);
};

// The objective's unit: a typed one has `unit`, an entries one is in Qty (or Quality %).
/** Short label shown beside every figure of a column: the unit the objective was given. */
export const unitLabel = (unit) => (unit === "Rs" ? "₹" : unit || "");

export const unitOf = (o) => (o?.source === "manual" ? o.unit || "Nos." : o?.okQtyUom === "%" ? "%" : "Qty");

// "Target ≥ 95%" / "Target ≤ 2" / "No target" — the objective's target, the right way round.
export const targetText = (o) => {
  if (!o?.target || o.target.value === null || o.target.value === undefined || o.target.value === "") return "No target";
  const sign = o.source === "manual" && o.direction === "down" ? "≤" : "≥";
  return `Target ${sign} ${measureText(o.target)}${o.targetPeriod === "Yearly" ? " / year" : ""}`;
};

// What the OK Qty column of a month shows: the count, or as "%" the month's
// Quality % — OK ÷ (OK + Rejected) from the entries.
export const okQtyText = (monthRow, okQtyUom) => (okQtyUom === "%" ? fmtPct(monthRow.qualityPct) : fmtQty(monthRow.okQty));

// "1,200 OK · 30 rejected" for a tooltip.
export const okRejectedText = (monthRow) => `${fmtQty(monthRow.okQty)} OK · ${fmtQty(monthRow.rejectedQty || 0)} rejected`;

// A palette for one line per objective on the Graph page.
export const LINE_COLORS = ["#2563eb", "#16a34a", "#dc2626", "#d97706", "#7c3aed", "#0891b2", "#be185d", "#4d7c0f", "#b45309", "#1d4ed8"];

export const blankMeasure = () => ({ value: "", uom: "Qty" });
