// utils/companyMetrics.js: the Company Level Objective sheet's 12 figures — 8
// typed, 4 worked out the company sheet's way — by month and for the year.
const test = require("node:test");
const assert = require("node:assert/strict");
const { FIGURES, METRIC_KEYS, STORED_KEYS, LAKH, summarizeMetrics, monthsWithFigures, aggregate, derivedFor, financialYearOf, financialYearLabel, yearlyAverages, YEARLY_FROM } = require("./companyMetrics");

const L = (lakhs) => lakhs * LAKH;
const docs = [
  // Apr-22 of the company sheet, in rupees.
  { year: 2026, month: 1, values: { rmValue: L(200), fgValue: L(77), wipValue: L(175), sales: L(221.93), salary: L(18.75), electricityBill: L(1.47), onTimeDelivery: 90, customerComplaints: 3 } },
  { year: 2026, month: 2, values: { sales: L(300), salary: L(20), onTimeDelivery: 80, targetSales: L(310), inventoryTurnover: 99 } },
  { year: 2026, month: 3, values: { customerComplaints: 1 } },
  { year: 2025, month: 12, values: { sales: L(50), salary: L(5) } },
];

test("the sheet's 12 columns in its order; 8 typed, 4 worked out; old figures stay storable", () => {
  assert.deepEqual(FIGURES.map((f) => f.label), [
    "RM Rs. (Lakhs)", "FG Rs. (Lakhs)", "WIP (semi finished) Rs. (Lakhs)", "Total Inventory Rs. (Lakhs)", "Total Sales Rs. (Lakhs)", "Inventory Turnover (Ratio)",
    "Total Salary Rs. (Lakhs)", "Labour Productivity (Total Salary) Ratio", "Electricity Bill Rs. (Lakhs)", "Electricity Performance Ratio", "On Time Delivery (%)", "Customer Complaints (Nos.)",
  ]);
  assert.deepEqual(METRIC_KEYS, ["rmValue", "fgValue", "wipValue", "sales", "salary", "electricityBill", "onTimeDelivery", "customerComplaints"]);
  assert.deepEqual(FIGURES.filter((f) => f.derived).map((f) => f.key), ["totalInventory", "inventoryTurnover", "labourProductivity", "electricityPerformance"]);
  for (const k of ["targetSales", "orderBooking", "inventoryTurnover"]) assert.ok(STORED_KEYS.includes(k), k);
});

test("worked out like the company sheet: Apr-22 gives 452, 5.9, 11.84, 151.0", () => {
  const d = derivedFor(docs[0].values);
  assert.equal(d.totalInventory, L(452));
  assert.equal(d.inventoryTurnover.toFixed(1), "5.9");
  assert.equal(d.labourProductivity.toFixed(2), "11.84");
  assert.equal(d.electricityPerformance.toFixed(1), "151.0");
  // A blank stock value counts as 0 in the total; a ratio needs sales and a divisor above 0.
  assert.equal(derivedFor({ rmValue: 10 }).totalInventory, 10);
  assert.deepEqual(derivedFor({}), { totalInventory: null, inventoryTurnover: null, labourProductivity: null, electricityPerformance: null });
  assert.equal(derivedFor({ sales: 5, salary: 0, electricityBill: 0 }).labourProductivity, null);
  assert.equal(derivedFor({ sales: 5, electricityBill: 0 }).electricityPerformance, null);
});

test("the Year: money and complaints add up; stock values, %, ratios average the filled months", () => {
  const m = summarizeMetrics(docs, 2026);
  assert.equal(Math.round(m.sales.year), 52193000);
  assert.equal(m.sales.prevYear, L(50));
  assert.equal(m.sales.monthsWithData, 2);
  assert.deepEqual(m.sales.months.slice(0, 4), [L(221.93), L(300), null, null]);
  assert.equal(m.onTimeDelivery.year, 85);
  assert.equal(m.customerComplaints.year, 4);
  assert.equal(m.rmValue.year, L(200));
  assert.equal(m.totalInventory.months[0], L(452));
  assert.equal(m.electricityBill.prevYear, null);
  // Labour productivity: (11.84 + 15) / 2.
  assert.equal(m.labourProductivity.months[1], 15);
  assert.equal(m.labourProductivity.year.toFixed(2), ((221.93 / 18.75 + 15) / 2).toFixed(2));
  assert.equal(m.labourProductivity.prevYear, 10);
  // Inventory Turnover is worked out — a typed one from the old board is ignored.
  assert.equal(m.inventoryTurnover.months[1], null);
  // The app before 1.0.13 still reads Target Sales.
  assert.equal(m.targetSales.year, L(310));
});

test("a month counts as having figures when a typed figure is set; aggregate of nothing is null", () => {
  assert.deepEqual(monthsWithFigures(docs, 2026).slice(0, 4), [true, true, true, false]);
  assert.deepEqual(monthsWithFigures([{ year: 2026, month: 1, values: { orderBooking: 5 } }], 2026)[0], false);
  assert.equal(aggregate("sum", [null, undefined]), null);
  assert.equal(aggregate("avg", [2, null, 4]), 3);
});

test("the Yearly tab: a row per April–March year, oldest first, labelled like the sheet", () => {
  assert.equal(financialYearOf(2023, 3), 2022);
  assert.equal(financialYearOf(2023, 4), 2023);
  assert.equal(financialYearLabel(2022), "Avg 22-23");
  assert.equal(financialYearLabel(2099), "Avg 99-00");
  assert.equal(financialYearLabel(2005), "Avg 05-06");
  const rows = yearlyAverages([
    { year: 2023, month: 4, values: { sales: L(400) } },
    { year: 2022, month: 4, values: { sales: L(100), salary: L(10) } },
    { year: 2023, month: 3, values: { sales: L(300), salary: L(20) } },
    // A month with nothing typed (only an old board's figure) isn't a row's month.
    { year: 2024, month: 5, values: { orderBooking: L(9), sales: null } },
  ]);
  assert.deepEqual(rows.map((r) => [r.fy, r.label, r.months]), [[2022, "Avg 22-23", 2], [2023, "Avg 23-24", 1]]);
  assert.deepEqual(yearlyAverages([]), []);
  assert.deepEqual(yearlyAverages(undefined), []);
});

test("the Yearly tab is there before anything is saved: every year from Avg 22-23 to this one, empty ones too", () => {
  assert.equal(YEARLY_FROM, 2022);
  const empty = yearlyAverages([], { from: 2022, to: 2026 });
  assert.deepEqual(empty.map((r) => [r.label, r.months]), [["Avg 22-23", 0], ["Avg 23-24", 0], ["Avg 24-25", 0], ["Avg 25-26", 0], ["Avg 26-27", 0]]);
  assert.ok(empty.every((r) => FIGURES.every((f) => r.values[f.key] === null)));
  // A year with figures keeps them; one outside the span still shows, in order.
  const rows = yearlyAverages([{ year: 2024, month: 6, values: { sales: L(50) } }, { year: 2021, month: 1, values: { onTimeDelivery: 90 } }], { from: 2022, to: 2024 });
  assert.deepEqual(rows.map((r) => [r.fy, r.months]), [[2020, 1], [2022, 0], [2023, 0], [2024, 1]]);
  assert.equal(rows[3].values.sales, L(50));
  // Without a span, only the years with figures.
  assert.deepEqual(yearlyAverages([{ year: 2024, month: 6, values: { sales: L(50) } }]).map((r) => r.fy), [2024]);
});

test("the Yearly tab: each figure the average of the months that have it; the Auto ones month by month", () => {
  const [y] = yearlyAverages([
    { year: 2022, month: 4, values: { rmValue: L(200), fgValue: L(77), wipValue: L(175), sales: L(221.93), salary: L(18.75), electricityBill: L(1.47), onTimeDelivery: 90, customerComplaints: 3 } },
    { year: 2022, month: 5, values: { rmValue: L(300), sales: L(300), salary: L(20), onTimeDelivery: 80 } },
    { year: 2023, month: 1, values: { customerComplaints: 2 } },
  ]);
  assert.equal(y.months, 3);
  // Sales is the average month, like the sheet's "Avg" — not the year's total.
  assert.equal(Math.round(y.values.sales), Math.round(L((221.93 + 300) / 2)));
  assert.equal(y.values.rmValue, L(250));
  assert.equal(y.values.fgValue, L(77));
  assert.equal(y.values.onTimeDelivery, 85);
  assert.equal(y.values.customerComplaints, 2.5);
  assert.equal(y.values.electricityBill, L(1.47));
  // Total Inventory: (452 + 300) / 2; Labour Productivity: (11.84 + 15) / 2 — not average sales ÷ average salary.
  assert.equal(y.values.totalInventory, L(376));
  assert.equal(y.values.labourProductivity.toFixed(4), ((221.93 / 18.75 + 15) / 2).toFixed(4));
  assert.equal(y.values.inventoryTurnover.toFixed(4), (((221.93 * 12) / 452 + (300 * 12) / 300) / 2).toFixed(4));
  assert.equal(y.values.electricityPerformance.toFixed(4), (221.93 / 1.47).toFixed(4));
  assert.deepEqual(Object.keys(y.values), FIGURES.map((f) => f.key));
});
