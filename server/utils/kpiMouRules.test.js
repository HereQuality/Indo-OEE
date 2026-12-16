// Each KPI MOU's rule (utils/kpiStandard.js mouProblem), the same as the website and app.
const test = require("node:test");
const assert = require("node:assert/strict");
const { mouProblem, cleanUnit, isUnit, defaultRollup } = require("./kpiStandard");

test("each MOU has its rule: % 0–100, Qty / Nos. whole, Rs / Ratio 2 decimals, Days ≤ 366", () => {
  assert.equal(mouProblem(null, "%"), null);
  assert.equal(mouProblem(100, "%"), null);
  assert.match(mouProblem(101, "%"), /over 100/);
  assert.match(mouProblem(2.5, "Nos."), /whole number/);
  assert.match(mouProblem(1.5, "Qty"), /whole number/);
  assert.equal(mouProblem(99.99, "Rs"), null);
  assert.match(mouProblem(1.234, "Ratio"), /2 decimals/);
  assert.match(mouProblem(367, "Days"), /366/);
  assert.match(mouProblem(2, "Yes/No"), /Yes\/No/);
  assert.match(mouProblem(-1, "Rs"), /0 or more/);
});

test("a custom MOU: up to 20 characters, any figure of 0 or more, the year adds up as a sum", () => {
  assert.equal(cleanUnit(" Kg "), "Kg");
  assert.equal(cleanUnit("Hours / Day"), "Hours / Day");
  assert.equal(cleanUnit("rs"), "Rs");
  assert.equal(cleanUnit("nos"), "Nos.");
  assert.equal(cleanUnit(""), null);
  assert.equal(cleanUnit("x".repeat(21)), null);
  assert.equal(cleanUnit("<b>"), null);
  assert.equal(isUnit("Kg"), true);
  assert.equal(isUnit(" Kg"), false);
  assert.equal(mouProblem(12.345, "Kg"), null);
  assert.match(mouProblem(-1, "Kg"), /0 or more/);
  assert.equal(defaultRollup("Kg"), "sum");
});
