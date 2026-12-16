// Support tickets by Ticket level: the page offers exactly what the server
// allows (server/utils/supportLevel.js).
import test from "node:test";
import assert from "node:assert/strict";
import { ticketAccess, sortTickets, ticketPlace } from "./ticketAccess.js";

const ME = "me", OTHER = "other";
const t = (fields) => ({ tier: "agent", status: "Pending", raisedById: OTHER, priority: "Medium", ...fields });

test("an approver handles low-level tickets: start, close, send to Super Admin", () => {
  const a = ticketAccess("approver", ME);
  assert.equal(a.canStart(t()), true);
  assert.equal(a.canClose(t({ status: "In Progress" })), true);
  assert.equal(a.canForward(t()), true);
  assert.equal(a.canForward(t({ status: "Closed" })), false);
  assert.equal(a.canClose(t({ tier: "admin" })), false); // already with Super Admin
  assert.equal(a.canReply(t()), true);
  assert.equal(a.canCreate, true);
});

test("an owner watches other people's tickets and acts only on their own", () => {
  const o = ticketAccess("owner", ME);
  const others = t({ status: "In Progress" });
  assert.equal(o.watching(others), true);
  assert.equal(o.canReply(others), false);
  assert.equal(o.canClose(others), false);
  assert.equal(o.canForward(others), false);
  const mine = t({ tier: "admin", raisedById: ME, status: "Confirmation" });
  assert.equal(o.watching(mine), false);
  assert.equal(o.needsMyVerification(mine), true);
  assert.equal(o.seesOthers, true);
});

test("Super Admin handles what reached it and never raises one; low level only their own", () => {
  const s = ticketAccess("superadmin", ME);
  assert.equal(s.canClose(t({ tier: "admin" })), true);
  assert.equal(s.canStart(t()), false);
  assert.equal(s.canCreate, false);
  const l = ticketAccess("low", ME);
  assert.equal(l.canStart(t({ raisedById: ME })), false);
  assert.equal(l.canDelete(t({ raisedById: ME })), true);
  assert.equal(l.seesOthers, false);
});

test("tickets waiting on me come first, High priority on top", () => {
  const rows = [
    { ticketId: "old-mine-low", needsMe: true, priority: "Low", updatedAt: "2026-12-16" },
    { ticketId: "newest", needsMe: false, priority: "High", updatedAt: "2026-12-17" },
    { ticketId: "mine-high", needsMe: true, priority: "High", updatedAt: "2026-12-01" },
  ];
  assert.deepEqual(sortTickets(rows).map((r) => r.ticketId), ["mine-high", "old-mine-low", "newest"]);
  assert.equal(ticketPlace(t()), "With approvers");
  assert.equal(ticketPlace(t({ tier: "admin" })), "With Super Admin");
  assert.equal(ticketPlace(t({ status: "Closed" })), "Closed");
});
