// utils/kpiStandard.js: the KPI sheet's departments and objectives, and what "Load standard" adds.
const test = require("node:test");
const assert = require("node:assert/strict");
const { STANDARD, UNITS, defaultRollup, standardDepartments, standardObjectives, planStandard } = require("./kpiStandard");

test("the set is the sheet's ten tabs, every objective with a unit the model accepts and no name twice in a department", () => {
  assert.deepEqual(standardDepartments(), ["HR", "PRODUCTION CASTING", "PURCHASE", "QC", "STORE", "ACCOUNT", "SALES", "PRODUCTION CONNECTORS", "ENGINEERING DEVISION", "SCM"]);
  for (const d of STANDARD) {
    const names = d.objectives.map((o) => o.objective.toLowerCase());
    assert.equal(new Set(names).size, names.length, `${d.department} repeats an objective`);
    for (const o of d.objectives) {
      assert.ok(UNITS.includes(o.unit), `${d.department} › ${o.objective}: unit ${o.unit}`);
      assert.ok(["up", "down"].includes(o.direction));
      assert.ok(o.objective.length <= 200);
    }
  }
  assert.equal(standardObjectives("hr").length, 7);
  assert.equal(standardObjectives("Nope").length, 0);
  // Every objective comes with its rollup filled in.
  assert.ok(standardObjectives("STORE").every((o) => ["sum", "avg"].includes(o.rollup)));
  assert.equal(defaultRollup("%"), "avg");
  assert.equal(defaultRollup("Nos."), "sum");
  assert.equal(defaultRollup("Yes/No"), "avg");
});

test("the plan adds only what is missing: departments by name (any case), objectives by department + name", () => {
  const departments = [{ _id: "d-hr", departmentName: "Hr" }, { _id: "d-qc", departmentName: "QC" }];
  const existing = [{ department: "d-hr", objective: "5s" }, { department: { _id: "d-qc" }, objective: "Calibration compliance" }];
  const plan = planStandard(departments, existing);
  assert.equal(plan.departments.length, 8);
  assert.ok(!plan.departments.includes("HR") && !plan.departments.includes("QC"));
  const total = STANDARD.reduce((a, d) => a + d.objectives.length, 0);
  assert.equal(plan.objectives.length, total - 2);
  const hr = plan.objectives.filter((o) => o.department === "HR");
  assert.equal(hr.length, 6);
  assert.ok(hr.every((o) => o.departmentId === "d-hr"));
  assert.ok(plan.objectives.filter((o) => o.department === "SCM").every((o) => o.departmentId === null));

  // One department only: nothing is made for the others, and no department is created.
  const one = planStandard(departments, existing, { onlyDepartment: "d-qc" });
  assert.deepEqual(one.departments, []);
  assert.equal(one.objectives.length, 12);
  assert.ok(one.objectives.every((o) => o.department === "QC"));
  assert.deepEqual(planStandard(departments, existing, { onlyDepartment: "d-unknown" }), { departments: [], objectives: [] });
});
