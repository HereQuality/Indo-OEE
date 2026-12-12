// Per-process OEE review approvers (Process.reviewApprovers): who may see and
// decide a held entry, and who is notified — against stubbed models.
const test = require("node:test");
const assert = require("node:assert/strict");
const Process = require("../models/Process");
const Machine = require("../models/Machine");
const Operator = require("../models/Operator");
const RoleMaster = require("../models/RoleMaster");
const OperatorRoles = require("../models/OperatorRoles");
const User = require("../models/user.model");
const { reviewScopeOf, requireReviewer, canReviewEntry, approverRecipients, reviewRecipients, approverLogFilter, sheetOfProcess } = require("./reviewAccess");

const chain = (v) => ({ select: () => chain(v), sort: () => chain(v), lean: async () => v });
const id = (n) => `64b0c0ffee0000000000${String(n).padStart(4, "0")}`;
const CNC = id(1);
const VMC = id(2);
const ASHA = id(11);
const RAVI = id(12);
const SUPERVISOR = id(21);
const PROCESSES = [
  { _id: CNC, processName: "CNC", isActive: true, reviewApprovers: { operators: [ASHA], roles: [] } },
  { _id: VMC, processName: "VMC", isActive: true, reviewApprovers: { operators: [], roles: [SUPERVISOR] } },
];
const matches = (p, q) => (q.$or || []).some((c) => (c["reviewApprovers.operators"] && p.reviewApprovers.operators.includes(c["reviewApprovers.operators"])) || (c["reviewApprovers.roles"] && p.reviewApprovers.roles.includes(c["reviewApprovers.roles"])));

test.beforeEach(() => {
  Process.find = (q = {}) => chain(q.$or ? PROCESSES.filter((p) => matches(p, q)) : PROCESSES.filter((p) => !q._id || q._id.$in.map(String).includes(String(p._id))));
  Process.findById = (pid) => chain(PROCESSES.find((p) => String(p._id) === String(pid)) || null);
  Machine.findById = (mid) => chain(mid === "m-cnc" ? { process: CNC } : mid === "m-vmc" ? { process: VMC } : { process: null });
  Machine.find = (q) => chain(q.process.$in.includes(CNC) ? [{ _id: "m-cnc" }] : []);
  Operator.find = (q) => chain(q.roleId ? (q.roleId.$in.map(String).includes(SUPERVISOR) ? [{ _id: RAVI }, { _id: ASHA }] : []) : []);
  User.find = () => chain([{ _id: id(99) }]);
  RoleMaster.find = () => chain([]);
  OperatorRoles.find = () => chain([]);
});

const admin = { user: { roleType: "SuperAdmin", _id: id(99) } };
const asha = () => ({ user: { roleType: "Operator", _id: ASHA, roleId: id(22) }, _access: { isAdmin: false, role: "Operator" } });
const ravi = () => ({ user: { roleType: "Operator", _id: RAVI, roleId: SUPERVISOR }, _access: { isAdmin: false, role: "Supervisor" } });
const nobody = () => ({ user: { roleType: "Operator", _id: id(13), roleId: id(23) }, _access: { isAdmin: false, role: "Operator" } });

test("an admin covers every process; an approver only the processes they were picked for, by name or by role", async () => {
  assert.deepEqual(await reviewScopeOf(admin), { isAdmin: true, role: "Super Admin", canReview: true, processIds: null, processes: [] });
  const a = await reviewScopeOf(asha());
  assert.equal(a.canReview, true);
  assert.deepEqual(a.processIds, [CNC]);
  assert.deepEqual(a.processes, [{ _id: CNC, processName: "CNC" }]);
  assert.deepEqual((await reviewScopeOf(ravi())).processIds, [VMC]);
  const n = await reviewScopeOf(nobody());
  assert.equal(n.canReview, false);
  assert.deepEqual(n.processIds, []);
});

test("requireReviewer lets admins and approvers through and refuses everyone else", async () => {
  const run = async (req) => {
    let status = 200;
    let nexted = false;
    await requireReviewer(req, { status: (s) => ({ json: () => { status = s; } }) }, () => { nexted = true; });
    return nexted ? "next" : status;
  };
  assert.equal(await run(admin), "next");
  assert.equal(await run(asha()), "next");
  assert.equal(await run(nobody()), 403);
});

test("an entry is reviewable by its process's approvers only — through its machine or its own process", async () => {
  assert.equal(await canReviewEntry(asha(), { machine: "m-cnc" }), true);
  assert.equal(await canReviewEntry(asha(), { machine: "m-vmc" }), false);
  assert.equal(await canReviewEntry(ravi(), { machine: "m-vmc" }), true);
  assert.equal(await canReviewEntry(ravi(), { worker: "w1", process: VMC }), true);
  assert.equal(await canReviewEntry(asha(), { worker: "w1", process: VMC }), false);
  assert.equal(await canReviewEntry(asha(), { machine: "m-loose" }), false);
  assert.equal(await canReviewEntry(admin, { machine: "m-loose" }), true);
  assert.equal(await canReviewEntry(nobody(), { machine: "m-cnc" }), false);
});

test("notification recipients: every admin plus the process's approvers, each once", async () => {
  assert.deepEqual(await approverRecipients(CNC), [{ model: "Operator", id: ASHA }]);
  assert.deepEqual(await approverRecipients(VMC), [{ model: "Operator", id: RAVI }, { model: "Operator", id: ASHA }]);
  assert.deepEqual(await approverRecipients(null), []);
  assert.deepEqual(await reviewRecipients(CNC), [{ model: "User", id: id(99) }, { model: "Operator", id: ASHA }]);
  // A process with no approvers still reaches the admins.
  assert.deepEqual(await reviewRecipients(null), [{ model: "User", id: id(99) }]);
});

test("an approver's audit log: their processes' machines, their worker sheets, and the processes themselves", async () => {
  const f = await approverLogFilter([CNC]);
  assert.deepEqual(f.$or[0], { machine: { $in: ["m-cnc"] } });
  assert.equal(f.$or.length, 2); // CNC is a machine sheet: no sheet clause
  assert.equal(f.$or[1].entityType, "process");
  assert.equal(sheetOfProcess({ processName: "CNC" }), "cnc");
  assert.equal(sheetOfProcess({ processName: "X", dataEntryMenu: "/hqepl/production/final-assembly-data-entry" }), "finalAssembly");
  assert.equal(sheetOfProcess({ processName: "Unknown" }), null);
});
