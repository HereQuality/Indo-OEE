// The Company Level Objective sheet's saves (2026-12-17): the Save of many
// months at once, the old one-month save the app before 1.0.13 still uses, and
// the upload's month cell carrying its year ("Apr-22", the company sheet's),
// and a figure's pencil: its MOU (the KPI sheet's list or a typed one) sets the
// rule its figures are checked by.
const test = require("node:test");
const assert = require("node:assert/strict");
const CompanyMonthly = require("../models/CompanyMonthly");
const CompanyHistory = require("../models/CompanyHistory");
const CompanyFigureUnit = require("../models/CompanyFigureUnit");
const AuditLog = require("../models/AuditLog");
const { saveCompanyFigures, saveCompanyMonthly, importCompanyHistory, saveCompanyFigureUnit } = require("./kpi.controller");

const lean = (v) => ({ lean: async () => v });
const writes = [];
CompanyMonthly.findOne = () => lean(null);
CompanyMonthly.findOneAndUpdate = async (filter, update) => { writes.push({ filter, update }); return { _id: "x", toObject: () => ({ values: {} }) }; };
CompanyHistory.findOneAndUpdate = async () => ({});
AuditLog.create = async () => ({});
AuditLog.insertMany = async () => [];
// The figures whose MOU was changed, and the saved months a new MOU is checked against.
let changedUnits = [];
let savedMonths = [];
const unitWrites = [];
CompanyFigureUnit.find = () => ({ select: () => lean(changedUnits) });
CompanyFigureUnit.findOne = () => lean(null);
CompanyFigureUnit.deleteOne = async (filter) => { unitWrites.push({ delete: filter }); return {}; };
CompanyFigureUnit.findOneAndUpdate = async (filter, update) => { unitWrites.push({ filter, update }); return {}; };
CompanyMonthly.find = () => ({ select: () => ({ sort: () => lean(savedMonths) }) });

const call = async (fn, body, params = {}) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; } };
  await fn({ user: { roleType: "SuperAdmin", name: "hqepl" }, body, params }, res);
  return res;
};

test("the sheet's Save writes only the changed figures of each month; a blank clears one", async () => {
  writes.length = 0;
  const res = await call(saveCompanyFigures, { year: 2026, months: [{ month: 4, values: { sales: 22193000, rmValue: "" } }, { month: "5", values: { onTimeDelivery: 92.3 } }] });
  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.message, "3 figures saved");
  assert.deepEqual(writes.map((w) => w.filter), [{ year: 2026, month: 4 }, { year: 2026, month: 5 }]);
  assert.deepEqual(Object.keys(writes[0].update.$set).filter((k) => k.startsWith("values.")).sort(), ["values.rmValue", "values.sales"]);
  assert.equal(writes[0].update.$set["values.rmValue"], null);
  assert.equal(writes[1].update.$set["values.onTimeDelivery"], 92.3);
});

test("nothing is written when any cell is wrong", async () => {
  writes.length = 0;
  const bad = await call(saveCompanyFigures, { year: 2026, months: [{ month: 4, values: { sales: 100 } }, { month: 5, values: { onTimeDelivery: 120 } }] });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.payload.message, "May 2026: On Time Delivery can't be over 100%");
  const neg = await call(saveCompanyFigures, { year: 2026, months: [{ month: 4, values: { salary: -1 } }] });
  assert.equal(neg.payload.message, 'Apr 2026: Total Salary "-1" is not a number of 0 or more');
  assert.equal((await call(saveCompanyFigures, { year: 2026, months: [] })).payload.message, "No figure to save");
  assert.equal((await call(saveCompanyFigures, { year: 2026, months: [{ month: 13, values: { sales: 1 } }] })).payload.message, 'Month "13" is not valid');
  // Worked-out figures are never stored.
  assert.equal((await call(saveCompanyFigures, { year: 2026, months: [{ month: 4, values: { totalInventory: 5 } }] })).payload.message, "No figure to save");
  assert.equal(writes.length, 0);
});

test("the old one-month save keeps Target Sales / Order Booking and leaves figures it didn't send", async () => {
  writes.length = 0;
  const res = await call(saveCompanyMonthly, { year: 2026, month: 4, values: { sales: "5000000", targetSales: "6000000", orderBooking: "" } });
  assert.equal(res.statusCode, 200);
  const set = writes[0].update.$set;
  assert.equal(set["values.sales"], 5000000);
  assert.equal(set["values.targetSales"], 6000000);
  assert.equal(set["values.orderBooking"], null);
  assert.equal("values.rmValue" in set, false);
});

test("an upload row's Month can carry its year, the company sheet's way", async () => {
  writes.length = 0;
  const res = await call(importCompanyHistory, { rows: [
    { row: 2, month: "Apr-22", rmValue: "20000000", sales: "22193000" },
    { row: 3, month: "May 2023", onTimeDelivery: "92.3" },
    { row: 4, month: "2024-06", customerComplaints: "0" },
    { row: 5, month: "Jun", salary: "100" },
    { row: 6, year: "2025", month: "Jul", salary: "100" },
  ] });
  assert.equal(res.payload.data.imported, 4);
  assert.deepEqual(res.payload.data.errors, [{ row: 5, message: 'Month "Jun" needs its year, like Apr-22' }]);
  assert.deepEqual(writes.map((w) => w.filter), [{ year: 2022, month: 4 }, { year: 2023, month: 5 }, { year: 2024, month: 6 }, { year: 2025, month: 7 }]);
});

test("each figure is checked by its MOU: the sheet's own, or the one its pencil set", async () => {
  writes.length = 0;
  changedUnits = [];
  // Complaints are Nos. — whole; money in Lakhs (a typed MOU) takes any decimals.
  assert.equal((await call(saveCompanyFigures, { year: 2026, months: [{ month: 1, values: { customerComplaints: 1.5 } }] })).payload.message, "Jan 2026: Customer Complaints is Nos. — a whole number, no decimals");
  assert.equal((await call(saveCompanyFigures, { year: 2026, months: [{ month: 1, values: { rmValue: 1234567 } }] })).statusCode, 200);
  // On Time Delivery changed to Nos.: 120 is fine, 92.5 is not; Sales changed to Rs: up to 2 decimals (of the Lakhs typed).
  changedUnits = [{ key: "onTimeDelivery", unit: "Nos." }, { key: "sales", unit: "Rs" }];
  assert.equal((await call(saveCompanyFigures, { year: 2026, months: [{ month: 2, values: { onTimeDelivery: 120 } }] })).statusCode, 200);
  assert.equal((await call(saveCompanyFigures, { year: 2026, months: [{ month: 2, values: { onTimeDelivery: 92.5 } }] })).payload.message, "Feb 2026: On Time Delivery is Nos. — a whole number, no decimals");
  assert.equal((await call(saveCompanyFigures, { year: 2026, months: [{ month: 2, values: { sales: 22193001.5 } }] })).payload.message, "Feb 2026: Total Sales takes up to 2 decimals in Rs");
  changedUnits = [];
});

test("a figure's pencil: the MOU from the KPI list or typed; refused while a saved month breaks it", async () => {
  unitWrites.length = 0;
  assert.equal((await call(saveCompanyFigureUnit, { unit: "%" }, { key: "nope" })).statusCode, 404);
  assert.equal((await call(saveCompanyFigureUnit, { unit: "" }, { key: "sales" })).statusCode, 400);
  // A saved On Time Delivery of 92.3 can't become Nos.
  savedMonths = [{ year: 2023, month: 5, values: { onTimeDelivery: 92.3 } }];
  const refused = await call(saveCompanyFigureUnit, { unit: "nos" }, { key: "onTimeDelivery" });
  assert.equal(refused.statusCode, 400);
  assert.equal(refused.payload.message, "Can't change the MOU to Nos.: On Time Delivery of May 2023 is 92.3, and in Nos. it is Nos. — a whole number, no decimals. Change or clear that figure first.");
  // Money is checked as typed (Lakhs): 221.93 is no Yes/No.
  savedMonths = [{ year: 2022, month: 4, values: { sales: 22193000 } }];
  assert.match((await call(saveCompanyFigureUnit, { unit: "Yes/No" }, { key: "sales" })).payload.message, /^Can't change the MOU to Yes\/No: Total Sales of Apr 2022 is 221.93, and in Yes\/No it is Yes\/No — 1 for Yes or 0 for No/);
  assert.equal(unitWrites.length, 0);
  // Fine: a standard one ("rs" → "Rs"), a typed one, and back to the sheet's own (nothing kept).
  savedMonths = [];
  const rs = await call(saveCompanyFigureUnit, { unit: "rs" }, { key: "sales" });
  assert.deepEqual(rs.payload.data, { key: "sales", unit: "Rs" });
  assert.equal((await call(saveCompanyFigureUnit, { unit: "Times" }, { key: "inventoryTurnover" })).payload.message, "Inventory Turnover: MOU is Times");
  await call(saveCompanyFigureUnit, { unit: "Rs. (Lakhs)" }, { key: "sales" });
  assert.deepEqual(unitWrites.map((w) => w.delete || w.update.unit), ["Rs", "Times", { key: "sales" }]);
});
