// utils/kpiAuto.js: which typed KPI objectives take the software's own figure, and the figure.
const test = require("node:test");
const assert = require("node:assert/strict");
const { matchAuto, cloMonths, piecesMonths, oeeMonths } = require("./kpiAuto");
const { withMonths } = require("./kpiMonths");

const PROCESSES = ["CNC", "VMC", "SPM", "PRESS", "RIVET", "CONTACT", "TROBE", "SPRING FOR PINS", "AFTER POWDER COATING", "BEFORE POWDER COATING", "RUBBER", "PRINTING", "INJECTION MOULDING", "MODULAR FRAME DRILLING", "MODULAR FRAME ASSEMBLY", "EMBOSSING", "FINAL ASSEMBLY", "RAW CASTING"].map((processName, i) => ({ _id: `p${i}`, processName }));
const idOf = (name) => PROCESSES.find((p) => p.processName === name)._id;
const obj = (kpi, objective, unit, direction = "up") => ({ source: "manual", kpi, objective, unit, direction });
const match = (kpi, objective, unit, direction) => matchAuto(obj(kpi, objective, unit, direction), PROCESSES);

test("the company sheet's objectives that name a Company Level Objective figure, with its MOU, take it", () => {
  assert.equal(match("Sales Figure", "Total Sales of the Last Month", "Rs").key, "sales");
  assert.equal(match("Exp. Figures", "SALARY EXPENSE", "Rs", "down").key, "salary");
  assert.equal(match("Exp. Figures", "ELECTRICITY EXPENSE", "Rs", "down").key, "electricityBill");
  assert.equal(match("Customer Complaint", "To Reduce the Customer Complaint", "Nos.", "down").key, "customerComplaints");
  assert.equal(match("Customer Complaint", "To Register the Customer Complaint.", "Nos.").key, "customerComplaints");
  assert.equal(match("On-Time Delivery (OTD)", "To improve the On-Time Delivery (OTD)", "%").key, "onTimeDelivery");
  assert.equal(match("", "Sales", "Rs").key, "sales");
  assert.equal(match("", "Inventory Turnover ratio", "Ratio").key, "inventoryTurnover");
  assert.equal(match("", "Labour Productivity Ratio", "Ratio").key, "labourProductivity");
  assert.match(match("Sales Figure", "Total Sales of the Last Month", "Rs").label, /Company Level Objective › Total Sales$/);
  assert.match(match("", "Inventory Turnover ratio", "Ratio").label, /Sales × 12 ÷ Total Inventory/);
  // Order Booking left the company sheet (2026-12-17): such an objective stays typed.
  assert.equal(match("Order Booking", "To increase the Order Booking", "Rs"), null);
});

test("the same words with another MOU, or another figure, are left to be typed", () => {
  assert.equal(match("Salary Timeliness", "To Compliance the salary on timeliness", "%"), null);
  assert.equal(match("Sales Figure", "Total Sales of the Last Month", "Nos."), null); // not the same logic
  assert.equal(match("On-time Material Delivery to Production", "To issue the Materia to the Production customer complaints", "%"), null);
  assert.equal(match("Purchase Figure", "Total Purchase of the Last Month", "Rs"), null);
  assert.equal(match("Exp. Figures", "PF EXPENSE", "Rs", "down"), null);
  assert.equal(match("Exp. Figures", "Transport Expense", "Rs", "down"), null);
  assert.equal(match("Customer Satisfaction Score", "To conduct the customer satisfaction survey & increase the Score.", "%"), null);
  assert.equal(match("Delivery Info Accuracy", "To monitor & give timely delivery info Accuracy", "%"), null);
  assert.equal(match("QMS Audit Score", "To increase the QMS Audit Score", "%"), null);
  assert.equal(match("Incoming Quality Acceptance", "To reduce the Incoming Quality Acceptance (Proper insp.)", "%"), null);
  assert.equal(match("Sectional Productivity", "To increase sectional productivity", "%"), null);
  assert.equal(match("Sales Figure", "Total Sales of the Last Month", "Rs") && matchAuto({ ...obj("Sales Figure", "Total Sales of the Last Month", "Rs"), source: "entries" }, PROCESSES), null);
});

test("a rejection objective naming a process takes that process's Rejection %; rework and unnamed sections don't", () => {
  const printing = match("Rejection Printing (In %)", "To reduce Rejection -Connectors", "%", "down");
  assert.equal(printing.kind, "rejection");
  assert.deepEqual(printing.processIds, [idOf("PRINTING")]);
  assert.match(printing.label, /Rejection % of PRINTING/);
  assert.deepEqual(match("Rejection - Raw Casting (In %)", "To reduce rejection of Raw Casting", "%", "down").processIds, [idOf("RAW CASTING")]);
  assert.equal(match("Rework Printing (In %)", "To Decrease Rework - Connectors", "%", "down"), null);
  assert.equal(match("Connector Rejection (In %)", "To reduce Rejection -Connectors", "%", "down"), null);
  assert.equal(match("Rejection- Powder Coating (In %)", "To reduce rejection of Powder Coating Casting", "%", "down"), null); // BEFORE or AFTER? not named
  assert.equal(match("Rejection - Machining (In %)", "To reduce rejection of Machining Casting", "%", "down"), null);
  assert.equal(match("Rejection - Blanking (In %)", "To Reduce the Rejection in th Blanking", "%", "down"), null);
  assert.equal(match("Rejection/Incorrect Segregation", "To Reduce the Rejection/Incorrect Segregation", "%", "down"), null);
  assert.equal(match("Documentation Accuracy", "To increase timely report sharing (Press)", "%"), null);
  assert.equal(match("Rejection Printing (In %)", "To reduce Rejection -Connectors", "Nos.", "down"), null);
  // OEE / Quality % of named processes; "OEE (%)" alone names none.
  assert.deepEqual(match("OEE (%)", "OEE of CNC and VMC", "%").processIds.sort(), [idOf("CNC"), idOf("VMC")].sort());
  assert.equal(match("OEE (%)", "To increase the OEE", "%"), null);
  assert.equal(match("Quality %", "Final Assembly quality", "%").kind, "quality");
});

test("Company Level Objective months: the month's figure, labour productivity = sales ÷ salary, blank where not typed", () => {
  const docs = [
    { year: 2026, month: 1, values: { sales: 1000000, salary: 250000, customerComplaints: 3 } },
    { year: 2026, month: 3, values: { sales: 1234567.891, salary: 0 } },
    { year: 2025, month: 2, values: { sales: 999 } },
  ];
  const sales = cloMonths("sales", docs, 2026);
  assert.equal(sales.length, 12);
  assert.equal(sales[0], 1000000);
  assert.equal(sales[1], null); // Feb 2026 not typed (Feb 2025 doesn't count)
  assert.equal(sales[2], 1234567.89);
  assert.deepEqual(cloMonths("labourProductivity", docs, 2026).slice(0, 3), [4, null, null]);
  // Inventory Turnover = Sales × 12 ÷ (RM + FG + WIP), the company sheet's way.
  const stock = [{ year: 2026, month: 1, values: { sales: 22193000, rmValue: 20000000, fgValue: 7700000, wipValue: 17500000 } }];
  assert.equal(cloMonths("inventoryTurnover", stock, 2026)[0], 5.89);
  assert.equal(cloMonths("customerComplaints", docs, 2026)[0], 3);
});

test("Rejection % / Quality % by month: pooled over the processes, blank where nothing was made", () => {
  const byProcess = new Map([
    ["a", { ok: [90, 0, 0, ...Array(9).fill(0)], rejected: [10, 0, 0, ...Array(9).fill(0)] }],
    ["b", { ok: [50, 30, 0, ...Array(9).fill(0)], rejected: [50, 0, 0, ...Array(9).fill(0)] }],
  ]);
  const rej = piecesMonths("rejection", ["a", "b"], byProcess);
  assert.equal(rej[0], 30); // 60 rejected of 200
  assert.equal(rej[1], 0);
  assert.equal(rej[2], null);
  assert.equal(piecesMonths("quality", ["a"], byProcess)[0], 90);
});

test("OEE by month: the dashboard's figure of the processes' entries, as a %", () => {
  const rows = [
    { processId: "a", date: "2026-01-05" },
    { processId: "a", date: "2026-01-06" },
    { processId: "z", date: "2026-01-06" },
    { processId: "a", date: "2026-03-01" },
  ];
  const seen = [];
  const figuresOf = (g) => { seen.push(g.length); return { oee: g.length === 2 ? 0.8567 : null }; };
  const months = oeeMonths(["a"], rows, figuresOf);
  assert.equal(months[0], 85.67);
  assert.equal(months[1], null);
  assert.equal(months[2], null); // no figure that month
  assert.deepEqual(seen, [2, 1]); // process z left out
});

test("a typed month keeps its figure; an untyped month takes the software's, then Excel's", () => {
  const o = {
    ...obj("Sales Figure", "Total Sales of the Last Month", "Rs"),
    rollup: "sum",
    target: { value: 100, uom: "Rs" },
    monthly: [{ month: 1, value: 50 }],
    uploadedMonths: [{ month: 2, okQty: 7 }, { month: 3, okQty: 9 }],
    auto: { kind: "clo", key: "sales", label: "Company Level Objective › Sales", months: [80, 120, null, ...Array(9).fill(null)] },
  };
  const out = withMonths(o, new Map());
  assert.deepEqual(out.months.slice(0, 4).map((m) => [m.value, m.source]), [[50, "manual"], [120, "auto"], [9, "excel"], [null, null]]);
  assert.equal(out.months[1].pctOfTarget, 120);
  assert.equal(out.yearValue, 179);
  assert.deepEqual(out.auto, { kind: "clo", key: "sales", label: "Company Level Objective › Sales" }); // months stay on the server
  assert.equal(withMonths({ ...o, auto: undefined }, new Map()).auto, null);
});
