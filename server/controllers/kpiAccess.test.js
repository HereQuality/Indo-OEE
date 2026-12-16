// KPI › Who can see / Who can edit (2026-12-16): Super Admin / Full access see every
// department; anyone else sees the departments on their Employee record plus
// those that ticked them in Who can see. Only admins may change the list.
const test = require("node:test");
const assert = require("node:assert/strict");
const Department = require("../models/Department");
const RoleMaster = require("../models/RoleMaster");
const OperatorRoles = require("../models/OperatorRoles");
const { departmentScope, getDepartmentAccess, saveDepartmentAccess, hideDepartment, deleteObjective } = require("./kpi.controller");
const KpiObjective = require("../models/KpiObjective");

const D1 = "64b0c0ffee0000000000e001", D2 = "64b0c0ffee0000000000e002", D3 = "64b0c0ffee0000000000e003", ME = "64b0c0ffee0000000000f001";
const chain = (v) => { const c = { select: () => c, populate: () => c, sort: () => c, lean: async () => v, catch: () => c, then: (r, j) => Promise.resolve(v).then(r, j) }; return c; };
const call = async (fn, req) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; } };
  await fn(req, res);
  return res;
};
const notAdmin = () => {
  RoleMaster.findById = () => chain({ roleName: "Clerk", roleCode: "clerk", isActive: true });
  OperatorRoles.findOne = () => chain({ fullAccess: false });
};

test("a login sees its own departments plus the ones that ticked it, not the rest", async () => {
  notAdmin();
  let asked;
  Department.find = (q) => { asked = q; return chain([{ _id: D2 }]); };
  const scope = await departmentScope({ user: { _id: ME, roleType: "Operator", roleId: "r", departmentIds: [D1] } });
  assert.deepEqual(asked.$or.map((o) => String(Object.values(o)[0])), [ME, ME]); // picked to see, or to edit
  assert.deepEqual(asked.$or.map((o) => Object.keys(o)[0]), ["kpiViewerIds", "kpiEditorIds"]);
  assert.deepEqual([...scope].sort(), [D1, D2]);
  // Editing: only the Employee-record departments plus those that picked it in Who can edit.
  Department.find = (q) => { asked = q; return chain([{ _id: D3 }]); };
  const edit = await departmentScope({ user: { _id: ME, roleType: "Operator", roleId: "r", departmentIds: [D1] } }, { edit: true });
  assert.equal(String(asked.kpiEditorIds), ME);
  assert.equal(asked.kpiViewerIds, undefined);
  assert.deepEqual([...edit].sort(), [D1, D3]);
  assert.equal(scope.has(D3), false);
  // Super Admin: every department (null scope), no lookup needed.
  assert.equal(await departmentScope({ user: { roleType: "SuperAdmin" } }), null);
  // Full access role: every department too.
  OperatorRoles.findOne = () => chain({ fullAccess: true });
  assert.equal(await departmentScope({ user: { _id: ME, roleType: "Operator", roleId: "r2" } }), null);
});

test("only Super Admin / Full access may read or change who can see", async () => {
  notAdmin();
  const user = { _id: ME, roleType: "Operator", roleId: "r", departmentIds: [D1] };
  assert.equal((await call(getDepartmentAccess, { user, params: { id: D1 } })).statusCode, 403);
  assert.equal((await call(saveDepartmentAccess, { user, params: { id: D1 }, body: { operatorIds: [] } })).statusCode, 403);
  const bad = await call(saveDepartmentAccess, { user: { roleType: "SuperAdmin" }, params: { id: D1 }, body: { operatorIds: ["nope"] } });
  assert.equal(bad.statusCode, 400);
  const badEdit = await call(saveDepartmentAccess, { user: { roleType: "SuperAdmin" }, params: { id: D1 }, body: { viewerIds: [], editorIds: "x" } });
  assert.equal(badEdit.statusCode, 400);
});

test("Delete Department / Delete objective take it off this login's page only", async () => {
  require("../models/AuditLog").create = async (row) => row;
  const update = {};
  Department.findOneAndUpdate = (q, u) => { update.dept = { q, u }; return chain({ _id: D1, departmentName: "STORE" }); };
  const res = await call(hideDepartment, { user: { _id: ME, roleType: "SuperAdmin" }, params: { id: D1 } });
  assert.equal(res.statusCode, 200);
  assert.equal(String(update.dept.u.$addToSet.kpiHiddenFor), ME); // only this login's id is added
  assert.equal(update.dept.u.$set, undefined); // nothing else changes (not deactivated)
  KpiObjective.findById = async () => ({ _id: "64b0c0ffee0000000000a001", objective: "5S", department: D1, deleteOne: () => { throw new Error("must not erase"); } });
  KpiObjective.updateOne = async (q, u) => { update.obj = u; };
  const del = await call(deleteObjective, { user: { _id: ME, roleType: "SuperAdmin" }, params: { id: "64b0c0ffee0000000000a001" } });
  assert.equal(del.statusCode, 200);
  assert.equal(String(update.obj.$addToSet.hiddenFor), ME);
});
