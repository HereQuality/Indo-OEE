import test from "node:test";
import assert from "node:assert/strict";
import { cellProblem, cellValue, defaultGraphPick, dirtyCells, filterObjectives, groupByDepartment, latestMonth, latestText, serverCellText, sheetRows, statusCounts, yearText } from "./kpiDashboard.js";
import { fmtValue, targetText, unitOf } from "./kpi.js";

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

test("the Graph draws every line when there are few, else the first six with figures", () => {
  assert.deepEqual(defaultGraphPick([manual, grievances, entries]), ["a", "b", "c"]);
  const many = Array.from({ length: 20 }, (_, i) => ({ ...grievances, _id: `g${i}`, monthsWithData: i % 3 === 0 ? 1 : 0 }));
  assert.deepEqual(defaultGraphPick(many), ["g0", "g3", "g6", "g9", "g12", "g15"]);
  assert.deepEqual(defaultGraphPick(many, 2), ["g0", "g3"]);
  const none = many.map((o) => ({ ...o, monthsWithData: 0 }));
  assert.deepEqual(defaultGraphPick(none, 3), ["g0", "g1", "g2"]);
  const few = many.slice(0, 8).map((o, i) => ({ ...o, monthsWithData: i === 2 ? 4 : 0 }));
  assert.deepEqual(defaultGraphPick(few), ["g2", "g0", "g1", "g3", "g4", "g5"]);
});
