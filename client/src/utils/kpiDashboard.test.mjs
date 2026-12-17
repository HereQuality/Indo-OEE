import test from "node:test";
import assert from "node:assert/strict";
import { cellProblem, cellValue, defaultGraphPick, dirtyCells, filterObjectives, groupByDepartment, latestMonth, latestText, serverCellText, kpiReport, sheetRows, statusCounts, sheetExtraRows, yearHow, yearText, rangeLabel, rangeSummary, rangeText, yearBy, yearByText } from "./kpiDashboard.js";
import { chartKindOf, fmtValue, kpiGroups, kpiSub, kpiTitle, mouProblem, targetText, typedOk, unitOf } from "./kpi.js";

const months = (values, statuses = []) => values.map((v, i) => ({ month: i + 1, value: v, okQty: v ?? 0, status: statuses[i] || null, pctOfTarget: null, source: v === null ? null : "manual" }));
const manual = { _id: "a", objective: "5S", source: "manual", unit: "%", direction: "up", rollup: "avg", department: { _id: "d1", departmentName: "HR" }, target: { value: 80, uom: "%" }, months: months([70, 85, null, null, null, null, null, null, null, null, null, null], ["Near", "On track"]), yearValue: 77.5, yearPct: 96.9, yearStatus: "Near", monthsWithData: 2 };
const grievances = { _id: "b", objective: "No. of Grievances", source: "manual", unit: "Nos.", direction: "down", department: "d1", target: { value: 2, uom: "Nos." }, months: months(Array(12).fill(null)), yearValue: null, yearPct: null, yearStatus: null, monthsWithData: 0, owner: "Meena" };
const entries = { _id: "c", objective: "CNC output", source: "entries", okQtyUom: "Qty", department: { _id: "d2", departmentName: "PRODUCTION CASTING" }, target: { value: 1000, uom: "Qty" }, months: months([1200, null, null, null, null, null, null, null, null, null, null, null], ["On track"]).map((m) => ({ ...m, source: m.value === null ? null : "entries" })), yearValue: 1200, yearPct: 120, yearStatus: "On track", monthsWithData: 1 };

test("figures read in their unit, and the target the right way round", () => {
  assert.equal(fmtValue(85, "%"), "85.0%");
  assert.equal(fmtValue(60000, "Rs"), "₹ 60,000");
  assert.equal(fmtValue(1.2345, "Ratio"), "1.23");
  assert.equal(fmtValue(1, "Yes/No"), "Yes");
  assert.equal(fmtValue(0, "Yes/No"), "No");
  assert.equal(fmtValue(7, "Nos."), "7");
  assert.equal(fmtValue(null, "%"), "—");
  assert.equal(unitOf(manual), "%");
  assert.equal(unitOf(entries), "Qty");
  assert.equal(unitOf({ source: "entries", okQtyUom: "%" }), "%");
  assert.equal(targetText(manual), "Target ≥ 80.0%");
  assert.equal(targetText(grievances), "Target ≤ 2");
  assert.equal(targetText({ ...manual, target: { value: null } }), "No target");
  assert.equal(targetText({ ...entries, targetPeriod: "Yearly" }), "Target ≥ 1,000 / year");
});

test("latest month, year figure, grouping and the status chips", () => {
  assert.equal(latestMonth(manual).month, 2);
  assert.equal(latestText(manual), "Feb · 85.0%");
  assert.equal(latestText(grievances), "—");
  assert.equal(yearText(manual), "77.5%");
  assert.equal(yearText(grievances), "—");
  assert.equal(yearText(entries), "1,200");
  const groups = groupByDepartment([manual, grievances, entries], [{ _id: "d1", departmentName: "HR" }, { _id: "d2", departmentName: "PRODUCTION CASTING" }, { _id: "d3", departmentName: "QC" }], [{ _id: "d1", avgPct: 96.9 }]);
  assert.deepEqual(groups.map((g) => g.objectives.length), [2, 1, 0]);
  assert.equal(groups[0].summary.avgPct, 96.9);
  assert.equal(groups[2].summary, null);
  assert.deepEqual(statusCounts([manual, grievances, entries]), { All: 3, "On track": 1, Near: 1, Behind: 0, "No data": 1 });
  assert.deepEqual(filterObjectives([manual, grievances, entries], { status: "No data" }).map((o) => o._id), ["b"]);
  assert.deepEqual(filterObjectives([manual, grievances, entries], { status: "On track" }).map((o) => o._id), ["c"]);
  assert.deepEqual(filterObjectives([manual, grievances, entries], { q: "meena" }).map((o) => o._id), ["b"]);
  assert.deepEqual(filterObjectives([manual, grievances, entries], { q: "casting" }).map((o) => o._id), ["c"]);
});

test("sheet cells: what the server has, what changed, and what may be typed", () => {
  assert.equal(serverCellText(manual, 1), "70");
  assert.equal(serverCellText(manual, 3), "");
  // An Excel-loaded month is shown but not a typed figure.
  assert.equal(serverCellText({ months: [{ month: 1, value: 5, source: "excel" }] }, 1), "");
  const edits = { "a:1": "70", "a:2": "90", "a:3": "", "a:4": "12", "zzz:1": "4" };
  assert.deepEqual(dirtyCells(edits, [manual]), [{ id: "a", month: 2, value: "90" }, { id: "a", month: 4, value: "12" }]);
  assert.deepEqual(dirtyCells({ "a:1": "" }, [manual]), [{ id: "a", month: 1, value: null }]);
  assert.equal(cellProblem("", "%"), null);
  assert.equal(cellProblem("12.5", "%"), null);
  assert.equal(cellProblem("120", "%"), "A % can't be over 100");
  assert.equal(cellProblem("-1", "Nos."), "Type a number of 0 or more");
  assert.equal(cellProblem("abc", "Rs"), "Type a number of 0 or more");
  assert.equal(cellProblem("1,20,000", "Rs"), null);
  assert.equal(cellProblem("maybe", "Yes/No"), "Type Yes or No");
  assert.equal(cellProblem("yes", "Yes/No"), null);
  assert.equal(cellValue("yes", "Yes/No"), 1);
  assert.equal(cellValue("0", "Yes/No"), 0);
  assert.equal(cellValue("1,20,000", "Rs"), 120000);
  assert.equal(cellValue("", "%"), null);
});

test("the sheet as Excel rows: a header, twelve months, then Year / Target / Achievement / Status", () => {
  const rows = sheetRows([manual, entries], 2026);
  assert.deepEqual(rows[0], ["Month", "5S (%)", "CNC output (Qty)"]);
  assert.deepEqual(rows[1], ["Jan 2026", 70, 1200]);
  assert.deepEqual(rows[3], ["Mar 2026", "", ""]);
  assert.deepEqual(rows[13], ["Year", 77.5, 1200]);
  assert.deepEqual(rows[14], ["Target", 80, 1000]);
  assert.deepEqual(rows[15], ["Achievement %", 96.9, 120]);
  assert.deepEqual(rows[16], ["Status", "Near", "On track"]);
  assert.equal(rows.length, 17);
});

test("the Graph draws every objective by default; with a max, the ones with figures first", () => {
  assert.deepEqual(defaultGraphPick([manual, grievances, entries]), ["a", "b", "c"]);
  const many = Array.from({ length: 20 }, (_, i) => ({ ...grievances, _id: `g${i}`, monthsWithData: i % 3 === 0 ? 1 : 0 }));
  assert.deepEqual(defaultGraphPick(many), many.map((o) => o._id)); // all 20, in the sheet order
  assert.deepEqual(defaultGraphPick(many, 6), ["g0", "g3", "g6", "g9", "g12", "g15"]);
  assert.deepEqual(defaultGraphPick(many, 2), ["g0", "g3"]);
  const none = many.map((o) => ({ ...o, monthsWithData: 0 }));
  assert.deepEqual(defaultGraphPick(none, 3), ["g0", "g1", "g2"]);
  const few = many.slice(0, 8).map((o, i) => ({ ...o, monthsWithData: i === 2 ? 4 : 0 }));
  assert.deepEqual(defaultGraphPick(few), few.map((o) => o._id));
  assert.deepEqual(defaultGraphPick(few, 6), ["g2", "g0", "g1", "g3", "g4", "g5"]);
});

test("each objective's mini graph type follows its MOU", () => {
  assert.equal(chartKindOf("Nos."), "bar");
  assert.equal(chartKindOf("Rs"), "bar");
  assert.equal(chartKindOf("Qty"), "bar");
  assert.equal(chartKindOf("%"), "area");
  assert.equal(chartKindOf("Ratio"), "line");
  assert.equal(chartKindOf("Days"), "line");
  assert.equal(chartKindOf("Yes/No"), "tiles");
});

test("each MOU has its rule: % 0–100, Qty / Nos. whole, Rs / Ratio 2 decimals, Days ≤ 366", () => {
  assert.equal(mouProblem(100, "%"), null);
  assert.match(mouProblem(100.5, "%"), /over 100/);
  assert.match(mouProblem(2.5, "Nos."), /whole number/);
  assert.match(mouProblem(3.1, "Qty"), /whole number/);
  assert.equal(mouProblem(12.75, "Rs"), null);
  assert.match(mouProblem(12.755, "Rs"), /2 decimals/);
  assert.match(mouProblem(400, "Days"), /366/);
  assert.match(mouProblem(2, "Yes/No"), /Yes or No/);
  assert.match(mouProblem(-1, "Ratio"), /0 or more/);
  assert.match(cellProblem("150", "%"), /over 100/);
  assert.match(cellProblem("abc", "Rs"), /number/);
  assert.equal(cellProblem("1,00,000", "Rs"), null);
});

test("typing: a keystroke the MOU refuses is not taken", () => {
  assert.equal(typedOk("99.5", "%"), true);
  assert.equal(typedOk("150", "%"), false);
  assert.equal(typedOk("99.567", "%"), false);
  assert.equal(typedOk("2.", "Nos."), false);
  assert.equal(typedOk("12a", "Rs"), false);
  assert.equal(typedOk("-3", "Ratio"), false);
  assert.equal(typedOk("1,20,000.50", "Rs"), true);
  assert.equal(typedOk("", "%"), true);
});

test("kpiReport: plain words, best/weakest the right way round, counts", () => {
  const months = (vals, status = []) => vals.map((v, i) => ({ month: i + 1, value: v, status: status[i] || null }));
  const sales = { _id: "a", objective: "Sales", source: "manual", unit: "Rs", direction: "up", rollup: "sum", target: { value: 111, uom: "Rs" }, targetPeriod: "Monthly", yearValue: 377, yearPct: 169.8, yearStatus: "On track",
    months: months([null, null, null, null, null, null, null, null, null, 333, 44, null], { 9: "On track", 10: "Behind" }) };
  const ncs = { _id: "b", objective: "NCs", source: "manual", unit: "Nos.", direction: "down", rollup: "sum", target: null, yearValue: 142, yearPct: null, months: months([null, null, null, null, null, null, null, null, null, 55, 87, null]) };
  const empty = { _id: "c", objective: "5S", source: "manual", unit: "%", direction: "up", target: { value: 90 }, yearValue: null, yearPct: null, months: months(Array(12).fill(null)) };
  const r = kpiReport([sales, ncs, empty], 2026);
  const [a, b, c] = r.lines;
  assert.equal(a.result, "Target met");
  assert.equal(a.targetFor, "Every month");
  assert.equal(a.yearHow, "Total of filled months");
  assert.equal(a.best, "Oct: ₹ 333");
  assert.equal(a.worst, "Nov: ₹ 44");
  assert.equal(a.latest, "Nov: ₹ 44");
  assert.equal(a.months[10].status, "Behind");
  assert.equal(b.goodWhen, "Lower is better");
  assert.equal(b.best, "Oct: 55"); // fewer NCs is better
  assert.equal(b.result, "No target set");
  assert.equal(c.result, "No figures yet");
  assert.equal(c.monthsFilled, "0 of 12");
  assert.deepEqual(r.counts, { total: 3, met: 1, close: 0, below: 0, noTarget: 1, noFigures: 1 });
});

test("Counted as: the Year row says how the year is worked out", () => {
  assert.equal(yearHow({ source: "manual", rollup: "avg" }), "Average of filled months");
  assert.equal(yearHow({ source: "manual", rollup: "sum" }), "Total of filled months");
  assert.equal(yearHow({ source: "entries" }), "Total from the entries");
});

test("the 12-month table adds Target is / Baseline / Owner / Remarks rows only when filled", () => {
  assert.deepEqual(sheetExtraRows([{ source: "manual", targetPeriod: "Monthly", baseline: { value: null }, owner: "", remarks: " " }]), []);
  const rows = sheetExtraRows([
    { source: "manual", unit: "Nos.", targetPeriod: "Yearly", baseline: { value: 4 }, owner: "", remarks: "" },
    { source: "manual", unit: "%", targetPeriod: "Monthly", baseline: { value: null }, owner: "Ravi", remarks: "" },
  ]);
  assert.deepEqual(rows.map((r) => r.key), ["period", "baseline", "owner"]);
  assert.equal(rows[0].text({ targetPeriod: "Monthly" }), "For each month");
  assert.equal(rows[2].text({ owner: "" }), "");
});

test("the KPI comes first, its objectives under it", () => {
  const a = { _id: "1", kpi: "On-Time Procurement", objective: "To reduce delay days" };
  const b = { _id: "2", kpi: "Supplier Rating Score", objective: "To rate suppliers on time" };
  const c = { _id: "3", kpi: " on-time procurement ", objective: "To reduce pending WO" };
  const old = { _id: "4", objective: "5S" };
  const groups = kpiGroups([a, b, old, c]);
  assert.deepEqual(groups.map((g) => g.kpi), ["On-Time Procurement", "Supplier Rating Score", ""]);
  assert.deepEqual(groups[0].objectives.map((o) => o._id), ["1", "3"]);
  assert.equal(kpiTitle(a), "On-Time Procurement");
  assert.equal(kpiSub(a), "To reduce delay days");
  assert.equal(kpiTitle(old), "5S");
  assert.equal(kpiSub(old), "");
  assert.equal(kpiSub({ kpi: "5S", objective: "5s" }), "");
});

test("a range of months: only those months count, the way the server counts the year", () => {
  const months = (vals, pcts = []) => vals.map((v, i) => ({ month: i + 1, value: v, pctOfTarget: pcts[i] ?? null }));
  // Rs, summed, Monthly target 100: Apr–Jun = 50 + 70 + (blank) = 120; achievement = average of the months' %.
  const rs = { source: "manual", unit: "Rs", rollup: "sum", direction: "up", targetPeriod: "Monthly", target: { value: 100 }, months: months([10, 20, 30, 50, 70, null, 90, null, null, null, null, null], [10, 20, 30, 50, 70, null, 90]) };
  assert.equal(rangeLabel(4, 6), "Apr – Jun");
  assert.equal(rangeLabel(4, 4), "Apr");
  assert.deepEqual(rangeSummary(rs, 4, 6), { value: 120, pct: 60, status: "Behind", filled: 2 });
  assert.equal(rangeText(rs, 4, 6), "₹ 120");
  assert.equal(rangeText(rs, 8, 12), "—");
  // %, averaged, Yearly target 80, lower is better: Jan–Mar average 60 ≤ 80 → 100%.
  const pct = { source: "manual", unit: "%", rollup: "avg", direction: "down", targetPeriod: "Yearly", target: { value: 80 }, months: months([50, 60, 70]) };
  assert.equal(rangeSummary(pct, 1, 3).value, 60);
  assert.equal(rangeSummary(pct, 1, 3).pct, 100);
  // Entries, Yearly Qty target 1000: OK Qty of Feb–Mar = 300 + 200 → 50%.
  const ent = { source: "entries", targetPeriod: "Yearly", target: { value: 1000, uom: "Qty" }, months: [{ month: 1, value: 100, okQty: 100 }, { month: 2, value: 300, okQty: 300 }, { month: 3, value: 200, okQty: 200 }] };
  assert.equal(rangeSummary(ent, 2, 3).value, 500);
  assert.equal(rangeSummary(ent, 2, 3).pct, 50);
});

test("the graph page's Year button: Total or Avg of the filled months, for every objective", () => {
  const m = (month, value) => ({ month, value });
  const pay = { source: "manual", unit: "Rs", rollup: "sum", months: [m(1, 4), m(2, 7), m(3, null)] };
  const pei = { source: "manual", unit: "%", rollup: "avg", months: [m(1, 7), m(2, 8)] };
  assert.equal(yearBy(pay, "total"), 11);
  assert.equal(yearBy(pay, "avg"), 5.5);
  assert.equal(yearBy(pei, "total"), 15); // the button wins over the objective's own rollup
  assert.equal(yearBy(pei, "avg"), 7.5);
  assert.equal(yearBy({ source: "manual", unit: "%", months: [m(1, null)] }, "avg"), null);
  assert.equal(yearByText(pei, "avg"), "7.5%");
  assert.equal(yearByText({ source: "manual", unit: "Nos.", months: [] }, "total"), "—");
  const yn = { source: "manual", unit: "Yes/No", months: [m(1, 1), m(2, 0), m(3, 1), m(4, 1)] };
  assert.equal(yearByText(yn, "total"), "3 Yes");
  assert.equal(yearByText(yn, "avg"), "75.0% Yes");
  // An entries objective shown in % adds its months' Quality %.
  const q = { source: "entries", okQtyUom: "%", months: [{ month: 1, value: 90, qualityPct: 98 }, { month: 2, value: 80, qualityPct: 96 }] };
  assert.equal(yearBy(q, "avg"), 97);
});

test("the sheet's Average row: the average of the filled months, only the picked range's", () => {
  const m = (month, value) => ({ month, value });
  const pay = { source: "manual", unit: "Rs", rollup: "sum", months: [m(1, 100), m(4, 40), m(5, null), m(6, 80), m(9, 300)] };
  assert.equal(yearBy(pay, "avg"), 130); // the whole year: 100, 40, 80, 300
  assert.equal(yearBy(pay, "avg", 4, 6), 60); // Apr – Jun: 40 and 80, the blank May left out
  assert.equal(yearByText(pay, "avg", 4, 6), "₹ 60");
  assert.equal(yearByText(pay, "avg", 10, 12), "—"); // nothing filled in Oct – Dec
});
