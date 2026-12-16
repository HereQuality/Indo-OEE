const OperatorRoles = require("../models/OperatorRoles");
const Operator = require("../models/Operator");
const User = require("../models/user.model");

/**
 * utils/supportLevel.js
 * ───────────────────────
 * Support tickets are routed by "Ticket level", picked per role in Manage Role
 * (OperatorRoles.supportLevel):
 *
 *   low       — raises tickets; they go to the approvers first (tier "agent").
 *   approver  — "high level": sees every low-level ticket and closes it
 *               (solved internally) or sends it on to Super Admin. Their own
 *               tickets go straight to Super Admin (tier "admin").
 *   owner     — watches every ticket (reads the chat, never acts on someone
 *               else's). Their own tickets go straight to Super Admin.
 *
 * A role that never picked a level is "low". Super Admin is its own level: it
 * handles every ticket that reached it (tier "admin") and never raises one.
 *
 * The rules below are plain functions of (ticket, level, my id) so the list,
 * the unread count, the pop-up, the socket room check and every action share
 * one definition and can't drift apart.
 */
const LEVELS = ["low", "approver", "owner"];
const SUPER = "superadmin";
const OPEN_FOR_HANDLER = ["Pending", "In Progress"];

const idOf = (v) => String(v?._id || v || "");

const levelOfRole = async (roleId) => {
  if (!roleId) return "low";
  const row = await OperatorRoles.findOne({ roleId: idOf(roleId), isActive: { $ne: false } }).select("supportLevel").lean();
  return LEVELS.includes(row?.supportLevel) ? row.supportLevel : "low";
};

/** The ticket level of whoever is logged in (req.user, or an Operator doc). */
const supportLevelOf = async (user) => {
  if (!user) return "low";
  if (user.roleType === "SuperAdmin") return SUPER;
  return levelOfRole(user.roleId);
};

/** Every active Operator whose role has this ticket level. */
const peopleAtLevel = async (level) => {
  const roles = await OperatorRoles.find({ supportLevel: level, isActive: { $ne: false } }).select("roleId").lean();
  if (!roles.length) return [];
  return Operator.find({ roleId: { $in: roles.map((r) => r.roleId) }, isActive: { $ne: false } }).select("_id employeeName").lean();
};

const superAdmins = () => User.find({ roleType: "SuperAdmin", isActive: { $ne: false } }).select("_id name").lean();

// ── Rules ──────────────────────────────────────────────────────────────────

/** Mongo filter for the tickets this person may see. */
const scopeQuery = (level, me) => {
  if (level === SUPER) return { tier: "admin" };
  if (level === "owner") return {};
  if (level === "approver") return { $or: [{ tier: "agent" }, { raisedById: me }, { forwardedByEmployeeId: { $ne: null } }] };
  return { raisedById: me };
};

const isRaiser = (ticket, me) => idOf(ticket?.raisedById) === String(me);

/** The same rule as scopeQuery, for one ticket already in hand. */
const canSee = (ticket, level, me) => {
  if (!ticket) return false;
  if (level === SUPER) return ticket.tier === "admin";
  if (isRaiser(ticket, me)) return true;
  if (level === "owner") return true;
  if (level === "approver") return ticket.tier === "agent" || !!ticket.forwardedByEmployeeId;
  return false;
};

/** Start / ask for confirmation / close: approvers on the low-level queue, Super Admin on its own. */
const canHandle = (ticket, level) => (level === SUPER && ticket?.tier === "admin") || (level === "approver" && ticket?.tier === "agent");

/** Only approvers send a low-level ticket on to Super Admin. */
const canForward = (ticket, level) => level === "approver" && ticket?.tier === "agent" && ticket?.status !== "Closed";

/** An owner looking at someone else's ticket: reads it, never replies or acts. */
const watchingOnly = (ticket, level, me) => level === "owner" && !isRaiser(ticket, me);

const hasSeen = (ticket, me) => (ticket?.seenBy || []).some((id) => idOf(id) === String(me));

/** Waiting on me: a ticket I handle that isn't solved yet, or my own ticket asking me to confirm the fix. */
const needsMe = (ticket, level, me) =>
  (canHandle(ticket, level) && OPEN_FOR_HANDLER.includes(ticket.status)) || (ticket.status === "Confirmation" && isRaiser(ticket, me));

/**
 * Red dot. Someone I'm talking with: a message from them I haven't read, or my
 * own ticket waiting for my confirmation. An owner watching: a ticket they
 * haven't opened yet (watching never marks anyone's messages read).
 */
const isUnreadFor = (ticket, level, me) => {
  if (watchingOnly(ticket, level, me)) return !hasSeen(ticket, me);
  const unreadMsg = (ticket.messages || []).some((m) => idOf(m.senderId) !== String(me) && !m.isRead);
  return unreadMsg || (ticket.status === "Confirmation" && isRaiser(ticket, me));
};

/**
 * The pop-up: tickets that came to me and I haven't looked at yet. Approvers:
 * new low-level tickets. Super Admin: everything that reached it. Owners:
 * anyone's ticket. Only unsolved ones (Pending / In Progress); never my own.
 */
const inboxQuery = (level, me) => {
  const base = { status: { $in: OPEN_FOR_HANDLER }, raisedById: { $ne: me }, seenBy: { $ne: me } };
  if (level === SUPER) return { ...base, tier: "admin" };
  if (level === "approver") return { ...base, tier: "agent" };
  if (level === "owner") return base;
  return null; // low level: nothing comes to them
};

const PRIORITY_RANK = { High: 0, Medium: 1, Low: 2 };
const byPriorityThenNewest = (a, b) =>
  (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1) || new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0);

/** Where a new ticket goes: low level → approvers (Super Admin if no approver is set); others → Super Admin. */
const tierForNewTicket = (level, approverCount) => (level === "low" && approverCount > 0 ? "agent" : "admin");

module.exports = {
  LEVELS,
  SUPER,
  supportLevelOf,
  peopleAtLevel,
  superAdmins,
  scopeQuery,
  canSee,
  canHandle,
  canForward,
  watchingOnly,
  hasSeen,
  needsMe,
  isUnreadFor,
  inboxQuery,
  byPriorityThenNewest,
  tierForNewTicket,
  isRaiser,
};
