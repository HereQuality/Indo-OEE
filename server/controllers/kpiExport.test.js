// GET /kpi/objectives/export (2026-12-17): the KPI downloads keep the list's rules —
// a sensible kind / format, and only the departments this login sees.
const test = require("node:test");
const assert = require("node:assert/strict");
const Department = require("../models/Department");
const RoleMaster = require("../models/RoleMaster");
const OperatorRoles = require("../models/OperatorRoles");
const { exportObjectives } = require("./kpi.controller");

const D1 = "64b0c0ffee0000000000e001", D2 = "64b0c0ffee0000000000e002", ME = "64b0c0ffee0000000000f001";
const chain = (v) => { const c = { select: () => c, populate: () => c, sort: () => c, lean: async () => v, catch: () => c, then: (r, j) => Promise.resolve(v).then(r, j) }; return c; };
const call = async (query, user = { roleType: "SuperAdmin" }) => {
  const res = { statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; }, setHeader(k, v) { this.headers[k] = v; }, send(b) { this.body = b; return this; } };
  await exportObjectives({ user, query }, res);
  return res;
};

test("the download asks for a known file: sheet as xlsx, figures as xlsx or pdf", async () => {
  assert.equal((await call({ year: "26", kind: "sheet" })).payload.message, "Invalid year");
  assert.equal((await call({ year: "2026", kind: "chart" })).payload.message, "kind must be sheet or figures");
  assert.equal((await call({ year: "2026", kind: "sheet", department: D1, format: "pdf" })).payload.message, "The sheet downloads as xlsx");
  assert.equal((await call({ year: "2026", kind: "figures", format: "csv" })).payload.message, "format must be xlsx or pdf");
  const noDept = await call({ year: "2026", kind: "sheet" });
  assert.equal(noDept.statusCode, 400);
  assert.equal(noDept.payload.message, "Pick a department");
  assert.equal((await call({ year: "2026", kind: "sheet", department: "nope" })).payload.message, "Invalid department");
});

test("someone else's department can't be downloaded", async () => {
  RoleMaster.findById = () => chain({ roleName: "Clerk", roleCode: "clerk", isActive: true });
  OperatorRoles.findOne = () => chain({ fullAccess: false });
  Department.find = () => chain([]);
  const user = { _id: ME, roleType: "Operator", roleId: "r", departmentIds: [D1] };
  const res = await call({ year: "2026", kind: "sheet", department: D2 }, user);
  assert.equal(res.statusCode, 403);
  assert.equal(res.payload.message, "You don't have access to this department");
  assert.equal(res.body, undefined); // no file
  const fig = await call({ year: "2026", kind: "figures", format: "pdf", department: D2 }, user);
  assert.equal(fig.statusCode, 403);
});
