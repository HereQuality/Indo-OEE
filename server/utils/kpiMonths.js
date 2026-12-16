"use strict";
/**
 * utils/kpiMonths.js
 * ───────────────────
 * The arithmetic of a KPI objective's year (controllers/kpi.controller.js).
 *
 * Two kinds of objective (models/KpiObjective.js `source`):
 *   "entries"  OK Qty is summed each month from the linked processes' data
 *              entries. A Qty target is compared with the OK Qty, a % target
 *              with the month's Quality % = OK ÷ (OK + Rejected).
 *   "manual"   the month's figure is typed on the KPI page (the KPI sheet's
 *              way: %, Nos., Ratio, Rs, Days, Yes/No). `direction` says which
 *              way is good: "up" = higher is better, "down" = lower is better.
 *              A month nobody typed takes the software's own figure where the
 *              objective names one (utils/kpiAuto.js), else Excel's.
 *
 * Achievement %  up:   figure ÷ target
 *                down: 100 when the figure is at or under the target, else
 *                      target ÷ figure (so it never blows up on a small figure)
 * Status         On track from 100%, Near from 80%, Behind below; none without a target.
 * Year           entries: the OK Qty total; manual: the months' sum or average
 *                (`rollup`). A Monthly target gives the year the average of its
 *                months' achievements; a Yearly target compares the year's figure.
 */
const { monthsFor } = require("./kpiOkQty");
const { defaultRollup } = require("./kpiStandard");

const hasTarget = (target) => target && target.value !== null && target.value !== undefined && target.value !== "";

// Achievement for one month: OK Qty as a % of a Qty target (null when there is no such target).
const pctOfTarget = (okQty, target) =>
  target?.uom === "Qty" && Number(target.value) > 0 ? (okQty / Number(target.value)) * 100 : null;

// Quality % = OK ÷ (OK + Rejected); null when nothing was produced.
const qualityOf = (ok, rejected) => (ok + rejected > 0 ? (ok / (ok + rejected)) * 100 : null);

// Achievement against the target: a Qty target takes the OK Qty, a % target
// takes the Quality % (so "Target 89%" means at least 89% of the pieces OK).
const achievementOf = (okQty, qualityPct, target) => {
  if (target?.uom === "%") return Number(target.value) > 0 && qualityPct !== null ? (qualityPct / Number(target.value)) * 100 : null;
  return pctOfTarget(okQty, target);
};

// A typed figure against its target, the objective's way round.
const manualAchievement = (value, target, direction) => {
  if (value === null || value === undefined || !hasTarget(target)) return null;
  const t = Number(target.value);
  if (!Number.isFinite(t)) return null;
  if (direction === "down") return value <= t ? 100 : t > 0 ? (t / value) * 100 : 0;
  return t > 0 ? (value / t) * 100 : null;
};

// On track / Near / Behind against an achievement %.
const statusOf = (pct) => (pct === null || pct === undefined ? null : pct >= 100 ? "On track" : pct >= 80 ? "Near" : "Behind");

// The months' figure as one: their sum or average (blank months don't count).
const rollupOf = (values, rollup) => {
  const have = values.filter((v) => v !== null && v !== undefined);
  if (!have.length) return null;
  const sum = have.reduce((a, b) => a + b, 0);
  return rollup === "avg" ? sum / have.length : sum;
};

const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);

// ── entries: OK Qty from the data entries ────────────────────────────────
const entriesMonths = (objective, byProcess) => {
  // A process deleted from Process Master populates as null — dropped here so
  // the pages never see one, and its past OK Qty is simply no longer counted.
  const processes = (objective.processes || []).filter(Boolean);
  const ids = processes.map((p) => p?._id || p);
  const entries = monthsFor(byProcess, ids);
  const rejectedMonths = monthsFor(byProcess, ids, "rejected");
  // A month with no entries takes the figure uploaded from Excel, if any.
  const uploaded = new Map((objective.uploadedMonths || []).map((m) => [m.month, m.okQty]));
  const months = entries.map((ok, i) => (ok > 0 || !uploaded.has(i + 1) ? ok : uploaded.get(i + 1)));
  const yearly = objective.targetPeriod === "Yearly";
  let cumulative = 0, cumulativeRejected = 0;
  const rows = months.map((okQty, i) => {
    cumulative += okQty;
    // Rejected Qty only comes from the entries (an uploaded month has none).
    const rejectedQty = entries[i] > 0 ? rejectedMonths[i] : 0;
    cumulativeRejected += rejectedQty;
    const source = entries[i] > 0 ? "entries" : uploaded.has(i + 1) ? "excel" : null;
    const qualityPct = entries[i] > 0 ? qualityOf(okQty, rejectedQty) : null;
    // Yearly: the figures so far against the year's target; Monthly: this month's.
    const pct = yearly ? achievementOf(cumulative, qualityOf(cumulative, cumulativeRejected), objective.target) : achievementOf(okQty, qualityPct, objective.target);
    const has = okQty > 0;
    return { month: i + 1, value: has ? okQty : null, okQty, rejectedQty, qualityPct, cumulative, cumulativeRejected, source, pctOfTarget: has ? pct : null, status: has ? statusOf(pct) : null };
  });
  const yearOkQty = cumulative;
  const yearRejectedQty = cumulativeRejected;
  const yearQualityPct = qualityOf(yearOkQty, yearRejectedQty);
  const withData = rows.filter((r) => r.pctOfTarget !== null);
  // The year's achievement: Yearly → the year so far against the target; Monthly → average of the months with data.
  const yearPct = yearly ? achievementOf(yearOkQty, yearQualityPct, objective.target) : average(withData.map((r) => r.pctOfTarget));
  return { ...objective, source: "entries", processes, months: rows, yearOkQty, yearRejectedQty, yearQualityPct, yearValue: yearOkQty, yearPct, yearStatus: statusOf(yearPct), monthsWithData: rows.filter((r) => r.value !== null).length };
};

// ── manual: the figure typed each month ──────────────────────────────────
// A month nobody typed takes the software's own figure when the objective
// names one (utils/kpiAuto.js attachAuto → objective.auto.months), else the
// figure uploaded from Excel. `auto` goes out without its months: { kind, key, label }.
const manualMonths = (objective) => {
  const typed = new Map((objective.monthly || []).filter((m) => m.value !== null && m.value !== undefined).map((m) => [m.month, Number(m.value)]));
  const autoList = objective.auto?.months || [];
  const auto = new Map(autoList.map((v, i) => [i + 1, v]).filter(([, v]) => v !== null && v !== undefined && Number.isFinite(Number(v))).map(([m, v]) => [m, Number(v)]));
  const uploaded = new Map((objective.uploadedMonths || []).map((m) => [m.month, m.okQty]));
  const rollup = objective.rollup || defaultRollup(objective.unit);
  const direction = objective.direction === "down" ? "down" : "up";
  const yearly = objective.targetPeriod === "Yearly";
  const soFar = [];
  const rows = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const value = typed.has(month) ? typed.get(month) : auto.has(month) ? auto.get(month) : uploaded.has(month) ? uploaded.get(month) : null;
    const source = typed.has(month) ? "manual" : auto.has(month) ? "auto" : uploaded.has(month) ? "excel" : null;
    if (value !== null) soFar.push(value);
    const cumulative = rollupOf(soFar, rollup);
    const pct = value === null ? null : yearly ? manualAchievement(cumulative, objective.target, direction) : manualAchievement(value, objective.target, direction);
    return { month, value, okQty: value ?? 0, rejectedQty: 0, qualityPct: null, cumulative: cumulative ?? 0, cumulativeRejected: 0, source, pctOfTarget: pct, status: statusOf(pct) };
  });
  const yearValue = rollupOf(rows.map((r) => r.value), rollup);
  const withData = rows.filter((r) => r.pctOfTarget !== null);
  const yearPct = yearly ? manualAchievement(yearValue, objective.target, direction) : average(withData.map((r) => r.pctOfTarget));
  const autoInfo = objective.auto ? { kind: objective.auto.kind, key: objective.auto.key, label: objective.auto.label } : null;
  return { ...objective, source: "manual", direction, rollup, processes: [], auto: autoInfo, months: rows, yearOkQty: yearValue ?? 0, yearRejectedQty: 0, yearQualityPct: null, yearValue, yearPct, yearStatus: statusOf(yearPct), monthsWithData: rows.filter((r) => r.value !== null).length };
};

const withMonths = (objective, byProcess) => (objective.source === "manual" ? manualMonths(objective) : entriesMonths(objective, byProcess));

// One line per department: how its year's objectives stand. OK Qty only adds
// up the entries objectives (a typed % or ₹ figure has no place in that total).
const summarizeDepartments = (objectives, departments) =>
  departments.map((d) => {
    const mine = objectives.filter((o) => String(o.department?._id || o.department) === String(d._id));
    const pcts = mine.map((o) => o.yearPct).filter((p) => p !== null && p !== undefined);
    return {
      _id: d._id,
      departmentName: d.departmentName,
      objectives: mine.length,
      onTrack: mine.filter((o) => o.yearStatus === "On track").length,
      near: mine.filter((o) => o.yearStatus === "Near").length,
      behind: mine.filter((o) => o.yearStatus === "Behind").length,
      noData: mine.filter((o) => !o.monthsWithData).length,
      okQty: mine.filter((o) => o.source !== "manual").reduce((a, o) => a + (o.yearOkQty || 0), 0),
      avgPct: average(pcts),
    };
  });

module.exports = { hasTarget, pctOfTarget, qualityOf, achievementOf, manualAchievement, statusOf, rollupOf, withMonths, summarizeDepartments };
