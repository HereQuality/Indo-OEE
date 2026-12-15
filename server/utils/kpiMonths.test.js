// utils/kpiMonths.js: a KPI objective's year — entries (OK Qty) and manual (typed) objectives.
const test = require("node:test");
const assert = require("node:assert/strict");
const { manualAchievement, statusOf, rollupOf, withMonths, summarizeDepartments } = require("./kpiMonths");

const byProcess = new Map([["p1", { ok: [100, 0, 50, 0, 0, 0, 0, 0, 0, 0, 0, 0], rejected: [0, 0, 50, 0, 0, 0, 0, 0, 0, 0, 0, 0] }]]);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("manual achievement: higher is better divides by the target; lower is better is 100 at or under it, else target ÷ figure", () => {
  close(manualAchievement(95, { value: 100 }, "up"), 95);
  close(manualAchievement(120, { value: 100 }, "up"), 120);
  assert.equal(manualAchievement(5, { value: 0 }, "up"), null); // nothing to divide by
  close(manualAchievement(3, { value: 5 }, "down"), 100);
  close(manualAchievement(5, { value: 5 }, "down"), 100);
  close(manualAchievement(10, { value: 5 }, "down"), 50);
  close(manualAchievement(0, { value: 0 }, "down"), 100); // "no grievances" against a target of none
  close(manualAchievement(2, { value: 0 }, "down"), 0);
  assert.equal(manualAchievement(null, { value: 5 }, "down"), null);
  assert.equal(manualAchievement(7, { value: null }, "up"), null); // a tracked figure with no target
  assert.equal(statusOf(100), "On track");
  assert.equal(statusOf(80), "Near");
  assert.equal(statusOf(79.9), "Behind");
  assert.equal(statusOf(null), null);
});

test("rollup: a sum or an average over the months that have a figure", () => {
  assert.equal(rollupOf([null, 2, null, 4], "sum"), 6);
  assert.equal(rollupOf([null, 2, null, 4], "avg"), 3);
  assert.equal(rollupOf([null, null], "avg"), null);
});

test("a manual objective's months come from the typed figures (Excel fills the gaps); a typed 0 counts as data", () => {
  const o = withMonths({
    source: "manual", unit: "Nos.", direction: "down", rollup: "sum", targetPeriod: "Monthly",
    target: { value: 2, uom: "Nos." },
    monthly: [{ month: 1, value: 0 }, { month: 2, value: 5 }],
    uploadedMonths: [{ month: 2, okQty: 99 }, { month: 3, okQty: 1 }],
  }, byProcess);
  assert.equal(o.months[0].value, 0);
  assert.equal(o.months[0].source, "manual");
  assert.equal(o.months[0].status, "On track"); // 0 grievances ≤ 2
  assert.equal(o.months[1].value, 5); // typed beats uploaded
  close(o.months[1].pctOfTarget, 40);
  assert.equal(o.months[1].status, "Behind");
  assert.equal(o.months[2].value, 1);
  assert.equal(o.months[2].source, "excel");
  assert.equal(o.months[3].value, null);
  assert.equal(o.months[3].status, null);
  assert.equal(o.monthsWithData, 3);
  assert.equal(o.yearValue, 6); // 0 + 5 + 1
  close(o.yearPct, (100 + 40 + 100) / 3);
  assert.equal(o.yearStatus, "Near");
  assert.deepEqual(o.processes, []);
});

test("a manual % objective averages over the year; a Yearly target compares the year so far", () => {
  const o = withMonths({
    source: "manual", unit: "%", direction: "up", rollup: "avg", targetPeriod: "Yearly",
    target: { value: 80, uom: "%" },
    monthly: [{ month: 1, value: 60 }, { month: 2, value: 100 }],
  }, byProcess);
  close(o.months[0].cumulative, 60);
  close(o.months[0].pctOfTarget, 75);
  close(o.months[1].cumulative, 80);
  close(o.months[1].pctOfTarget, 100);
  close(o.yearValue, 80);
  close(o.yearPct, 100);
  assert.equal(o.yearStatus, "On track");
});

test("a manual objective with no target is tracked only — figures, no achievement, no status", () => {
  const o = withMonths({ source: "manual", unit: "Rs", direction: "up", rollup: "sum", target: { value: null, uom: "Rs" }, monthly: [{ month: 5, value: 1200 }] }, byProcess);
  assert.equal(o.months[4].value, 1200);
  assert.equal(o.months[4].pctOfTarget, null);
  assert.equal(o.months[4].status, null);
  assert.equal(o.yearValue, 1200);
  assert.equal(o.yearPct, null);
  assert.equal(o.yearStatus, null);
});

test("an entries objective still sums OK Qty from the processes, with Quality % against a % target", () => {
  const o = withMonths({ source: "entries", processes: ["p1"], target: { value: 60, uom: "%" }, targetPeriod: "Monthly", uploadedMonths: [{ month: 2, okQty: 10 }] }, byProcess);
  assert.equal(o.source, "entries");
  assert.equal(o.months[0].okQty, 100);
  assert.equal(o.months[0].value, 100);
  close(o.months[0].qualityPct, 100);
  assert.equal(o.months[0].status, "On track");
  assert.equal(o.months[1].source, "excel");
  assert.equal(o.months[1].qualityPct, null);
  close(o.months[2].qualityPct, 50);
  close(o.months[2].pctOfTarget, (50 / 60) * 100);
  assert.equal(o.months[2].status, "Near");
  assert.equal(o.yearOkQty, 160);
  assert.equal(o.yearValue, 160);
  // An objective with no source at all is an entries one (older records).
  assert.equal(withMonths({ processes: ["p1"], target: { value: 1, uom: "Qty" } }, byProcess).source, "entries");
});

test("department lines: OK Qty adds up the entries objectives only; no-data objectives are counted", () => {
  const d = { _id: "d1", departmentName: "HR" };
  const list = [
    withMonths({ department: "d1", source: "entries", processes: ["p1"], target: { value: 100, uom: "Qty" } }, byProcess),
    withMonths({ department: "d1", source: "manual", unit: "%", rollup: "avg", target: { value: 90, uom: "%" }, monthly: [{ month: 1, value: 45 }] }, byProcess),
    withMonths({ department: "d1", source: "manual", unit: "Nos.", target: { value: 1, uom: "Nos." }, monthly: [] }, byProcess),
  ];
  const [line] = summarizeDepartments(list, [d]);
  assert.equal(line.objectives, 3);
  assert.equal(line.okQty, 150);
  assert.equal(line.noData, 1);
  assert.equal(line.behind, 2);
  assert.ok(line.avgPct !== null);
});
