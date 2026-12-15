// utils/kpiCarry.js: "Copy from last year" on the KPI page.
const test = require("node:test");
const assert = require("node:assert/strict");
const { planCarry } = require("./kpiCarry");

const last = [
  { _id: "o1", department: { _id: "d1" }, objective: "5S", year: 2025, source: "manual", unit: "%", direction: "up", rollup: "avg", target: { value: 90, uom: "%" }, baseline: { value: 70, uom: "%" }, owner: "Ravi", remarks: "audit", monthly: [{ month: 1, value: 80 }], targetPeriod: "Monthly" },
  { _id: "o2", department: "d1", objective: "No. of NCs", year: 2025, source: "manual", unit: "Nos.", direction: "down", rollup: "sum", target: { value: 2, uom: "Nos." } },
  { _id: "o3", department: "d2", objective: "OK Qty", year: 2025, source: "entries", unit: "Qty", processes: [{ _id: "p1" }, "p2"], target: { value: 5000, uom: "Qty" }, targetPeriod: "Yearly" },
  { _id: "o4", department: "d2", objective: "Old one", isActive: false },
];

test("copies last year's objectives with their target, unit and owner — never the figures", () => {
  const plan = planCarry(last, [], 2026);
  assert.equal(plan.length, 3);
  const s = plan.find((o) => o.objective === "5S");
  assert.equal(s.year, 2026);
  assert.equal(s.department, "d1");
  assert.deepEqual(s.target, { value: 90, uom: "%" });
  assert.deepEqual(s.baseline, { value: 70, uom: "%" });
  assert.equal(s.owner, "Ravi");
  assert.equal(s.rollup, "avg");
  assert.deepEqual(s.monthly, []);
  assert.deepEqual(s.uploadedMonths, []);
  const e = plan.find((o) => o.objective === "OK Qty");
  assert.deepEqual(e.processes, ["p1", "p2"]);
  assert.equal(e.targetPeriod, "Yearly");
  assert.ok(!plan.some((o) => o.objective === "Old one"), "an inactive objective is not copied");
});

test("skips what the new year already has (same department, any case) and keeps to the departments asked", () => {
  const plan = planCarry(last, [{ department: { _id: "d1" }, objective: "5s" }], 2026);
  assert.deepEqual(plan.map((o) => o.objective).sort(), ["No. of NCs", "OK Qty"]);
  const one = planCarry(last, [], 2026, { departments: new Set(["d2"]) });
  assert.deepEqual(one.map((o) => o.objective), ["OK Qty"]);
  // Same name in another department is a different objective.
  assert.equal(planCarry(last, [{ department: "d2", objective: "5S" }], 2026).length, 3);
  // A name twice in last year's list is copied once.
  assert.equal(planCarry([...last, { ...last[0], _id: "o5" }], [], 2026).length, 3);
});
