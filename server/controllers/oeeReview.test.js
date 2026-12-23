// OEE above 100% → Admin review, the audit log, the Operator Planned Shift
// lock, and Machine Working Status — run against an in-memory stand-in for
// the models (no database is touched):  node --test controllers/
const test = require("node:test");
const assert = require("node:assert/strict");

const ProductionEntry = require("../models/ProductionEntry");
const Machine = require("../models/Machine");
const Process = require("../models/Process");
const AuditLog = require("../models/AuditLog");
const User = require("../models/user.model");
const Operator = require("../models/Operator");
const RoleMaster = require("../models/RoleMaster");
const OperatorRoles = require("../models/OperatorRoles");
const CompanyHoliday = require("../models/CompanyHoliday");
const WeeklyOffSetting = require("../models/WeeklyOffSetting");
const ShiftLockAccess = require("../models/ShiftLockAccess");
const Notification = require("../models/Notification");
const { saveRow, deleteRow } = require("./productionSheet.controller");
const { updateProcess } = require("./process.controller");
const { decide, getAccess, reopen, applyShift, myReminders } = require("./oeeReview.controller");
const { requireAdmin } = require("../utils/adminAccess");
const { reviewFor } = require("../utils/entryAudit");

const MACHINE = "64b0c0ffee0000000000aaaa";
const PROCESS = "64b0c0ffee0000000000dddd";
const TODAY = new Date().toISOString().slice(0, 10);
let nextId = 1;
const newId = () => `64b0c0ffee00000000${String(nextId++).padStart(6, "0")}`;

const SUPER_ADMIN = { _id: "64b0c0ffee0000000000a001", roleType: "SuperAdmin", name: "HQEPL Admin", constructor: { modelName: "User" } };
const ADMIN_OP = { _id: "64b0c0ffee0000000000a002", roleType: "Operator", roleId: "role-admin", employeeName: "Asha", constructor: { modelName: "Operator" } };
const OTHER_OP = { _id: "64b0c0ffee0000000000a003", roleType: "Operator", roleId: "role-sup", employeeName: "Ravi", constructor: { modelName: "Operator" } };
const ROLES = {
  "role-admin": { roleName: "Admin", roleCode: "admin" },
  "role-sup": { roleName: "Supervisor", roleCode: "supervisor" },
  "role-full": { roleName: "Plant Head", roleCode: "head" },
  "role-unticked": { roleName: "Old Admin", roleCode: "admin" },
};
// What Manage Role saved per role — the "Full access" box. Absent = never saved.
const PERMS = { "role-full": { fullAccess: true }, "role-unticked": { fullAccess: false } };

// Everything the controllers touch, kept in plain arrays.
const fakeWorld = ({ process = null } = {}) => {
  const entries = [];
  const logs = [];
  const processes = process ? [{ _id: PROCESS, processName: "CNC", ...process }] : [];
  const chain = (v) => ({ select: () => chain(v), sort: () => chain(v), populate: () => chain(v), limit: () => chain(v), lean: async () => v });
  const sameId = (a, b) => String(a) === String(b);
  const match = (q = {}) =>
    entries.filter(
      (r) =>
        (!q._id || (q._id.$in ? q._id.$in.some((x) => sameId(r._id, x)) : sameId(r._id, q._id))) &&
        (!q.date || q.date.$in || r.date.getTime() === q.date.getTime()) &&
        (!q.machine || sameId(r.machine, q.machine)) &&
        (!q.operator || r.operator === q.operator) &&
        (!q.$nor || !q.$nor.some((n) => sameId(r.machine, n.machine) && r.slot === n.slot)) &&
        (q.slot === undefined || (q.slot && q.slot.$ne !== undefined ? r.slot !== q.slot.$ne : r.slot === q.slot)) &&
        (!q["review.flaggedAt"] || (r.review && new Date(r.review.flaggedAt).getTime() === new Date(q["review.flaggedAt"]).getTime())) &&
        (!q["review.status"] || (r.review && r.review.status === q["review.status"])),
    );
  const apply = (doc, update) => {
    for (const [k, v] of Object.entries(update.$set || {})) {
      if (k.includes(".")) {
        const [a, b] = k.split(".");
        doc[a] = { ...(doc[a] || {}), [b]: v };
      } else doc[k] = v;
    }
    for (const k of Object.keys(update.$unset || {})) delete doc[k];
    return doc;
  };
  const clone = (v) => (v ? JSON.parse(JSON.stringify(v), (k, x) => (k === "date" || k === "createdAt" ? new Date(x) : x)) : v);

  const restore = [];
  const stub = (obj, name, fn) => {
    const orig = obj[name];
    obj[name] = fn;
    restore.push(() => (obj[name] = orig));
  };
  stub(ProductionEntry, "find", (q) => chain(clone(match(q))));
  stub(ProductionEntry, "findOne", (q) => chain(clone(match(q)[0] || null)));
  stub(ProductionEntry, "findById", (id) => chain(clone(entries.find((e) => sameId(e._id, id)) || null)));
  stub(ProductionEntry, "create", async (payload) => {
    const doc = { _id: newId(), createdAt: new Date(), ...payload };
    entries.push(doc);
    return { toObject: () => clone(doc) };
  });
  stub(ProductionEntry, "findOneAndUpdate", (q, update) => ({
    lean: async () => {
      let doc = match(q)[0];
      if (!doc && q.date) {
        doc = { _id: newId(), createdAt: new Date(), ...q };
        entries.push(doc);
      }
      return doc ? clone(apply(doc, update)) : null;
    },
  }));
  stub(ProductionEntry, "findByIdAndUpdate", (id, update) => ({
    lean: async () => {
      const doc = entries.find((e) => sameId(e._id, id));
      return doc ? clone(apply(doc, update)) : null;
    },
  }));
  stub(ProductionEntry, "findByIdAndDelete", async (id) => {
    const i = entries.findIndex((e) => sameId(e._id, id));
    return i >= 0 ? entries.splice(i, 1)[0] : null;
  });
  stub(ProductionEntry, "deleteOne", async ({ _id }) => {
    const i = entries.findIndex((e) => sameId(e._id, _id));
    if (i >= 0) entries.splice(i, 1);
  });
  stub(Machine, "exists", async () => ({ _id: MACHINE }));
  stub(Machine, "findById", () => chain({ _id: MACHINE, process: process ? PROCESS : null }));
  stub(Machine, "find", () => chain([{ _id: MACHINE, machineName: "7A", process: process ? PROCESS : null }]));
  stub(Machine, "updateMany", async () => ({}));
  stub(Process, "findById", (id) => chain(clone(processes.find((p) => sameId(p._id, id)) || null)));
  stub(Process, "find", () => chain(processes));
  stub(Process, "exists", async () => null);
  stub(Process, "findByIdAndUpdate", async (id, update) => {
    const p = processes.find((x) => sameId(x._id, id));
    return p ? Object.assign(p, update) : null;
  });
  stub(AuditLog, "create", async (row) => (logs.push(row), row));
  stub(Notification, "create", async (p) => ({ toObject: () => p }));
  stub(User, "find", () => chain([]));
  stub(Operator, "find", () => chain([]));
  stub(RoleMaster, "find", () => chain([]));
  stub(RoleMaster, "findById", (id) => chain(ROLES[id] || null));
  stub(OperatorRoles, "findOne", (q) => chain(PERMS[q.roleId] || null));
  stub(OperatorRoles, "find", () => chain(Object.entries(PERMS).map(([roleId, p]) => ({ roleId, ...p }))));
  stub(WeeklyOffSetting, "findOne", () => ({ lean: () => Promise.resolve(null) }));
  stub(CompanyHoliday, "find", () => ({ lean: async () => [] }));
  return { entries, logs, processes, restore: () => restore.forEach((r) => r()) };
};

const call = async (handler, req) => {
  const res = { statusCode: 200, payload: null, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; } };
  await handler({ user: SUPER_ADMIN, query: {}, params: {}, ...req }, res);
  return res;
};

const withWorld = async (opts, fn) => {
  const world = fakeWorld(opts);
  try {
    await fn(world);
  } finally {
    world.restore();
  }
};

// 08:00–16:00 (480 min), 8 h planned, no stoppage, 60 s cycle → 480 pieces is
// exactly 100% Performance; 490 is 102.08%.
const body = (o = {}) => ({
  date: TODAY,
  machine: MACHINE,
  slot: "auto",
  operator: "Asha",
  itemName: "Bracket",
  totalCycleSec: 60,
  machineOnTime: "08:00",
  machineOffTime: "16:00",
  actualQty: 400,
  okQty: 390,
  plannedOperatorShiftHours: 8,
  lunchMin: 0,
  ...o,
});

test("an entry with Performance over 100% saves, is held for review, and the figure is not capped", async () => {
  await withWorld({}, async ({ entries, logs }) => {
    const res = await call(saveRow, { body: body({ actualQty: 490, okQty: 485 }) });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    const saved = entries[0];
    assert.equal(saved.review.status, "pending");
    // Performance over 100% takes the day's OEE figures over 100% with it.
    assert.deepEqual(saved.review.flagged.map((f) => f.metric), ["performance", "oeeLosses", "oeeLunch", "oeeLunchCot"]);
    assert.ok(Math.abs(saved.oee.performance - 490 / 480) < 1e-4, "kept at 102.08%, not 100%");
    assert.deepEqual(logs.map((l) => l.action), ["create", "flagged"]);
    assert.match(logs[1].remark, /Performance 102\.1%/);
  });
});

test("an entry at or under 100% everywhere needs no review", async () => {
  await withWorld({}, async ({ entries, logs }) => {
    const res = await call(saveRow, { body: body({ actualQty: 480, okQty: 480 }) });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    assert.equal(entries[0].review, undefined);
    assert.ok(Math.abs(entries[0].oee.performance - 1) < 1e-9);
    assert.deepEqual(logs.map((l) => l.action), ["create"]);
  });
});

test("Availability over 100% alone triggers review too", () => {
  // Can't happen on a new entry (Planned Operator Shift must cover the Machine
  // Shift), but an older row saved before that rule — 13 h run, 12 h planned —
  // does go to review rather than being quietly accepted.
  const legacy = { ...body(), machineOnTime: "07:00", machineOffTime: "20:00", plannedOperatorShiftHours: 12 };
  const r = reviewFor("cnc", null, legacy, {});
  assert.equal(r.transition, "flagged");
  assert.ok(Math.abs(r.oee.availability - 780 / 720) < 1e-4);
  // 400 pieces × 60 s in 13 h is 51.3% Performance — above 50%, so not low —
  // but the OEE figures (OK pieces over the day) land at 50% exactly, which is
  // "50% or under".
  assert.deepEqual(r.over.map((f) => f.metric), ["availability", "oeeLosses", "oeeLunch", "oeeLunchCot"]);
  assert.equal(r.over[0].value > 1, true, "Availability is the over-100% one");
  assert.ok(r.over.slice(1).every((f) => f.value <= 0.5), "the OEE figures are the low ones");
});

test("50% or under: Availability, Performance, Quality or an OEE figure at or below 50% holds the entry too", () => {
  // Half the pieces: 200 × 60 s in 480 min = 41.7% Performance; OEE follows it down.
  const slow = reviewFor("cnc", null, body({ actualQty: 200, okQty: 200 }), {});
  assert.equal(slow.transition, "flagged");
  assert.deepEqual(slow.over.map((f) => f.metric), ["performance", "oeeLosses", "oeeLunch", "oeeLunchCot"]);
  assert.ok(slow.over.every((f) => f.value <= 0.5));
  // Exactly 50% counts: 240 × 60 s in 480 min.
  const half = reviewFor("cnc", null, body({ actualQty: 240, okQty: 240 }), {});
  assert.equal(half.transition, "flagged");
  assert.ok(half.over.some((f) => f.metric === "performance" && Math.abs(f.value - 0.5) < 1e-9));
  // Just above 50% does not: 241 × 60 s in 480 min.
  const fine = reviewFor("cnc", null, body({ actualQty: 241, okQty: 241 }), {});
  assert.equal(fine.transition, null);
  assert.deepEqual(fine.over, []);
  // Quality at 50%: 400 made, 200 OK.
  const poor = reviewFor("cnc", null, body({ actualQty: 400, okQty: 200 }), {});
  assert.ok(poor.over.some((f) => f.metric === "quality" && Math.abs(f.value - 0.5) < 1e-9));
  // Availability at 50%: 8 h machine run, 4 h of stoppage, 8 h planned.
  const idle = reviewFor("cnc", null, body({ bdMechMin: 240, actualQty: 240, okQty: 240 }), {});
  assert.ok(idle.over.some((f) => f.metric === "availability" && Math.abs(f.value - 0.5) < 1e-9));
});

test("50% or under is not a reason on a Non Working entry, nor for the OEE figures of an entry with no cycle time", () => {
  const off = reviewFor("cnc", null, { ...body({ actualQty: 0, okQty: 0 }), workingMode: "Non Working" }, {});
  assert.equal(off.transition, null, JSON.stringify(off.over));
  const noPart = reviewFor("cnc", null, { ...body(), itemName: "", totalCycleSec: undefined }, {});
  assert.deepEqual(noPart.over.map((f) => f.metric), [], "OEE reads 0% only because there is no cycle time");
});

test("the audit remark and notification title name why the entry is held", () => {
  const { reasonText } = require("../utils/entryAudit");
  assert.equal(reasonText([{ metric: "performance", value: 1.125 }]), "Over 100%: Performance 112.5%");
  assert.equal(reasonText([{ metric: "quality", value: 0.5 }]), "50% or under: Quality 50.0%");
  assert.equal(reasonText([{ metric: "availability", value: 1.0833 }, { metric: "oeeLosses", value: 0.5 }]), "Over 100%: Availability 108.3% · 50% or under: OEE considering losses 50.0%");
});

test("approve, then: an edit that doesn't touch the figures keeps it approved; one that does sends it back", async () => {
  await withWorld({}, async ({ entries, logs }) => {
    await call(saveRow, { body: body({ actualQty: 490, okQty: 485 }) });
    const id = entries[0]._id;

    const approve = await call(decide, { params: { sheet: "cnc", id }, body: { decision: "approved", remark: "Checked cycle time", flaggedAt: entries[0].review.flaggedAt } });
    assert.equal(approve.statusCode, 200, JSON.stringify(approve.payload));
    assert.equal(entries[0].review.status, "approved");
    assert.equal(entries[0].review.decidedBy.name, "HQEPL Admin");
    assert.equal(logs.at(-1).action, "approved");
    assert.equal(logs.at(-1).remark, "Checked cycle time");

    // Remark-only edit: same over-100% figure → still approved, just an update row.
    await call(saveRow, { body: body({ _id: id, slot: 1, actualQty: 490, okQty: 485, remarks: "note" }) });
    assert.equal(entries[0].review.status, "approved");
    assert.equal(logs.at(-1).action, "update");
    assert.deepEqual(logs.at(-1).changes.map((c) => c.field), ["remarks"]);

    // Changing the quantity changes the figure → pending again.
    await call(saveRow, { body: body({ _id: id, slot: 1, actualQty: 495, okQty: 485, remarks: "note" }) });
    assert.equal(entries[0].review.status, "pending");
    assert.deepEqual(logs.slice(-2).map((l) => l.action), ["update", "flagged"]);
  });
});

test("an edit that brings every figure back to 100% or under clears the review", async () => {
  await withWorld({}, async ({ entries, logs }) => {
    await call(saveRow, { body: body({ actualQty: 490, okQty: 485 }) });
    const id = entries[0]._id;
    await call(saveRow, { body: body({ _id: id, slot: 1, actualQty: 470, okQty: 465 }) });
    assert.equal(entries[0].review, undefined);
    assert.equal(logs.at(-1).action, "cleared");
  });
});

test("every changed field is logged old → new; an unchanged save logs nothing new", async () => {
  await withWorld({}, async ({ entries, logs }) => {
    await call(saveRow, { body: body() });
    const id = entries[0]._id;
    await call(saveRow, { body: body({ _id: id, slot: 1, okQty: 380, setupMin: 15 }) });
    const update = logs.at(-1);
    assert.equal(update.action, "update");
    const byField = Object.fromEntries(update.changes.map((c) => [c.field, [c.from, c.to]]));
    assert.deepEqual(byField.okQty, [390, 380]);
    assert.deepEqual(byField.setupMin, [null, 15]);
    assert.equal(update.actor.role, "Super Admin");
    const count = logs.length;
    await call(saveRow, { body: body({ _id: id, slot: 1, okQty: 380, setupMin: 15 }) });
    assert.equal(logs.length, count, "nothing changed → no new row");
  });
});

test("locked process: a new entry gets 12 h whatever was typed; an edit keeps the shift it was saved with", async () => {
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12 } }, async ({ entries }) => {
    const res = await call(saveRow, { body: body({ plannedOperatorShiftHours: 8 }) });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    assert.equal(entries[0].plannedOperatorShiftHours, 12);
    entries[0].plannedOperatorShiftHours = 11; // saved before the lock existed
    await call(saveRow, { body: body({ _id: entries[0]._id, slot: 1, plannedOperatorShiftHours: 9 }) });
    assert.equal(entries[0].plannedOperatorShiftHours, 11);
  });
});

test("locked process with its own hours (8): a new entry gets those hours", async () => {
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 8 } }, async ({ entries }) => {
    const res = await call(saveRow, { body: body({ plannedOperatorShiftHours: 12 }) });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    assert.equal(entries[0].plannedOperatorShiftHours, 8);
  });
});

test("unlocked process: the hours typed on the entry are kept", async () => {
  await withWorld({ process: { plannedShiftLocked: false, plannedShiftHours: 10 } }, async ({ entries }) => {
    const res = await call(saveRow, { body: body({ plannedOperatorShiftHours: 8 }) });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    assert.equal(entries[0].plannedOperatorShiftHours, 8);
  });
});

test("Machine Working Status: any of the three are saved; anything else is refused", async () => {
  await withWorld({}, async ({ entries }) => {
    const ok = await call(saveRow, { body: body({ machineStatus: ["No Planning", "Machine Breakdown"] }) });
    assert.equal(ok.statusCode, 200, JSON.stringify(ok.payload));
    assert.deepEqual(entries[0].machineStatus, ["Machine Breakdown", "No Planning"]);
    const bad = await call(saveRow, { body: body({ machineOnTime: "17:00", machineOffTime: "18:00", plannedOperatorShiftHours: 1, actualQty: 10, okQty: 10, machineStatus: ["Holiday"] }) });
    assert.equal(bad.statusCode, 400);
    assert.match(bad.payload.message, /Unknown Machine Working Status/);
  });
});

test("only Admin / Super Admin may lock, unlock or change the planned shift — and it's logged", async () => {
  const realFindOne = ShiftLockAccess.findOne;
  ShiftLockAccess.findOne = () => ({ select: () => ({ lean: async () => null }) }); // no list saved: the Full access rule
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12 } }, async ({ processes, logs }) => {
    const denied = await call(updateProcess, { user: OTHER_OP, params: { processId: PROCESS }, body: { processName: "CNC", plannedShiftLocked: false, plannedShiftHours: 10 } });
    assert.equal(denied.statusCode, 403);
    assert.equal(processes[0].plannedShiftLocked, true);

    // The same user can still save the rest of the process with the setting unchanged.
    const unchanged = await call(updateProcess, { user: OTHER_OP, params: { processId: PROCESS }, body: { processName: "CNC", description: "x", plannedShiftLocked: true, plannedShiftHours: 12 } });
    assert.equal(unchanged.statusCode, 200, JSON.stringify(unchanged.payload));

    const bad = await call(updateProcess, { user: ADMIN_OP, params: { processId: PROCESS }, body: { processName: "CNC", plannedShiftLocked: false, plannedShiftHours: 0 } });
    assert.equal(bad.statusCode, 400);

    const allowed = await call(updateProcess, { user: ADMIN_OP, params: { processId: PROCESS }, body: { processName: "CNC", plannedShiftLocked: false, plannedShiftHours: 10 } });
    assert.equal(allowed.statusCode, 200, JSON.stringify(allowed.payload));
    assert.equal(processes[0].plannedShiftLocked, false);
    assert.equal(processes[0].plannedShiftHours, 10);
    const log = logs.at(-1);
    assert.equal(log.action, "setting");
    assert.match(log.changes[0].from, /^Locked — 12 hr/);
    assert.equal(log.changes[0].to, "Unlocked — entered on each entry");
    assert.equal(log.actor.role, "Admin");

    // A saved list replaces that rule: only the people on it (and the Super Admin) may.
    ShiftLockAccess.findOne = () => ({ select: () => ({ lean: async () => ({ operators: [OTHER_OP._id] }) }) });
    const listed = await call(updateProcess, { user: OTHER_OP, params: { processId: PROCESS }, body: { processName: "CNC", plannedShiftLocked: true, plannedShiftHours: 12 } });
    assert.equal(listed.statusCode, 200, JSON.stringify(listed.payload));
    const notListed = await call(updateProcess, { user: ADMIN_OP, params: { processId: PROCESS }, body: { processName: "CNC", plannedShiftLocked: false, plannedShiftHours: 9 } });
    assert.equal(notListed.statusCode, 403);
  });
  ShiftLockAccess.findOne = realFindOne;
});

test("review decisions: Admin only, a reject needs a remark, and a stale screen can't decide", async () => {
  await withWorld({}, async ({ entries }) => {
    // The route guard.
    for (const [user, allowed] of [[SUPER_ADMIN, true], [ADMIN_OP, true], [OTHER_OP, false]]) {
      let passed = false;
      const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json() { return this; } };
      await requireAdmin({ user }, res, () => (passed = true));
      assert.equal(passed, allowed, user.employeeName || user.name);
      if (!allowed) assert.equal(res.statusCode, 403);
    }

    await call(saveRow, { body: body({ actualQty: 490, okQty: 485 }) });
    const id = entries[0]._id;
    const flaggedAt = entries[0].review.flaggedAt;

    const noRemark = await call(decide, { params: { sheet: "cnc", id }, body: { decision: "rejected", remark: " " } });
    assert.equal(noRemark.statusCode, 400);
    const stale = await call(decide, { params: { sheet: "cnc", id }, body: { decision: "approved", flaggedAt: new Date(0).toISOString() } });
    assert.equal(stale.statusCode, 409);
    const reject = await call(decide, { user: ADMIN_OP, params: { sheet: "cnc", id }, body: { decision: "rejected", remark: "Recount", flaggedAt } });
    assert.equal(reject.statusCode, 200, JSON.stringify(reject.payload));
    assert.equal(entries[0].review.status, "rejected");
    assert.equal(entries[0].review.remark, "Recount");
  });
});

test("two Admins on one entry: the second is told who decided it, and nothing is overwritten", async () => {
  await withWorld({}, async ({ entries, logs }) => {
    await call(saveRow, { body: body({ actualQty: 490, okQty: 485 }) });
    const id = entries[0]._id;
    const flaggedAt = entries[0].review.flaggedAt;

    const first = await call(decide, { user: ADMIN_OP, params: { sheet: "cnc", id }, body: { decision: "approved", remark: "OK", flaggedAt } });
    assert.equal(first.statusCode, 200, JSON.stringify(first.payload));
    const decisions = logs.length;

    // Opened before the first decision landed — same flag, but no longer pending.
    const second = await call(decide, { params: { sheet: "cnc", id }, body: { decision: "rejected", remark: "Recount", flaggedAt } });
    assert.equal(second.statusCode, 409);
    assert.equal(second.payload.message, "Already approved by Asha — reload");
    assert.equal(entries[0].review.status, "approved");
    assert.equal(entries[0].review.decidedBy.name, "Asha");
    assert.equal(logs.length, decisions, "no second decision logged");
  });
});

test("a decision racing another one is refused by the write itself, not only by the read before it", async () => {
  await withWorld({}, async ({ entries }) => {
    await call(saveRow, { body: body({ actualQty: 490, okQty: 485 }) });
    const id = entries[0]._id;
    const flaggedAt = entries[0].review.flaggedAt;
    // The reviewer's read still sees it pending; by the time it writes, Asha has rejected it.
    const pendingSnapshot = JSON.parse(JSON.stringify(entries[0]), (k, x) => (k === "date" ? new Date(x) : x));
    entries[0].review = { ...entries[0].review, status: "rejected", decidedBy: { name: "Asha" }, remark: "Recount" };
    const findById = ProductionEntry.findById;
    let reads = 0;
    ProductionEntry.findById = (...args) => (reads++ === 0 ? { lean: async () => pendingSnapshot } : findById(...args));
    try {
      const res = await call(decide, { params: { sheet: "cnc", id }, body: { decision: "approved", flaggedAt } });
      assert.equal(res.statusCode, 409);
      assert.equal(res.payload.message, "Already rejected by Asha — reload");
      assert.equal(entries[0].review.status, "rejected");
    } finally {
      ProductionEntry.findById = findById;
    }
  });
});

test("deciding an entry whose review has gone is a stale screen too (409)", async () => {
  await withWorld({}, async ({ entries }) => {
    await call(saveRow, { body: body({ actualQty: 490, okQty: 485 }) });
    const id = entries[0]._id;
    await call(saveRow, { body: body({ _id: id, slot: 1, actualQty: 470, okQty: 465 }) });
    const res = await call(decide, { params: { sheet: "cnc", id }, body: { decision: "approved" } });
    assert.equal(res.statusCode, 409);
    assert.equal(res.payload.message, "This entry doesn't need review any more");
  });
});

test("Machine Working Status: Non Working saves only the day, machine, operator, reason and remarks", async () => {
  await withWorld({}, async ({ entries }) => {
    const res = await call(saveRow, { body: body({ workingMode: "Non Working", machineStatus: ["No Manpower"], remarks: "No one on shift", operator: "" }) });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    assert.equal(entries.length, 1);
    const row = entries[0];
    assert.equal(row.workingMode, "Non Working");
    assert.deepEqual(row.machineStatus, ["No Manpower"]);
    assert.equal(row.remarks, "No one on shift");
    // Everything else typed before switching is dropped, and nothing gets reviewed.
    assert.ok(!row.itemName && !row.machineOnTime && row.okQty === undefined && row.actualQty === undefined);
    assert.ok(!row.review);
  });
});

test("Machine Working Status: anything but Working / Non Working is refused; Working stores nothing extra", async () => {
  await withWorld({}, async ({ entries }) => {
    const bad = await call(saveRow, { body: body({ workingMode: "Holiday" }) });
    assert.equal(bad.statusCode, 400);
    assert.match(bad.payload.message, /Working or Non Working/);
    const ok = await call(saveRow, { body: body({ workingMode: "Working" }) });
    assert.equal(ok.statusCode, 200, JSON.stringify(ok.payload));
    assert.equal(entries[0].workingMode, undefined);
  });
});

test("Full access ticked in Manage Role lets any role in; unticking it takes an \"admin\"-coded role out", async () => {
  const op = (roleId) => ({ ...ADMIN_OP, roleId });
  await withWorld({}, async () => {
    const ask = async (roleId) => (await call(getAccess, { user: op(roleId) })).payload.data.canReview;
    assert.equal(await ask("role-full"), true, "ticked, whatever its code");
    assert.equal(await ask("role-admin"), true, "never saved: the legacy admin code still counts");
    assert.equal(await ask("role-unticked"), false, "unticked beats the admin code");
    assert.equal(await ask("role-sup"), false);
  });
});

test("a rejection unlocks the entry for 24 hours, and opening the notification later unlocks it again — for its maker only", async () => {
  await withWorld({}, async ({ entries, logs }) => {
    const MAKER = OTHER_OP;
    const THIRD = { ...OTHER_OP, _id: "64b0c0ffee0000000000a004", employeeName: "Meena" };
    await call(saveRow, { user: MAKER, body: body({ actualQty: 490, okQty: 485 }) });
    const id = entries[0]._id;
    const hours = (d) => (new Date(d).getTime() - Date.now()) / 3600000;

    // Not rejected yet: nothing to reopen.
    assert.equal((await call(reopen, { user: MAKER, params: { sheet: "cnc", id } })).statusCode, 409);

    const reject = await call(decide, { user: ADMIN_OP, params: { sheet: "cnc", id }, body: { decision: "rejected", remark: "Recount" } });
    assert.equal(reject.statusCode, 200, JSON.stringify(reject.payload));
    assert.ok(hours(entries[0].unlockedUntil) > 23.9 && hours(entries[0].unlockedUntil) <= 24, "open for 24 hours from the rejection");
    const unlock = logs.find((l) => l.action === "unlocked");
    assert.ok(unlock, "the unlock is in the audit log");
    assert.match(unlock.remark, /corrected after the OEE review rejection/);
    assert.equal(unlock.actor.name, "Asha", "by the reviewer");

    // The first window has run out; the maker opens the notification.
    entries[0].unlockedUntil = new Date(Date.now() - 3600000);
    assert.equal((await call(reopen, { user: THIRD, params: { sheet: "cnc", id } })).statusCode, 403, "someone else can't");
    const again = await call(reopen, { user: MAKER, params: { sheet: "cnc", id } });
    assert.equal(again.statusCode, 200, JSON.stringify(again.payload));
    assert.ok(hours(entries[0].unlockedUntil) > 23.9, "another 24 hours");
    assert.equal(logs.filter((l) => l.action === "unlocked").length, 2);

    // A Full access user may too; once approved, it can't be reopened.
    assert.equal((await call(reopen, { user: ADMIN_OP, params: { sheet: "cnc", id } })).statusCode, 200);
    entries[0].review.status = "approved";
    assert.equal((await call(reopen, { user: MAKER, params: { sheet: "cnc", id } })).statusCode, 409);
  });
});

test("changing a process's shift leaves past entries alone; \"apply current shift\" brings one earlier entry onto it, separately", async () => {
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12 } }, async ({ entries, processes, logs }) => {
    await call(saveRow, { body: body({ machineOnTime: "08:00", machineOffTime: "16:00", actualQty: 400, okQty: 390 }) });
    const id = entries[0]._id;
    assert.equal(entries[0].plannedOperatorShiftHours, 12);
    assert.ok(Math.abs(entries[0].oee.availability - 480 / 720) < 1e-3, "Availability on the 12 h shift");

    // The Admin changes the process to 8 h: yesterday's entry is untouched…
    processes[0].plannedShiftHours = 8;
    assert.equal(entries[0].plannedOperatorShiftHours, 12);
    // …a new one takes the new shift…
    await call(saveRow, { body: body({ machineOnTime: "17:00", machineOffTime: "20:00", plannedOperatorShiftHours: 12, actualQty: 100, okQty: 100 }) });
    assert.equal(entries[1].plannedOperatorShiftHours, 8);

    // …and the first is moved over on purpose.
    const run = (user = ADMIN_OP) => call(applyShift, { user, params: { sheet: "cnc", id } });
    const done = await run();
    assert.equal(done.statusCode, 200, JSON.stringify(done.payload));
    assert.equal(entries[0].plannedOperatorShiftHours, 8);
    assert.equal(entries[0].plannedLocked, true);
    assert.ok(Math.abs(entries[0].oee.availability - 1) < 1e-3, "figures worked out again on 8 h");
    const row = logs.filter((l) => l.action === "update").at(-1);
    assert.deepEqual(row.changes.map((c) => [c.field, c.from, c.to]), [["plannedOperatorShiftHours", 12, 8]]);
    assert.equal(row.actor.name, "Asha");

    // Already there: refused, nothing logged again.
    const logged = logs.length;
    assert.equal((await run()).statusCode, 409);
    assert.equal(logs.length, logged);
  });
});

test("apply current shift: not for a process with no fixed shift, nor when the run is longer than the shift", async () => {
  await withWorld({ process: { plannedShiftLocked: false, plannedShiftHours: 10 } }, async ({ entries }) => {
    await call(saveRow, { body: body({ plannedOperatorShiftHours: 8 }) });
    const res = await call(applyShift, { user: ADMIN_OP, params: { sheet: "cnc", id: entries[0]._id } });
    assert.equal(res.statusCode, 409);
    assert.match(res.payload.message, /no fixed shift/);
  });
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12 } }, async ({ entries, processes }) => {
    await call(saveRow, { body: body({ machineOnTime: "06:00", machineOffTime: "18:00", actualQty: 600, okQty: 600 }) });
    processes[0].plannedShiftHours = 8;
    const res = await call(applyShift, { user: ADMIN_OP, params: { sheet: "cnc", id: entries[0]._id } });
    assert.equal(res.statusCode, 400);
    assert.match(res.payload.message, /shorter than this entry's Machine Shift/);
    assert.equal(entries[0].plannedOperatorShiftHours, 12, "unchanged");
  });
});

// ── The OEE figures hold an entry for review too ──────────────────────────
// A machine's day shares one OEE figure on the older sheets, so an entry whose
// own Availability / Performance / Quality are all fine can still be held
// because the day it belongs to goes over 100%.
//   D  08:00–12:00, 4 h planned, 264 pieces × 60 s → Performance 110%
//   C  13:00–17:00, 4 h planned, 228 pieces × 60 s → Performance  95%
//   the day: (264 + 228) min of work in 8 h available → OEE 102.5%
const half = (o = {}) => body({ machineOnTime: "08:00", machineOffTime: "12:00", plannedOperatorShiftHours: 4, ...o });
const late = (o = {}) => half({ machineOnTime: "13:00", machineOffTime: "17:00", ...o });
const metricsOf = (entry) => entry.review.flagged.map((f) => f.metric);

test("OEE alone over 100% holds an entry whose Availability, Performance and Quality are all fine (combined-day sheet)", async () => {
  await withWorld({}, async ({ entries, logs }) => {
    await call(saveRow, { body: half({ actualQty: 264, okQty: 264 }) });
    const res = await call(saveRow, { body: late({ actualQty: 228, okQty: 228 }) });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    const [d, c] = entries;
    assert.ok(c.oee.performance < 1 && c.oee.availability <= 1 + 1e-9 && c.oee.quality <= 1);
    assert.equal(c.review.status, "pending");
    assert.deepEqual(metricsOf(c), ["oeeLosses", "oeeLunch", "oeeLunchCot"]);
    assert.ok(Math.abs(c.oee.oeeLosses - 492 / 480) < 1e-4, "the day's 102.5% is stored with the entry");
    assert.ok(Math.abs(c.review.flagged[0].value - 492 / 480) < 1e-4);
    // D carries the same day figure now (it was 110% on its own).
    assert.ok(Math.abs(d.oee.oeeLosses - 492 / 480) < 1e-4);
    const flagged = logs.filter((l) => l.action === "flagged" && String(l.entity) === String(c._id));
    assert.equal(flagged.length, 1);
    assert.match(flagged[0].remark, /OEE considering losses 102\.5%/);
  });
});

test("saving one entry of a day re-flags its siblings — and clears them when the day comes back under 100%", async () => {
  await withWorld({}, async ({ entries, logs }) => {
    await call(saveRow, { body: half({ actualQty: 240, okQty: 240 }) });
    const [a] = entries;
    assert.equal(a.review, undefined, "alone, the morning entry is at exactly 100%");

    await call(saveRow, { body: late({ actualQty: 264, okQty: 264 }) });
    const b = entries[1];
    assert.deepEqual(metricsOf(b), ["performance", "oeeLosses", "oeeLunch", "oeeLunchCot"]);
    // The morning entry was never edited, yet the day's OEE (105%) now holds it.
    assert.equal(a.review.status, "pending");
    assert.deepEqual(metricsOf(a), ["oeeLosses", "oeeLunch", "oeeLunchCot"]);
    assert.ok(Math.abs(a.oee.oeeLosses - 504 / 480) < 1e-4);
    assert.ok(logs.some((l) => l.action === "flagged" && String(l.entity) === String(a._id)), "logged through the audit log");

    // The afternoon entry comes down to 95%: the day is 97.5% and both are clear.
    await call(saveRow, { body: late({ _id: b._id, slot: 2, actualQty: 228, okQty: 228 }) });
    assert.equal(b.review, undefined);
    assert.equal(a.review, undefined);
    assert.ok(Math.abs(a.oee.oeeLosses - 468 / 480) < 1e-4);
    assert.ok(logs.some((l) => l.action === "cleared" && String(l.entity) === String(a._id)));
  });
});

test("deleting an entry re-works its siblings out too", async () => {
  await withWorld({}, async ({ entries }) => {
    await call(saveRow, { body: half({ actualQty: 240, okQty: 240 }) });
    await call(saveRow, { body: late({ actualQty: 264, okQty: 264 }) });
    const [a, b] = entries;
    assert.equal(a.review.status, "pending");
    // The afternoon entry is cleared (a row with nothing left is removed): the morning one is back to 100%.
    const res = await call(deleteRow, { params: { id: b._id } });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    assert.equal(a.review, undefined);
  });
});

test("an approved sibling stays approved while the day figures it was reviewed on are unchanged; a change sends it back", async () => {
  await withWorld({}, async ({ entries, logs }) => {
    await call(saveRow, { body: half({ actualQty: 240, okQty: 240 }) });
    await call(saveRow, { body: late({ actualQty: 264, okQty: 264 }) });
    const [a, b] = entries;
    const approve = await call(decide, { params: { sheet: "cnc", id: a._id }, body: { decision: "approved", remark: "Day checked", flaggedAt: a.review.flaggedAt } });
    assert.equal(approve.statusCode, 200, JSON.stringify(approve.payload));

    // A remark on the other entry leaves the day's figures alone.
    await call(saveRow, { body: late({ _id: b._id, slot: 2, actualQty: 264, okQty: 264, remarks: "note" }) });
    assert.equal(a.review.status, "approved");
    assert.equal(a.review.decidedBy.name, "HQEPL Admin");

    // More pieces on the other entry move the day to 105.6% — the review reopens.
    const before = logs.length;
    await call(saveRow, { body: late({ _id: b._id, slot: 2, actualQty: 270, okQty: 270, remarks: "note" }) });
    assert.equal(a.review.status, "pending");
    assert.ok(Math.abs(a.oee.oeeLosses - 510 / 480) < 1e-4);
    assert.ok(logs.slice(before).some((l) => l.action === "flagged" && String(l.entity) === String(a._id)));
  });
});

// The per-entry sheets (calcMode "perEntry") work each entry out alone — unless a
// sibling took its Planned Operator Shift from Process Master's lock, which
// makes the day one: the same sibling-driven OEE-only breach as above.
test("per-entry sheet: OEE alone over 100% holds an entry, only through a locked sibling (the day is then combined)", () => {
  const entry = (o) => ({ itemName: "Part", totalCycleSec: 60, plannedOperatorShiftHours: 4, ...o });
  const lockedMorning = entry({ _id: "s1", machineOnTime: "08:00", machineOffTime: "12:00", actualQty: 264, okQty: 264, plannedLocked: true });
  const afternoon = entry({ machineOnTime: "13:00", machineOffTime: "17:00", actualQty: 228, okQty: 228 });

  const alone = reviewFor("injection", null, afternoon, {}, [{ ...lockedMorning, plannedLocked: false }]);
  assert.equal(alone.transition, null, "unlocked day: each entry on its own (95%)");

  const combined = reviewFor("injection", null, afternoon, {}, [lockedMorning]);
  assert.equal(combined.transition, "flagged");
  assert.deepEqual(combined.over.map((f) => f.metric), ["oeeLosses", "oeeLunch", "oeeLunchCot"]);
  assert.ok(Math.abs(combined.oee.oeeLosses - 492 / 480) < 1e-4);
  assert.ok(combined.oee.performance < 1);
});

test("worker sheets name their two Productivity figures; BEFORE POWDER COATING has two OEE figures", () => {
  const entry = (o) => ({ itemName: "Part", totalCycleSec: 60, plannedOperatorShiftHours: 4, ...o });
  const morning = entry({ _id: "s1", machineOnTime: "08:00", machineOffTime: "12:00", actualQty: 264, okQty: 264 });
  const afternoon = entry({ machineOnTime: "13:00", machineOffTime: "17:00", actualQty: 228, okQty: 228 });
  const rubber = reviewFor("rubber", null, afternoon, {}, [morning]);
  assert.deepEqual(rubber.over.map((f) => f.metric), ["productivity", "productivityLunch"]);
  assert.deepEqual(Object.keys(rubber.oee).filter((k) => /^(productivity|oee)/.test(k)), ["productivity", "productivityLunch"]);
  // BPC: each entry alone, so no breach from a sibling — but its own figure shows two OEE keys.
  const bpc = reviewFor("bpc", null, afternoon, {}, [morning]);
  assert.deepEqual(Object.keys(bpc.oee).filter((k) => /^(productivity|oee)/.test(k)), ["oeeLosses", "oeeLunch"]);
});

test("the review shows the entry's ON / OFF times, in each sheet's own words", () => {
  const { entryTimes, reviewDetails } = require("../utils/entryAudit");
  const on = { machineOnTime: "08:00", machineOffTime: "09:00" };
  assert.deepEqual(entryTimes("cnc", on), { title: "Machine ON / OFF Time", on: "08:00", off: "09:00" });
  assert.equal(entryTimes("printing", on).title, "Machine ON / OFF Time");
  assert.equal(entryTimes("bpc", on).title, "Machine ON / OFF Time");
  for (const sheet of ["finalAssembly", "mfa"]) assert.equal(entryTimes(sheet, on).title, "Assembly Start / End Time");
  for (const sheet of ["powder", "rawCasting"]) assert.equal(entryTimes(sheet, on).title, "Inspection Start / End Time");
  assert.deepEqual(entryTimes("rubber", on), { title: "Working Start / End Time", on: "08:00", off: "09:00" });
  // Not typed (CONTACT / MODULAR FRAME DRILLING keep them optional) or not a time: blank.
  assert.deepEqual([entryTimes("contact", {}).on, entryTimes("mfd", { machineOnTime: "8", machineOffTime: null }).off], ["", ""]);
  // The "OEE review needed" notification carries them too.
  const d = reviewDetails({ slot: 2, operator: "NITIN", itemName: "Hood", ...on }, "7C", [{ metric: "availability", value: 0.125 }], "cnc");
  assert.deepEqual(d.times, { title: "Machine ON / OFF Time", on: "08:00", off: "09:00" });
  assert.equal(d.flagged[0].kind, "low");
});

// ── Manual Operator Shift (2026-12-23) ──────────────────────────────────────
// A locked process can allow an entry's Planned Operator Shift to be typed by
// hand (Process Master tick); such an entry is worked out on those hours and
// always held for OEE Review — counted only once approved.

test("manual shift: allowed on a locked process — the typed hours stand, and the entry goes to OEE Review", async () => {
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12, manualShiftAllowed: true } }, async ({ entries, logs }) => {
    // 480 pieces in 8 h on an 8 h manual shift: every figure is 100% — fine on its own.
    const res = await call(saveRow, { body: body({ plannedOperatorShiftHours: 8, manualShift: true, actualQty: 480, okQty: 480 }) });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    const saved = entries[0];
    assert.equal(saved.plannedOperatorShiftHours, 8, "the typed hours, not the lock's 12");
    assert.equal(saved.plannedLocked, false);
    assert.deepEqual(saved.manualShift, { lockedHours: 12 });
    assert.ok(Math.abs(saved.oee.availability - 1) < 1e-9, "worked out on the 8 h typed");
    assert.equal(saved.review.status, "pending");
    assert.deepEqual(saved.review.flagged, []);
    assert.deepEqual(saved.review.manualShift, { hours: 8, lockedHours: 12 });
    assert.equal(res.payload.sentToReview, true);
    assert.deepEqual(logs.map((l) => l.action), ["create", "flagged"]);
    assert.equal(logs[1].remark, "Manual Operator Shift: 8:00 hr (locked at 12:00 hr)");
  });
});

test("manual shift: refused while the process doesn't allow it; without the tick the lock applies as before", async () => {
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12 } }, async ({ entries }) => {
    const refused = await call(saveRow, { body: body({ plannedOperatorShiftHours: 8, manualShift: true }) });
    assert.equal(refused.statusCode, 400);
    assert.match(refused.payload.message, /Manual Operator Planned Shift is turned off/);
    assert.equal(entries.length, 0);
    const locked = await call(saveRow, { body: body({ plannedOperatorShiftHours: 8 }) });
    assert.equal(locked.statusCode, 200, JSON.stringify(locked.payload));
    assert.equal(entries[0].plannedOperatorShiftHours, 12);
    assert.equal(entries[0].manualShift, undefined);
  });
});

test("manual shift: hours outside 0.25–24 are refused; on an unlocked process the tick changes nothing", async () => {
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12, manualShiftAllowed: true } }, async () => {
    const res = await call(saveRow, { body: body({ plannedOperatorShiftHours: 30, manualShift: true }) });
    assert.equal(res.statusCode, 400);
    assert.match(res.payload.message, /at least 0\.25 and at most 24/);
  });
  await withWorld({ process: { plannedShiftLocked: false, plannedShiftHours: 12, manualShiftAllowed: true } }, async ({ entries }) => {
    const res = await call(saveRow, { body: body({ plannedOperatorShiftHours: 8, manualShift: true, actualQty: 480, okQty: 480 }) });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    assert.equal(entries[0].plannedOperatorShiftHours, 8);
    assert.equal(entries[0].manualShift, undefined, "typed hours are normal on an unlocked process");
    assert.equal(entries[0].review, undefined);
  });
});

test("manual shift: approved stays approved on an edit that keeps the hours; new hours go back to review; unticking returns to the lock", async () => {
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12, manualShiftAllowed: true } }, async ({ entries, processes, logs }) => {
    await call(saveRow, { body: body({ plannedOperatorShiftHours: 8, manualShift: true, actualQty: 480, okQty: 480 }) });
    const id = entries[0]._id;
    const ok = await call(decide, { params: { sheet: "cnc", id }, body: { decision: "approved", remark: "8 h shift that day", flaggedAt: entries[0].review.flaggedAt } });
    assert.equal(ok.statusCode, 200, JSON.stringify(ok.payload));
    assert.equal(entries[0].review.status, "approved");

    // A remark-only edit keeps the decision.
    await call(saveRow, { body: body({ _id: id, slot: 1, plannedOperatorShiftHours: 8, manualShift: true, actualQty: 480, okQty: 480, remarks: "x" }) });
    assert.equal(entries[0].review.status, "approved");

    // Even after the process stops allowing it, the entry may keep its approved hours unchanged…
    processes[0].manualShiftAllowed = false;
    const kept = await call(saveRow, { body: body({ _id: id, slot: 1, plannedOperatorShiftHours: 8, manualShift: true, actualQty: 480, okQty: 480, remarks: "y" }) });
    assert.equal(kept.statusCode, 200, JSON.stringify(kept.payload));
    assert.equal(entries[0].review.status, "approved");
    // …but not new manual hours.
    const changed = await call(saveRow, { body: body({ _id: id, slot: 1, plannedOperatorShiftHours: 9, manualShift: true, actualQty: 480, okQty: 480 }) });
    assert.equal(changed.statusCode, 400);
    processes[0].manualShiftAllowed = true;

    // New hours: pending again.
    await call(saveRow, { body: body({ _id: id, slot: 1, plannedOperatorShiftHours: 9, manualShift: true, actualQty: 480, okQty: 480 }) });
    assert.equal(entries[0].review.status, "pending");
    assert.deepEqual(entries[0].review.manualShift, { hours: 9, lockedHours: 12 });

    // Unticked: back on the lock's 12 h. 480 pieces in 8 h on 12 h is 66.7% Availability — fine, so the review clears.
    await call(saveRow, { body: body({ _id: id, slot: 1, plannedOperatorShiftHours: 9, actualQty: 480, okQty: 480 }) });
    assert.equal(entries[0].plannedOperatorShiftHours, 12);
    assert.equal(entries[0].plannedLocked, true);
    assert.equal(entries[0].manualShift, undefined);
    assert.equal(entries[0].review, undefined);
    assert.match(logs.at(-1).remark, /Back on the locked Planned Operator Shift/);
  });
});

test("manual shift: \"apply current shift\" replaces a manual shift with the process's own and drops the manual reason", async () => {
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12, manualShiftAllowed: true } }, async ({ entries }) => {
    await call(saveRow, { body: body({ plannedOperatorShiftHours: 8, manualShift: true, actualQty: 480, okQty: 480 }) });
    const id = entries[0]._id;
    const res = await call(applyShift, { user: ADMIN_OP, params: { sheet: "cnc", id } });
    assert.equal(res.statusCode, 200, JSON.stringify(res.payload));
    assert.equal(entries[0].plannedOperatorShiftHours, 12);
    assert.equal(entries[0].manualShift, undefined);
    assert.equal(entries[0].review, undefined, "66.7% Availability on 12 h is fine — nothing left to review");
  });
});

test("manual shift: the Process Master tick is saved and logged — only by whoever may lock / unlock the shift", async () => {
  const realFindOne = ShiftLockAccess.findOne;
  ShiftLockAccess.findOne = () => ({ select: () => ({ lean: async () => null }) });
  await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12 } }, async ({ processes, logs }) => {
    const denied = await call(updateProcess, { user: OTHER_OP, params: { processId: PROCESS }, body: { processName: "CNC", plannedShiftLocked: true, plannedShiftHours: 12, manualShiftAllowed: true } });
    assert.equal(denied.statusCode, 403);
    assert.notEqual(processes[0].manualShiftAllowed, true);
    const allowed = await call(updateProcess, { user: ADMIN_OP, params: { processId: PROCESS }, body: { processName: "CNC", plannedShiftLocked: true, plannedShiftHours: 12, manualShiftAllowed: true } });
    assert.equal(allowed.statusCode, 200, JSON.stringify(allowed.payload));
    assert.equal(processes[0].manualShiftAllowed, true);
    const log = logs.at(-1);
    assert.equal(log.changes[0].from, "Locked — 12 hr");
    assert.equal(log.changes[0].to, "Locked — 12 hr · manual shift allowed on entries");
  });
  ShiftLockAccess.findOne = realFindOne;
});

test("manual shift: the reason, the notification title and the save flags", () => {
  const { reasonText, reviewTitle } = require("../utils/entryAudit");
  const { copyShiftFlags } = require("../utils/plannedShift");
  const manual = { hours: 7.5, lockedHours: 12 };
  assert.equal(reasonText([], manual), "Manual Operator Shift: 7:30 hr (locked at 12:00 hr)");
  assert.equal(reasonText([{ metric: "performance", value: 1.2 }], manual), "Manual Operator Shift: 7:30 hr (locked at 12:00 hr) · Over 100%: Performance 120.0%");
  assert.equal(reviewTitle([], manual), "Manual Operator Shift — review needed");
  assert.equal(reviewTitle([{ metric: "performance", value: 1.2 }], manual), "Manual Operator Shift and OEE figures — review needed");
  assert.equal(reviewTitle([{ metric: "performance", value: 1.2 }]), "OEE above 100% — review needed");
  const set = {};
  const unset = {};
  copyShiftFlags({ plannedLocked: false, manualShift: { lockedHours: 12 } }, set, unset);
  assert.deepEqual(set, { plannedLocked: false, manualShift: { lockedHours: 12 } });
  assert.deepEqual(unset, {});
  const set2 = {};
  const unset2 = {};
  copyShiftFlags({ manualShift: true }, set2, unset2);
  assert.deepEqual(set2, {}, "a bare request flag is never stored");
  assert.deepEqual(unset2, { plannedLocked: "", manualShift: "" });
});

// ── Held entries count only once approved; approvers are reminded ───────────

test("totals: an entry held for OEE Review (pending or rejected) is not counted; approved and never-held ones are", () => {
  const { isCounted, heldCounts, COUNTED_FILTER } = require("../utils/countedEntries");
  const rows = [{}, { review: { status: "approved" } }, { review: { status: "pending" } }, { review: { status: "rejected" } }, { review: { status: "pending" } }];
  assert.deepEqual(rows.map(isCounted), [true, true, false, false, false]);
  assert.deepEqual(heldCounts(rows), { pending: 2, rejected: 1 });
  assert.deepEqual(COUNTED_FILTER, { "review.status": { $nin: ["pending", "rejected"] } });
});

test("summary mail: says how many entries were left out for OEE Review", () => {
  const { heldNote } = require("../jobs/summaryMail");
  assert.equal(heldNote({ held: { pending: 0, rejected: 0 } }), "");
  assert.equal(heldNote({}), "");
  assert.equal(
    heldNote({ held: { pending: 3, rejected: 1 } }),
    "Not counted: 3 entries waiting for OEE Review approval and 1 entry rejected in OEE Review. An entry held for OEE Review counts in these totals only once its approver approves it.",
  );
});

test("reminders: 4 h after review, then 8 h later, then 12 h later — three in 24 h, none once decided", () => {
  const { nextReminderAt } = require("../jobs/reviewReminders");
  const H = 3600000;
  const t0 = Date.UTC(2026, 11, 23, 6, 0);
  const flaggedAt = new Date(t0);
  assert.equal(nextReminderAt({ status: "pending", flaggedAt }), t0 + 4 * H);
  assert.equal(nextReminderAt({ status: "pending", flaggedAt, remindersSent: 1, lastRemindedAt: new Date(t0 + 4 * H) }), t0 + 12 * H);
  assert.equal(nextReminderAt({ status: "pending", flaggedAt, remindersSent: 2, lastRemindedAt: new Date(t0 + 12 * H) }), t0 + 24 * H);
  assert.equal(nextReminderAt({ status: "pending", flaggedAt, remindersSent: 3, lastRemindedAt: new Date(t0 + 24 * H) }), null);
  assert.equal(nextReminderAt({ status: "approved", flaggedAt }), null);
  assert.equal(nextReminderAt({ status: "rejected", flaggedAt }), null);
});

test("reminders: each goes once to the process's approvers, at hours 4, 12 and 24, and stops when decided", async () => {
  const { tick } = require("../jobs/reviewReminders");
  const { MODELS } = require("./oeeReview.controller");
  const saved = { ...MODELS };
  for (const k of Object.keys(MODELS)) if (k !== "cnc") delete MODELS[k];
  try {
    await withWorld({ process: { plannedShiftLocked: true, plannedShiftHours: 12, manualShiftAllowed: true, reviewApprovers: { operators: [OTHER_OP._id], roles: [] } } }, async ({ entries }) => {
      const sent = [];
      const realCreate = Notification.create;
      Notification.create = async (p) => (sent.push(p), { toObject: () => p });
      try {
        await call(saveRow, { user: ADMIN_OP, body: body({ plannedOperatorShiftHours: 8, manualShift: true, actualQty: 480, okQty: 480 }) });
        sent.length = 0; // the "review needed" notification itself
        const t0 = new Date(entries[0].review.flaggedAt).getTime();
        const H = 3600000;
        assert.equal(await tick(new Date(t0 + 3.9 * H)), 0, "not before 4 h");
        assert.equal(await tick(new Date(t0 + 4 * H)), 1);
        assert.equal(await tick(new Date(t0 + 4.5 * H)), 0, "never twice");
        assert.equal(await tick(new Date(t0 + 11.9 * H)), 0);
        assert.equal(await tick(new Date(t0 + 12 * H)), 1);
        assert.equal(await tick(new Date(t0 + 24 * H)), 1);
        assert.equal(await tick(new Date(t0 + 100 * H)), 0, "three at most");
        assert.equal(entries[0].review.remindersSent, 3);
        assert.deepEqual(sent.map((n) => n.title), [
          "Reminder 1 of 3 — OEE Review approval pending",
          "Reminder 2 of 3 — OEE Review approval pending",
          "Reminder 3 of 3 — OEE Review approval pending",
        ]);
        assert.ok(sent.every((n) => n.recipientId === OTHER_OP._id && n.type === "oeeReview"), "to the approver");
        assert.match(sent[0].message, /Manual Operator Shift: 8:00 hr \(locked at 12:00 hr\)/);
        assert.match(sent[0].message, /not counted in the daily and weekly totals/);
        assert.equal(sent[0].referenceId.reminder, 1);

        // The login pop-up (GET /oee-review/reminders): the approver sees the entry
        // once, at its newest reminder, while it waits — and not after it is decided.
        const realFind = Notification.find;
        const stamped = sent.map((n, i) => ({ ...n, _id: newId(), createdAt: new Date(t0 + [4, 12, 24][i] * H) })).reverse();
        const chainOf = (v) => ({ sort: () => chainOf(v), limit: () => chainOf(v), lean: async () => v });
        Notification.find = (q) => chainOf(stamped.filter((n) => String(n.recipientId) === String(q.recipientId) && n.recipientModel === q.recipientModel && n.type === q.type));
        try {
          const mine = await call(myReminders, { user: OTHER_OP });
          assert.equal(mine.statusCode, 200);
          assert.equal(mine.payload.count, 1);
          const r = mine.payload.data[0];
          assert.deepEqual([r.sheet, r.sheetLabel, r.entry, r.reminder, r.of], ["cnc", "CNC", String(entries[0]._id), 3, 3]);
          assert.equal(r.title, "Reminder 3 of 3 — OEE Review approval pending");
          assert.equal(r.details.manualShift.hours, 8);
          assert.equal(new Date(r.waitingSince).getTime(), t0);
          assert.equal((await call(myReminders, { user: ADMIN_OP })).payload.count, 0, "someone never reminded sees nothing");
          await call(decide, { params: { sheet: "cnc", id: entries[0]._id }, body: { decision: "approved", remark: "ok", flaggedAt: entries[0].review.flaggedAt } });
          assert.equal((await call(myReminders, { user: OTHER_OP })).payload.count, 0, "gone once approved");
        } finally {
          Notification.find = realFind;
        }

        // A decided entry gets none: a fresh one, approved before 4 h.
        await call(saveRow, { user: ADMIN_OP, body: body({ machineOnTime: "17:00", machineOffTime: "19:00", plannedOperatorShiftHours: 3, manualShift: true, actualQty: 120, okQty: 120 }) });
        const second = entries[1];
        await call(decide, { params: { sheet: "cnc", id: second._id }, body: { decision: "approved", remark: "ok", flaggedAt: second.review.flaggedAt } });
        sent.length = 0;
        const t1 = new Date(second.review.flaggedAt).getTime();
        assert.equal(await tick(new Date(t1 + 30 * H)), 0);
        assert.equal(sent.length, 0);
      } finally {
        Notification.create = realCreate;
      }
    });
  } finally {
    Object.assign(MODELS, saved);
  }
});
