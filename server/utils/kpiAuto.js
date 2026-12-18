"use strict";
/**
 * utils/kpiAuto.js
 * ─────────────────
 * KPI figures the software already has, filled in by themselves. A typed
 * ("manual") objective whose KPI / objective names a figure kept elsewhere in
 * the software — with the same MOU, so the same logic — takes that figure for
 * every month nobody typed. A typed month keeps the typed figure (type over
 * the box to correct it; clear it to go back to the software's).
 *
 *   Company Level Objective › the sheet (models/CompanyMonthly.js)
 *     Sales Figure / Total Sales        Rs     sales
 *     Salary Expense / Total Salary     Rs     salary
 *     Electricity Expense / Bill        Rs     electricityBill
 *     FG / RM / WIP value               Rs     fgValue / rmValue / wipValue
 *     Inventory Turnover                Ratio  sales × 12 ÷ (RM + FG + WIP)
 *     Labour Productivity               Ratio  sales ÷ salary
 *     On Time Delivery (OTD)            %      onTimeDelivery
 *     Customer Complaint(s)             Nos.   customerComplaints
 *
 *   Data entries of the processes the objective names (Process Master names,
 *   whole words — "Rejection Printing" → PRINTING), as on the Production
 *   Dashboard:
 *     Rejection …                       %      Rejected ÷ (OK + Rejected)
 *     Quality …                         %      OK ÷ (OK + Rejected)
 *     OEE …                             %      the dashboard tile's OEE
 *
 * Rework, CLIT, PM, 5S, skill / audit scores etc. are kept nowhere in the
 * software, so those stay typed.
 */
const { METRIC_BY_KEY, FIGURE_BY_KEY, figureOf } = require("./companyMetrics");
const { monthsFor, MONTHS } = require("./kpiOkQty");

// Lower case, words only ("On-Time Delivery (OTD)" → "on time delivery otd").
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
const round2 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const textOf = (o) => ` ${norm(o.kpi)} | ${norm(o.objective)} `;
const isExactly = (o, word) => norm(o.kpi) === word || norm(o.objective) === word;

// The Company Level Objective's figures: [key, MOU, does the name match?].
const CLO_RULES = [
  ["sales", "Rs", (t, o) => /\b(total sales|sales figures?)\b/.test(t) || isExactly(o, "sales")],
  ["salary", "Rs", (t) => /\b(salary (expense|expenses|cost)|total salary)\b/.test(t)],
  ["electricityBill", "Rs", (t) => /\belectricity (expense|expenses|bill|bills|cost)\b/.test(t)],
  ["fgValue", "Rs", (t) => /\b(fg|finished goods?) (value|stock value|inventory value)\b/.test(t)],
  ["rmValue", "Rs", (t) => /\b(rm|raw materials?) (value|stock value|inventory value)\b/.test(t)],
  ["wipValue", "Rs", (t) => /\b(wip|semi finished) (value|stock value|inventory value)\b/.test(t)],
  ["inventoryTurnover", "Ratio", (t) => /\binventory turnover\b/.test(t)],
  ["labourProductivity", "Ratio", (t) => /\blabou?r productivity\b/.test(t)],
  ["onTimeDelivery", "%", (t) => /\b(on ?time delivery|otd)\b/.test(t)],
  ["customerComplaints", "Nos.", (t) => /\bcustomer complaints?\b/.test(t)],
];

// The entries' figures (all %): rejection first, so "Rejection" never reads as quality.
const ENTRY_RULES = [
  ["rejection", (t) => /\brejections?\b/.test(t) && !/\brework\b/.test(t)],
  ["oee", (t) => /\boee\b/.test(t)],
  ["quality", (t) => /\bquality\b/.test(t) && !/\b(rejections?|rework|audit|qms)\b/.test(t)],
];
const ENTRY_LABEL = { rejection: "Rejection %", quality: "Quality %", oee: "OEE" };

// The processes whose Process Master name is in the objective's words.
const processesNamed = (o, processes) => {
  const t = textOf(o);
  return (processes || []).filter((p) => {
    const n = norm(p.processName);
    return n && t.includes(` ${n} `);
  });
};

/**
 * Where a typed objective's figure can come from, or null:
 *   { kind: "clo", key, label }
 *   { kind: "rejection" | "quality" | "oee", processIds, label }
 * `processes`: Process Master rows ({ _id, processName }).
 */
const matchAuto = (o, processes) => {
  if (!o || o.source !== "manual") return null;
  const t = textOf(o);
  for (const [key, unit, test] of CLO_RULES) {
    if (o.unit !== unit || !test(t, o)) continue;
    const label = key === "labourProductivity" ? "Labour Productivity (Sales ÷ Salary)" : key === "inventoryTurnover" ? "Inventory Turnover (Sales × 12 ÷ Total Inventory)" : METRIC_BY_KEY.get(key)?.name || key;
    return { kind: "clo", key, label: `Company Level Objective › ${label}` };
  }
  if (o.unit !== "%") return null;
  for (const [kind, test] of ENTRY_RULES) {
    if (!test(t)) continue;
    const named = processesNamed(o, processes);
    if (!named.length) return null;
    const names = named.map((p) => p.processName).join(", ");
    return { kind, key: `${kind}:${named.map((p) => String(p._id)).sort().join(",")}`, processIds: named.map((p) => String(p._id)), label: `${ENTRY_LABEL[kind]} of ${names} (${kind === "oee" ? "Production Dashboard" : "data entries"})` };
  }
  return null;
};

// The Company Level Objective figure for each month: [Jan…Dec] (null = not
// typed there). Labour Productivity and Inventory Turnover are worked out from
// the typed figures, the sheet's way (utils/companyMetrics.js derivedFor).
const cloMonths = (key, docs, year) => {
  const row = (m) => (docs || []).find((d) => d.year === year && d.month === m)?.values || {};
  return Array.from({ length: MONTHS }, (_, i) => round2(figureOf(key, row(i + 1))));
};

// Rejection % / Quality % of the processes, each month (null = nothing produced).
const piecesMonths = (kind, processIds, byProcess) => {
  const ok = monthsFor(byProcess, processIds);
  const rejected = monthsFor(byProcess, processIds, "rejected");
  return ok.map((o, i) => {
    const total = o + rejected[i];
    if (!(total > 0)) return null;
    return round2(((kind === "rejection" ? rejected[i] : o) / total) * 100);
  });
};

// The dashboard tile's OEE (utils/dashboardSummary.js figuresOf) of the
// processes, each month, as a % — `rows` are the year's entries (loadRangeRows).
const oeeMonths = (processIds, rows, figuresOf) => {
  const wanted = new Set(processIds.map(String));
  const byMonth = Array.from({ length: MONTHS }, () => []);
  for (const r of rows || []) {
    if (!r.processId || !wanted.has(String(r.processId))) continue;
    const m = Number(String(r.date).slice(5, 7));
    if (m >= 1 && m <= MONTHS) byMonth[m - 1].push(r);
  }
  return byMonth.map((g) => {
    if (!g.length) return null;
    const oee = figuresOf(g).oee;
    return oee === null || oee === undefined ? null : round2(oee * 100);
  });
};

/**
 * The objectives (lean, of one year) with `auto: { kind, key, label, months }`
 * on each that matches — what utils/kpiMonths.js manualMonths fills the
 * untyped months from. Loads only what the matches need.
 *   byProcess   okQtyByProcessMonth(year) (already loaded by the caller)
 */
const attachAuto = async (objectives, { year, byProcess }) => {
  const list = objectives || [];
  if (!list.some((o) => o.source === "manual")) return list;
  const Process = require("../models/Process");
  const processes = await Process.find().select("processName").lean();
  const matches = list.map((o) => matchAuto(o, processes));
  if (!matches.some(Boolean)) return list;
  const CompanyMonthly = require("../models/CompanyMonthly");
  const CompanyFigureUnit = require("../models/CompanyFigureUnit");
  const oeeIds = [...new Set(matches.filter((m) => m?.kind === "oee").flatMap((m) => m.processIds))];
  const { loadRangeRows, figuresOf } = require("./dashboardSummary");
  const anyClo = matches.some((m) => m?.kind === "clo");
  const [docs, rows, changed] = await Promise.all([
    anyClo ? CompanyMonthly.find({ year }).lean() : [],
    oeeIds.length ? loadRangeRows(`${year}-01-01`, `${year}-12-31`, { processIds: new Set(oeeIds) }) : [],
    // A figure whose MOU was changed with its pencil no longer holds rupees /
    // its sheet unit for sure, so it fills nothing.
    anyClo ? CompanyFigureUnit.find().select("key unit").lean() : [],
  ]);
  const unitsChanged = new Set((changed || []).filter((c) => c.unit !== FIGURE_BY_KEY.get(c.key)?.mou).map((c) => c.key));
  return list.map((o, i) => {
    const m = matches[i];
    if (!m || (m.kind === "clo" && unitsChanged.has(m.key))) return o;
    const months = m.kind === "clo" ? cloMonths(m.key, docs, year) : m.kind === "oee" ? oeeMonths(m.processIds, rows, figuresOf) : piecesMonths(m.kind, m.processIds, byProcess || new Map());
    return { ...o, auto: { kind: m.kind, key: m.key, label: m.label, months } };
  });
};

module.exports = { norm, matchAuto, processesNamed, cloMonths, piecesMonths, oeeMonths, attachAuto, CLO_RULES };
