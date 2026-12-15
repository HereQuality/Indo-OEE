// The KPI page's Dashboard and Sheet views — pure helpers over the objectives
// the server sends (each with its 12 `months`), so they can be tested alone.
import { MONTHS, fmtValue, unitOf } from "./kpi";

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
    if (needle && !`${o.objective} ${o.owner || ""} ${o.department?.departmentName || ""}`.toLowerCase().includes(needle)) return false;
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
  const n = Number(t.replace(/,/g, ""));
  if (!Number.isFinite(n) || n < 0) return "Type a number of 0 or more";
  if (unit === "%" && n > 100) return "A % can't be over 100";
  return null;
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
  const header = ["Month", ...objectives.map((o) => `${o.objective} (${unitOf(o)})`)];
  const body = MONTHS.map((m, i) => [`${m} ${year}`, ...objectives.map((o) => { const v = o.months?.[i]?.value; return v === null || v === undefined ? "" : v; })]);
  body.push(["Year", ...objectives.map((o) => (o.yearValue === null || o.yearValue === undefined ? "" : o.yearValue))]);
  body.push(["Target", ...objectives.map((o) => (o.target?.value === null || o.target?.value === undefined ? "" : o.target.value))]);
  body.push(["Achievement %", ...objectives.map((o) => (o.yearPct === null || o.yearPct === undefined ? "" : Number(o.yearPct.toFixed(1))))]);
  body.push(["Status", ...objectives.map((o) => o.yearStatus || "")]);
  return [header, ...body];
};

/** How many lines the Graph draws by itself — more are a tangle; the picker adds any others. */
export const GRAPH_MAX_DEFAULT = 6;

/**
 * The objectives the Graph draws before anyone picks: all of them when there
 * are few, else `max` of them — the ones with figures first (an empty line tells nothing).
 */
export const defaultGraphPick = (objectives, max = GRAPH_MAX_DEFAULT) => {
  if (objectives.length <= max) return objectives.map((o) => String(o._id));
  const withData = objectives.filter((o) => (o.monthsWithData || 0) > 0);
  const rest = objectives.filter((o) => !((o.monthsWithData || 0) > 0));
  return [...withData, ...rest].slice(0, max).map((o) => String(o._id));
};
