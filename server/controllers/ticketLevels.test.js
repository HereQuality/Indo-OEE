// Support tickets by Ticket level (2026-12-16): low-level tickets go to the
// approvers (high level), who close them or send them to Super Admin;
// approvers' and owners' own tickets go straight to Super Admin; owners watch
// every ticket without acting; a pop-up lists new tickets you haven't seen.
const test = require("node:test");
const assert = require("node:assert/strict");
const Ticket = require("../models/Ticket");
const OperatorRoles = require("../models/OperatorRoles");
const Operator = require("../models/Operator");
const User = require("../models/user.model");
const Notification = require("../models/Notification");
const lv = require("../utils/supportLevel");
const ctl = require("./ticket.controller");
const roles = require("./operatorRoles.controller");

const LOW = "64b0c0ffee0000000000a001", LOW2 = "64b0c0ffee0000000000a002", APPR = "64b0c0ffee0000000000b001", OWN = "64b0c0ffee0000000000c001", ADMIN = "64b0c0ffee0000000000d001";
const R_LOW = "64b0c0ffee0000000000e001", R_APPR = "64b0c0ffee0000000000e002", R_OWN = "64b0c0ffee0000000000e003";
const T1 = "64b0c0ffee0000000000f001";

const chain = (v) => { const c = { select: () => c, populate: () => c, sort: () => c, lean: async () => v, then: (r, j) => Promise.resolve(v).then(r, j) }; return c; };
const call = async (fn, req) => {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; } };
  await fn(req, res);
  return res;
};
const users = {
  low: { _id: LOW, roleType: "Operator", roleId: R_LOW, employeeName: "Anil" },
  approver: { _id: APPR, roleType: "Operator", roleId: R_APPR, employeeName: "Falguna" },
  owner: { _id: OWN, roleType: "Operator", roleId: R_OWN, employeeName: "Rajesh" },
  admin: { _id: ADMIN, roleType: "SuperAdmin", name: "HQEPL" },
};

// Roles: R_APPR = approver, R_OWN = owner, R_LOW never picked a level.
let levelRows;
let sent;
const setup = ({ approvers = true } = {}) => {
  levelRows = { [R_APPR]: approvers ? "approver" : undefined, [R_OWN]: "owner" };
  OperatorRoles.findOne = (q) => chain(levelRows[String(q.roleId)] ? { supportLevel: levelRows[String(q.roleId)] } : null);
  OperatorRoles.find = (q) => chain(Object.entries(levelRows).filter(([, l]) => l === q.supportLevel).map(([roleId]) => ({ roleId })));
  const people = [{ _id: APPR, roleId: R_APPR }, { _id: OWN, roleId: R_OWN }, { _id: LOW2, roleId: R_LOW }];
  Operator.find = (q) => chain(people.filter((p) => (q.roleId?.$in || []).map(String).includes(p.roleId)));
  User.find = () => chain([{ _id: ADMIN, name: "HQEPL" }]);
  sent = [];
  Notification.create = async (row) => { sent.push(row); return { toObject: () => row }; };
};
const ticketDoc = (fields) => ({
  _id: T1, ticketId: "TKT-2001", subject: "Login slow", priority: "Medium", status: "Pending", tier: "agent",
  raisedByModel: "Operator", raisedById: LOW, raisedByName: "Anil", forwardedByEmployeeId: null,
  messages: [{ senderId: LOW, message: "It is slow", isRead: false }], seenBy: [LOW],
  async save() { this.saved = true; return this; },
  ...fields,
});

test("who sees which tickets, per Ticket level", () => {
  assert.deepEqual(lv.scopeQuery("superadmin", ADMIN), { tier: "admin" });
  assert.deepEqual(lv.scopeQuery("owner", OWN), {});
  assert.deepEqual(lv.scopeQuery("low", LOW), { raisedById: LOW });
  assert.equal(lv.scopeQuery("approver", APPR).$or.length, 3);

  const lowTicket = ticketDoc();
  const forwarded = ticketDoc({ tier: "admin", forwardedByEmployeeId: APPR });
  const ownersOwn = ticketDoc({ tier: "admin", raisedById: OWN });
  // Approver: the low-level queue and what it forwarded, not an owner's own ticket.
  assert.equal(lv.canSee(lowTicket, "approver", APPR), true);
  assert.equal(lv.canSee(forwarded, "approver", APPR), true);
  assert.equal(lv.canSee(ownersOwn, "approver", APPR), false);
  // Super Admin: only what reached it.
  assert.equal(lv.canSee(lowTicket, "superadmin", ADMIN), false);
  assert.equal(lv.canSee(forwarded, "superadmin", ADMIN), true);
  assert.equal(lv.canSee(ownersOwn, "superadmin", ADMIN), true);
  // Owner: everything. Low level: only their own.
  [lowTicket, forwarded, ownersOwn].forEach((t) => assert.equal(lv.canSee(t, "owner", OWN), true));
  assert.equal(lv.canSee(lowTicket, "low", LOW), true);
  assert.equal(lv.canSee(lowTicket, "low", LOW2), false);
});

test("who acts: approvers on low-level tickets, Super Admin on its own, owners only watch", () => {
  const lowTicket = ticketDoc();
  const adminTicket = ticketDoc({ tier: "admin" });
  assert.equal(lv.canHandle(lowTicket, "approver"), true);
  assert.equal(lv.canHandle(adminTicket, "approver"), false);
  assert.equal(lv.canHandle(adminTicket, "superadmin"), true);
  assert.equal(lv.canHandle(lowTicket, "owner"), false);
  assert.equal(lv.canForward(lowTicket, "approver"), true);
  assert.equal(lv.canForward(ticketDoc({ status: "Closed" }), "approver"), false);
  assert.equal(lv.canForward(lowTicket, "owner"), false);
  assert.equal(lv.watchingOnly(lowTicket, "owner", OWN), true);
  assert.equal(lv.watchingOnly(ticketDoc({ raisedById: OWN }), "owner", OWN), false);
  // Waiting on me: the handler while unsolved; the raiser while asked to confirm.
  assert.equal(lv.needsMe(lowTicket, "approver", APPR), true);
  assert.equal(lv.needsMe(ticketDoc({ status: "Confirmation" }), "approver", APPR), false);
  assert.equal(lv.needsMe(ticketDoc({ status: "Confirmation" }), "low", LOW), true);
});

test("where a new ticket goes", () => {
  assert.equal(lv.tierForNewTicket("low", 2), "agent");
  assert.equal(lv.tierForNewTicket("low", 0), "admin"); // nobody to approve: straight to Super Admin
  assert.equal(lv.tierForNewTicket("approver", 2), "admin");
  assert.equal(lv.tierForNewTicket("owner", 2), "admin");
});

test("an owner's red dot is 'not opened yet', and watching never counts someone's messages", () => {
  const t = ticketDoc();
  assert.equal(lv.isUnreadFor(t, "owner", OWN), true);
  assert.equal(lv.isUnreadFor({ ...t, seenBy: [LOW, OWN] }, "owner", OWN), false);
  assert.equal(lv.isUnreadFor(t, "approver", APPR), true); // Anil's message is unread
  assert.equal(lv.isUnreadFor({ ...t, messages: [{ senderId: LOW, isRead: true }] }, "approver", APPR), false);
});

test("the pop-up lists unseen, unsolved tickets that came to me, High priority first", () => {
  assert.equal(lv.inboxQuery("low", LOW), null);
  assert.equal(lv.inboxQuery("approver", APPR).tier, "agent");
  assert.equal(lv.inboxQuery("superadmin", ADMIN).tier, "admin");
  assert.equal(lv.inboxQuery("owner", OWN).tier, undefined);
  const q = lv.inboxQuery("owner", OWN);
  assert.deepEqual(q.status.$in, ["Pending", "In Progress"]);
  assert.equal(q.seenBy.$ne, OWN);
  assert.equal(q.raisedById.$ne, OWN);
  const rows = [
    { ticketId: "A", priority: "Low", createdAt: "2026-12-16" },
    { ticketId: "B", priority: "High", createdAt: "2026-12-01" },
    { ticketId: "C", priority: "Medium", createdAt: "2026-12-10" },
    { ticketId: "D", priority: "High", createdAt: "2026-12-15" },
  ];
  assert.deepEqual(rows.sort(lv.byPriorityThenNewest).map((r) => r.ticketId), ["D", "B", "C", "A"]);
});

test("Ticket level comes from the role; none picked = low; Super Admin is its own", async () => {
  setup();
  assert.equal(await lv.supportLevelOf(users.admin), "superadmin");
  assert.equal(await lv.supportLevelOf(users.approver), "approver");
  assert.equal(await lv.supportLevelOf(users.owner), "owner");
  assert.equal(await lv.supportLevelOf(users.low), "low");
});

test("a low-level ticket waits for the approvers; approvers and owners are told", async () => {
  setup();
  let created;
  Ticket.create = async (doc) => (created = { ...doc, _id: T1, ticketId: "TKT-2001" });
  const res = await call(ctl.createTicket, { user: users.low, body: { subject: "Login slow", description: "It is slow", priority: "High" } });
  assert.equal(res.statusCode, 201);
  assert.equal(created.tier, "agent");
  assert.deepEqual(created.seenBy, [LOW]);
  assert.deepEqual(sent.map((n) => String(n.recipientId)).sort(), [APPR, OWN].sort());
  assert.match(sent[0].title, /to approve/);
  assert.equal(sent[0].type, "ticket");
});

test("with no approver set, a low-level ticket goes straight to Super Admin (and says so)", async () => {
  setup({ approvers: false });
  let created;
  Ticket.create = async (doc) => (created = { ...doc, _id: T1, ticketId: "TKT-2002" });
  await call(ctl.createTicket, { user: users.low, body: { subject: "x", description: "y" } });
  assert.equal(created.tier, "admin");
  assert.match(created.messages[1].message, /No approver is set/);
  assert.ok(sent.some((n) => String(n.recipientId) === ADMIN && n.recipientModel === "User"));
});

test("an approver's own ticket goes straight to Super Admin, High priority flagged", async () => {
  setup();
  let created;
  Ticket.create = async (doc) => (created = { ...doc, _id: T1, ticketId: "TKT-2003" });
  await call(ctl.createTicket, { user: users.approver, body: { subject: "x", description: "y", priority: "High" } });
  assert.equal(created.tier, "admin");
  const toAdmin = sent.find((n) => String(n.recipientId) === ADMIN);
  assert.match(toAdmin.title, /^High priority · New ticket TKT-2003/);
  assert.ok(sent.some((n) => String(n.recipientId) === OWN)); // owners watch everything
  assert.ok(!sent.some((n) => String(n.recipientId) === APPR)); // not told about their own ticket
  // Super Admin still can't raise one.
  assert.equal((await call(ctl.createTicket, { user: users.admin, body: { subject: "x", description: "y" } })).statusCode, 400);
});

test("owners watch: no reply, no close, no forward, and reading leaves others' messages unread", async () => {
  setup();
  const t = ticketDoc();
  Ticket.findById = async () => t;
  assert.equal((await call(ctl.replyToTicket, { user: users.owner, params: { id: T1 }, body: { message: "hi" } })).statusCode, 403);
  assert.equal((await call(ctl.closeTicket, { user: users.owner, params: { id: T1 }, body: {} })).statusCode, 403);
  assert.equal((await call(ctl.forwardTicket, { user: users.owner, params: { id: T1 } })).statusCode, 403);
  let marked;
  Ticket.updateMany = async (filter, update, opts) => { marked = { filter, update, opts }; return { modifiedCount: 1 }; };
  const res = await call(ctl.markMessagesAsRead, { user: users.owner, params: { id: T1 } });
  assert.equal(res.payload.updated, false);
  assert.equal(t.messages[0].isRead, false);
  assert.equal(marked.update.$addToSet.seenBy, OWN);
  assert.equal(marked.opts.timestamps, false); // doesn't re-sort the list
});

test("an approver replies (Pending → In Progress), closes it internally, or forwards it", async () => {
  setup();
  let t = ticketDoc();
  Ticket.findById = async () => t;
  const reply = await call(ctl.replyToTicket, { user: users.approver, params: { id: T1 }, body: { message: "Looking" } });
  assert.equal(reply.statusCode, 200);
  assert.equal(t.status, "In Progress");

  const closed = await call(ctl.closeTicket, { user: users.approver, params: { id: T1 }, body: { note: "Cleared the cache" } });
  assert.equal(closed.statusCode, 200);
  assert.equal(t.status, "Closed");
  assert.equal(t.messages.at(-1).message, "Solved internally and closed this ticket: Cleared the cache");
  assert.ok(sent.some((n) => String(n.recipientId) === LOW && /closed/.test(n.title)));
  assert.equal((await call(ctl.closeTicket, { user: users.approver, params: { id: T1 }, body: {} })).statusCode, 400);
  assert.equal((await call(ctl.forwardTicket, { user: users.approver, params: { id: T1 } })).statusCode, 400); // closed

  t = ticketDoc();
  sent = [];
  const fwd = await call(ctl.forwardTicket, { user: users.approver, params: { id: T1 } });
  assert.equal(fwd.statusCode, 200);
  assert.equal(t.tier, "admin");
  assert.equal(String(t.forwardedByEmployeeId), APPR);
  assert.ok(sent.some((n) => String(n.recipientId) === ADMIN && /sent to you/.test(n.title)));
  // Once it's with Super Admin, the approver no longer handles it.
  assert.equal((await call(ctl.closeTicket, { user: users.approver, params: { id: T1 }, body: {} })).statusCode, 403);
  // A low-level person can't do any of it.
  t = ticketDoc();
  assert.equal((await call(ctl.closeTicket, { user: users.low, params: { id: T1 }, body: {} })).statusCode, 403);
  assert.equal((await call(ctl.forwardTicket, { user: users.low, params: { id: T1 } })).statusCode, 403);
  assert.equal((await call(ctl.startProgress, { user: users.low, params: { id: T1 } })).statusCode, 403);
});

test("Super Admin closes a ticket that reached it", async () => {
  setup();
  const t = ticketDoc({ tier: "admin", status: "In Progress" });
  Ticket.findById = async () => t;
  const res = await call(ctl.closeTicket, { user: users.admin, params: { id: T1 }, body: {} });
  assert.equal(res.statusCode, 200);
  assert.equal(t.messages.at(-1).message, "Closed this ticket.");
});

test("the raiser reopens instead of accepting: the handlers are told and it pops up for them again", async () => {
  setup();
  // A low-level ticket: the approvers handle it, owners watch.
  let t = ticketDoc({ status: "Confirmation", priority: "High", seenBy: [LOW, APPR, OWN] });
  Ticket.findById = async () => t;
  const res = await call(ctl.verifyTicket, { user: users.low, params: { id: T1 }, body: { action: "Reject", reason: "  Still slow after login  " } });
  assert.equal(res.statusCode, 200);
  assert.equal(t.status, "In Progress");
  assert.equal(t.messages.at(-1).message, "Not resolved yet: Still slow after login");
  assert.equal(t.reopenedByName, "Anil");
  assert.equal(t.reopenReason, "Still slow after login");
  assert.equal(t.reopenCount, 1);
  assert.ok(t.reopenedAt instanceof Date);
  assert.deepEqual(t.seenBy.map(String), [LOW], "unseen again for everyone else");
  assert.equal(lv.inboxQuery("approver", APPR).seenBy.$ne, APPR);
  assert.deepEqual(sent.map((n) => String(n.recipientId)).sort(), [APPR, OWN].sort());
  assert.ok(sent.every((n) => n.type === "ticket" && n.title === "High priority · Ticket TKT-2001 reopened"));
  assert.equal(sent[0].message, 'Anil did not accept the fix: "Still slow after login" · Login slow');

  // Reopened again with no reason; it reached Super Admin, so Super Admin is told.
  sent = [];
  t = ticketDoc({ status: "Confirmation", tier: "admin", reopenCount: 1 });
  await call(ctl.verifyTicket, { user: users.low, params: { id: T1 }, body: { action: "Reject" } });
  assert.equal(t.reopenCount, 2);
  assert.equal(t.messages.at(-1).message, "Not resolved yet — reopened.");
  assert.deepEqual(sent.map((n) => String(n.recipientId)).sort(), [ADMIN, OWN].sort());
  assert.equal(sent[0].title, "Ticket TKT-2001 reopened");
  assert.equal(sent[0].message, "Anil did not accept the fix · Login slow");

  // Accepting closes it quietly; only the raiser can do either.
  sent = [];
  t = ticketDoc({ status: "Confirmation", seenBy: [LOW, APPR] });
  assert.equal((await call(ctl.verifyTicket, { user: users.approver, params: { id: T1 }, body: { action: "Reject" } })).statusCode, 403);
  await call(ctl.verifyTicket, { user: users.low, params: { id: T1 }, body: { action: "Accept" } });
  assert.equal(t.status, "Closed");
  assert.equal(t.reopenedAt, undefined);
  assert.deepEqual(t.seenBy, [LOW, APPR]);
  assert.deepEqual(sent, []);

  // The pop-up gets what it needs to say "Reopened".
  let fields;
  Ticket.find = () => { const c = chain([]); c.select = (f) => { fields = f; return c; }; return c; };
  await call(ctl.getInbox, { user: users.approver });
  for (const f of ["reopenedAt", "reopenedByName", "reopenReason", "reopenCount"]) assert.match(fields, new RegExp(`\\b${f}\\b`));
});

test("the list says what's mine to do; the pop-up only lists my unseen queue", async () => {
  setup();
  let asked;
  Ticket.find = (q) => { asked = q; return chain([ticketDoc(), ticketDoc({ _id: "x2", status: "Confirmation" })]); };
  const list = await call(ctl.getTickets, { user: users.approver });
  assert.equal(list.payload.level, "approver");
  assert.deepEqual(list.payload.data.map((r) => r.needsMe), [true, false]);
  assert.equal(list.payload.data[0].messages, undefined);
  assert.equal(list.payload.data[0].seenBy, undefined);

  Ticket.find = (q) => { asked = q; return chain([{ ticketId: "L", priority: "Low" }, { ticketId: "H", priority: "High" }]); };
  const inbox = await call(ctl.getInbox, { user: users.approver });
  assert.equal(asked.tier, "agent");
  assert.deepEqual(inbox.payload.data.map((r) => r.ticketId), ["H", "L"]);
  assert.equal(inbox.payload.count, 2);
  // Low level: nothing comes to them, no lookup.
  const none = await call(ctl.getInbox, { user: users.low });
  assert.deepEqual(none.payload.data, []);

  let marked;
  Ticket.updateMany = async (filter, update) => { marked = { filter, update }; return { modifiedCount: 1 }; };
  await call(ctl.markInboxSeen, { user: users.admin, body: { ids: [T1, "not-an-id"] } });
  assert.equal(marked.filter.$and[0].tier, "admin"); // only within my own pop-up
  assert.deepEqual(marked.filter.$and[1]._id.$in, [T1]);
  assert.equal(marked.update.$addToSet.seenBy, ADMIN);
});

test("Manage Role saves a known Ticket level and ignores anything else", async () => {
  require("../models/AuditLog").create = async (row) => row;
  require("../models/RoleMaster").find = () => chain([]);
  require("../models/MenuMaster").find = () => chain([]);
  require("../models/MenuGroupMaster").find = () => chain([]);
  OperatorRoles.findOne = () => chain({ roleId: R_LOW, roles: [], isActive: true });
  let update;
  OperatorRoles.findOneAndUpdate = async (q, u) => { update = u; return { _id: "x", roleId: R_LOW, roles: [], ...u }; };
  await call(roles.updateOperatorRoles, { user: users.admin, params: { roleId: R_LOW }, body: { roles: [], supportLevel: "approver" } });
  assert.equal(update.supportLevel, "approver");
  await call(roles.updateOperatorRoles, { user: users.admin, params: { roleId: R_LOW }, body: { roles: [], supportLevel: "boss" } });
  assert.equal("supportLevel" in update, false);
});
