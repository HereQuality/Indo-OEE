// The KPI page's Dashboard and Sheet views — pure helpers over the objectives
// the server sends (each with its 12 `months`), so they can be tested alone.
import { MONTHS, figureOf, fmtValue, kpiSub, kpiTitle, measureText, mouProblem, unitOf } from "./kpi";

// The last month that has a figure: { month, value, status, pctOfTarget } or null.
export const latestMonth = (o) => {
  const rows = o?.months || [];
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].value !== null && rows[i].value !== undefined) return rows[i];
  return null;
};

// "Oct · 85%" for the dashboard's Latest column.
export const latestText = (o) => {
  const m = latestMonth(o);
  return m ? `${MONTHS[m.month - 1]} · ${fmtValue(m.value, unitOf(o))}` : "—";
};

// The year's figure in the objective's unit (a typed objective's sum / average, an entries one's OK Qty).
// How the Year figure is counted, in plain words (the objective's "Year is" choice;
// an entries objective adds up the OK Qty of its processes).
export const yearHow = (o) => (o?.source !== "manual" ? "Total from the entries" : o?.rollup === "avg" ? "Average of filled months" : "Total of filled months");

// The optional rows under the 12 months: one only when some objective of the
// sheet has that field filled (Target is: only when one is Yearly).
const filledText = (v) => (v === null || v === undefined || String(v).trim() === "" ? "" : String(v).trim());
export const SHEET_EXTRA_ROWS = [
  { key: "period", label: "Target is", shows: (o) => o?.targetPeriod === "Yearly", text: (o) => (o?.targetPeriod === "Yearly" ? "For the whole year" : "For each month") },
  { key: "baseline", label: "Baseline", shows: (o) => filledText(o?.baseline?.value) !== "", text: (o) => (filledText(o?.baseline?.value) === "" ? "" : measureText({ value: o.baseline.value, uom: o.source === "manual" ? unitOf(o) : o.baseline.uom })) },
  { key: "owner", label: "Owner", shows: (o) => filledText(o?.owner) !== "", text: (o) => filledText(o?.owner) },
  { key: "remarks", label: "Remarks", shows: (o) => filledText(o?.remarks) !== "", text: (o) => filledText(o?.remarks) },
];
export const sheetExtraRows = (objectives = []) => SHEET_EXTRA_ROWS.filter((r) => objectives.some(r.shows));

// ── A range of months (the Date filter's Range: "Apr – Sep 2026") ──
// "Apr – Sep" / "Apr" for months from..to of one year.
export const rangeLabel = (from, to) => (from === to ? MONTHS[from - 1] : `${MONTHS[from - 1]} – ${MONTHS[to - 1]}`);

const sumOf = (list) => list.reduce((a, b) => a + b, 0);
const avgOf = (list) => (list.length ? sumOf(list) / list.length : null);
const statusFor = (pct) => (pct === null || pct === undefined ? null : pct >= 100 ? "On track" : pct >= 80 ? "Near" : "Behind");
const targetValue = (o) => (o?.target?.value === null || o?.target?.value === undefined || o?.target?.value === "" ? null : Number(o.target.value));

// The objective's figure and achievement over months from..to only — worked
// out the way the server works out the year (server utils/kpiMonths.js):
// a typed objective sums / averages its filled months (its rollup), an entries
// one adds its OK Qty; a Monthly target averages the months' achievement, a
// Yearly one compares the range's figure with the target.
export const rangeSummary = (o, from, to) => {
  const rows = (o?.months || []).filter((m) => m.month >= from && m.month <= to);
  const filled = rows.filter((m) => m.value !== null && m.value !== undefined);
  const yearly = o?.targetPeriod === "Yearly";
  const t = targetValue(o);
  let value = null;
  let pct = null;
  if (o?.source === "manual") {
    const vals = filled.map((m) => Number(m.value));
    value = vals.length ? (o.rollup === "avg" ? avgOf(vals) : sumOf(vals)) : null;
    if (yearly) {
      if (value !== null && t !== null && Number.isFinite(t)) pct = o.direction === "down" ? (value <= t ? 100 : t > 0 ? (t / value) * 100 : 0) : t > 0 ? (value / t) * 100 : null;
    } else pct = avgOf(rows.map((m) => m.pctOfTarget).filter((p) => p !== null && p !== undefined));
  } else {
    const ok = sumOf(filled.map((m) => Number(m.okQty) || 0));
    const rejected = sumOf(filled.map((m) => Number(m.rejectedQty) || 0));
    value = filled.length ? ok : null;
    if (yearly) {
      if (o?.target?.uom === "%") pct = t > 0 && ok + rejected > 0 ? ((ok / (ok + rejected)) * 100 / t) * 100 : null;
      else pct = o?.target?.uom === "Qty" && t > 0 && filled.length ? (ok / t) * 100 : null;
    } else pct = avgOf(rows.map((m) => m.pctOfTarget).filter((p) => p !== null && p !== undefined));
  }
  return { value, pct, status: statusFor(pct), filled: filled.length };
};
export const rangeText = (o, from, to) => {
  const { value } = rangeSummary(o, from, to);
  return value === null ? "—" : fmtValue(value, unitOf(o));
};

// The KPI graphs page's one Year button: every objective's year figure as the
// Total or the Average of its filled months (the months' figures as shown).
// from / to narrow it to those months (the sheet's Average row under a range).
export const YEAR_BY = [{ value: "total", label: "Total" }, { value: "avg", label: "Avg" }];
export const yearBy = (o, how = "total", from = 1, to = 12) => {
  const vals = (o?.months || []).filter((m) => !m.month || (m.month >= from && m.month <= to)).map((m) => figureOf(o, m)).filter((v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))).map(Number);
  if (!vals.length) return null;
  const total = vals.reduce((a, b) => a + b, 0);
  return how === "avg" ? total / vals.length : total;
};
// Its text: Yes/No reads as a count of Yes (Total) or the share of Yes (Avg).
export const yearByText = (o, how = "total", from = 1, to = 12) => {
  const v = yearBy(o, how, from, to);
  if (v === null) return "—";
  if (unitOf(o) === "Yes/No") return how === "avg" ? `${fmtValue(v * 100, "%")} Yes` : `${v} Yes`;
  return fmtValue(v, unitOf(o));
};

export const yearText = (o) => (o?.yearValue === null || o?.yearValue === undefined ? "—" : fmtValue(o.yearValue, unitOf(o)));

// Objectives grouped under their department, in the departments' order; a
// department with none still gets a line (so it can be filled). Each group
// carries the department's summary line when the server sent one.
export const groupByDepartment = (objectives, departments, byDepartment = []) => {
  const summary = new Map(byDepartment.map((d) => [String(d._id), d]));
  return departments.map((d) => ({
    department: d,
    summary: summary.get(String(d._id)) || null,
    objectives: objectives.filter((o) => String(o.department?._id || o.department) === String(d._id)),
  }));
};

export const STATUS_FILTERS = ["All", "On track", "Near", "Behind", "No data"];

// The dashboard's status chips and search box.
export const filterObjectives = (objectives, { status = "All", q = "" } = {}) => {
  const needle = q.trim().toLowerCase();
  return objectives.filter((o) => {
    if (status === "No data" && o.monthsWithData) return false;
    if (["On track", "Near", "Behind"].includes(status) && o.yearStatus !== status) return false;
    if (needle && !`${o.kpi || ""} ${o.objective} ${o.owner || ""} ${o.department?.departmentName || ""}`.toLowerCase().includes(needle)) return false;
    return true;
  });
};

// Counts for the chips: { All, "On track", Near, Behind, "No data" }.
export const statusCounts = (objectives) => ({
  All: objectives.length,
  "On track": objectives.filter((o) => o.yearStatus === "On track").length,
  Near: objectives.filter((o) => o.yearStatus === "Near").length,
  Behind: objectives.filter((o) => o.yearStatus === "Behind").length,
  "No data": objectives.filter((o) => !o.monthsWithData).length,
});

// The sheet grid's pending edits: { "<id>:<month>": "12" }. A cell is dirty when
// its text differs from what the server has (blank vs blank is not a change).
export const cellKey = (id, month) => `${id}:${month}`;
export const serverCellText = (o, month) => {
  const m = (o.months || [])[month - 1];
  // An Excel-loaded month shows its figure but isn't a typed one; typing over it makes it typed.
  return m && m.value !== null && m.value !== undefined && m.source === "manual" ? String(m.value) : "";
};
export const dirtyCells = (edits, objectives) => {
  const byId = new Map(objectives.map((o) => [String(o._id), o]));
  const out = [];
  for (const [key, text] of Object.entries(edits)) {
    const [id, month] = key.split(":");
    const o = byId.get(id);
    if (!o) continue;
    if (String(text ?? "").trim() === serverCellText(o, Number(month))) continue;
    out.push({ id, month: Number(month), value: String(text ?? "").trim() === "" ? null : text });
  }
  return out;
};

// What's wrong with a typed cell, or null: a number of 0 or more; Yes/No takes 1 / 0 / yes / no.
export const cellProblem = (text, unit) => {
  const t = String(text ?? "").trim();
  if (t === "") return null;
  if (unit === "Yes/No") return ["1", "0", "yes", "no", "y", "n"].includes(t.toLowerCase()) ? null : "Type Yes or No";
  if (!/^[\d,]*\.?\d*$/.test(t)) return "Type a number of 0 or more";
  return mouProblem(Number(t.replace(/,/g, "")), unit);
};

// The text as the number the server stores (Yes → 1, No → 0).
export const cellValue = (text, unit) => {
  const t = String(text ?? "").trim();
  if (t === "") return null;
  if (unit === "Yes/No") return ["1", "yes", "y"].includes(t.toLowerCase()) ? 1 : 0;
  return Number(t.replace(/,/g, ""));
};

// The sheet grid as rows for Excel: header, 12 month rows, a Year row — one column per objective.
export const sheetRows = (objectives, year) => {
  const header = ["Month", ...objectives.map((o) => `${kpiTitle(o)} (${unitOf(o)})`)];
  const body = MONTHS.map((m, i) => [`${m} ${year}`, ...objectives.map((o) => { const v = o.months?.[i]?.value; return v === null || v === undefined ? "" : v; })]);
  body.push(["Year", ...objectives.map((o) => (o.yearValue === null || o.yearValue === undefined ? "" : o.yearValue))]);
  body.push(["Target", ...objectives.map((o) => (o.target?.value === null || o.target?.value === undefined ? "" : o.target.value))]);
  body.push(["Achievement %", ...objectives.map((o) => (o.yearPct === null || o.yearPct === undefined ? "" : Number(o.yearPct.toFixed(1))))]);
  body.push(["Status", ...objectives.map((o) => o.yearStatus || "")]);
  return [header, ...body];
};

/** How many lines the Graph draws by itself — more are a tangle; the picker adds any others. */
/**
 * The objectives the Graph draws before anyone picks: every objective of the
 * department. Given a `max`, only that many — the ones with figures first.
 */
export const defaultGraphPick = (objectives, max = Infinity) => {
  if (objectives.length <= max) return objectives.map((o) => String(o._id));
  const withData = objectives.filter((o) => (o.monthsWithData || 0) > 0);
  const rest = objectives.filter((o) => !((o.monthsWithData || 0) > 0));
  return [...withData, ...rest].slice(0, max).map((o) => String(o._id));
};

// ---- Excel report -------------------------------------------------------
// Plain words for the downloaded report, so anyone can read it without the app.
export const RESULT_WORDS = { "On track": "Target met", Near: "Close to target", Behind: "Below target" };
// The year's figure as the Sheet means it (an entries objective in % → its Quality %).
export const yearFigure = (o) => {
  const v = o?.source !== "manual" && o?.okQtyUom === "%" ? o.yearQualityPct : o?.yearValue;
  return v === null || v === undefined ? null : v;
};

/**
 * Everything the Excel report shows, worked out once: a line per objective in
 * plain words, the month grid (figure + how it did against target), and the
 * counts for the tiles. No styling here — kpiExcel.js dresses it up.
 */
export const kpiReport = (objectives, year) => {
  const lines = objectives.map((o, idx) => {
    const unit = unitOf(o);
    const down = o.source === "manual" && o.direction === "down";
    const figures = (o.months || []).map((m) => figureOf(o, m));
    const filled = figures.map((v, i) => ({ v, i })).filter((x) => x.v !== null);
    const hasTarget = !(o.target?.value === null || o.target?.value === undefined || o.target?.value === "");
    const pick = (better) => (filled.length < 2 || unit === "Yes/No" ? null : filled.reduce((a, b) => (better(b.v, a.v) ? b : a)));
    const best = pick((a, b) => (down ? a < b : a > b));
    const worst = pick((a, b) => (down ? a > b : a < b));
    const latest = filled.length ? filled[filled.length - 1] : null;
    const result = !hasTarget ? "No target set" : o.yearPct === null || o.yearPct === undefined ? "No figures yet" : RESULT_WORDS[o.yearStatus] || "No figures yet";
    return {
      no: idx + 1,
      objective: o.objective,
      kpi: kpiTitle(o),
      sub: kpiSub(o),
      unit,
      goodWhen: down ? "Lower is better" : "Higher is better",
      target: hasTarget ? Number(o.target.value) : null,
      targetFor: hasTarget ? (o.targetPeriod === "Yearly" ? "Whole year" : "Every month") : "",
      year: yearFigure(o),
      yearHow: yearHow(o),
      achieved: o.yearPct === null || o.yearPct === undefined ? null : Number(o.yearPct.toFixed(1)),
      result,
      status: hasTarget ? o.yearStatus || null : null,
      monthsFilled: `${filled.length} of 12`,
      best: best ? `${MONTHS[best.i]}: ${fmtValue(best.v, unit)}` : "",
      worst: worst ? `${MONTHS[worst.i]}: ${fmtValue(worst.v, unit)}` : "",
      latest: latest ? `${MONTHS[latest.i]}: ${fmtValue(latest.v, unit)}` : "",
      months: figures.map((v, i) => ({ v, status: v === null ? null : o.months?.[i]?.status || null })),
    };
  });
  const count = (r) => lines.filter((l) => l.result === r).length;
  return {
    year,
    lines,
    counts: { total: lines.length, met: count("Target met"), close: count("Close to target"), below: count("Below target"), noTarget: count("No target set"), noFigures: lines.filter((l) => l.monthsFilled === "0 of 12").length },
  };
};
