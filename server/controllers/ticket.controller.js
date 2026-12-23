const mongoose = require("mongoose");
const Ticket = require("../models/Ticket");
const lv = require("../utils/supportLevel");
const { createNotificationForMany } = require("../services/notification.service");
const { emitMessageToTicket, emitTicketUpdated, getSocketIo } = require("../socket");

/**
 * controllers/ticket.controller.js
 * ───────────────────────────────────
 * Who sees and does what comes from each role's "Ticket level" (Manage Role,
 * utils/supportLevel.js): low-level tickets wait for the approvers, who close
 * them or send them to Super Admin; approvers' and owners' own tickets go
 * straight to Super Admin; owners watch every ticket.
 *
 * Status workflow:
 *   Pending -> In Progress -> Confirmation -> Closed
 *
 *   - Pending -> In Progress: the handler (an approver for an "agent" tier
 *     ticket, Super Admin for an "admin" tier ticket) starts work, or replies.
 *   - In Progress -> Confirmation: the handler asks the raiser to confirm.
 *   - Confirmation -> Closed / In Progress: ONLY the raiser accepts or
 *     rejects (verifyTicket).
 *   - Any -> Closed: the handler closes it directly (closeTicket) — an
 *     approver solving it internally, or Super Admin.
 */

// Who is making this request, in the shape everything below needs.
const identify = async (req) => {
  const isAdmin = req.user.roleType === "SuperAdmin";
  return {
    isAdmin,
    level: await lv.supportLevelOf(req.user),
    model: isAdmin ? "User" : "Operator",
    id: String(req.user._id),
    name: isAdmin ? req.user.name || "Admin" : req.user.employeeName,
  };
};

const files = (req) => (req.files || []).map((f) => f.path || f.secure_url).filter(Boolean);
const systemNote = (who, message) => ({ senderModel: who.model, senderId: who.id, senderName: who.name, message, attachments: [], isSystem: true });

// The ticket's bell notification: links to the Support page (client
// utils/notifications.js maps type "ticket" there). Never blocks the request.
const notify = async (recipients, title, message, ticket, exceptId) => {
  try {
    const seen = new Set([String(exceptId || "")]);
    const list = recipients.filter((r) => r?.id && !seen.has(String(r.id)) && seen.add(String(r.id)));
    if (list.length) await createNotificationForMany(list, title, message, "ticket", { ticket: String(ticket._id), ticketId: ticket.ticketId });
  } catch (error) {
    console.error("Error sending ticket notification:", error);
  }
};
const asOperators = (people) => people.map((p) => ({ model: "Operator", id: String(p._id) }));
const asUsers = (people) => people.map((p) => ({ model: "User", id: String(p._id) }));
const highFirst = (t) => (t.priority === "High" ? "High priority · " : "");

// Nobody else's messages get marked read and nothing re-sorts: seenBy only
// feeds the pop-up and an owner's red dot.
const markSeen = (filter, me) => Ticket.updateMany(filter, { $addToSet: { seenBy: me } }, { timestamps: false });

// Shape a ticket row for the list: no thread, plus what this person sees.
const listRow = (t, who) => {
  const { messages, seenBy, ...rest } = t;
  return {
    ...rest,
    hasUnread: lv.isUnreadFor(t, who.level, who.id),
    needsMe: lv.needsMe(t, who.level, who.id),
    watching: lv.watchingOnly(t, who.level, who.id),
  };
};

const refreshAll = () => {
  const io = getSocketIo();
  if (io) io.emit("refresh_unread_count");
};

// ── Create a new ticket ──────────────────────────────────────────────────
exports.createTicket = async (req, res) => {
  try {
    const { subject, description, priority, platform } = req.body;
    if (!subject || !description) {
      return res.status(400).json({ isOk: false, message: "Subject and description are required" });
    }

    const who = await identify(req);

    // Super Admin has nobody to raise a ticket TO.
    if (who.isAdmin) {
      return res.status(400).json({ isOk: false, message: "SuperAdmin doesn't raise support tickets." });
    }

    const [approvers, owners] = await Promise.all([lv.peopleAtLevel("approver"), lv.peopleAtLevel("owner")]);
    const tier = lv.tierForNewTicket(who.level, approvers.length);
    const attachments = files(req);

    const messages = [{ senderModel: who.model, senderId: who.id, senderName: who.name, message: description, attachments, isRead: false }];
    if (who.level === "low" && tier === "admin") {
      messages.push(systemNote(who, "No approver is set in Manage Role, so this ticket went straight to Super Admin."));
    }

    const ticket = await Ticket.create({
      subject,
      description,
      priority: priority || "Medium",
      platform: platform || "Web",
      tier,
      attachments,
      raisedByModel: who.model,
      raisedById: who.id,
      raisedByName: who.name,
      messages,
      seenBy: [who.id],
    });

    const line = `${who.name}: ${subject} · ${ticket.priority} priority`;
    if (tier === "agent") {
      await notify([...asOperators(approvers), ...asOperators(owners)], `New ticket ${ticket.ticketId} to approve`, line, ticket, who.id);
    } else {
      await notify(asUsers(await lv.superAdmins()), `${highFirst(ticket)}New ticket ${ticket.ticketId}`, line, ticket, who.id);
      await notify(asOperators(owners), `New ticket ${ticket.ticketId}`, `${line} · sent to Super Admin`, ticket, who.id);
    }
    refreshAll();

    res.status(201).json({ isOk: true, data: ticket });
  } catch (error) {
    console.error("Error creating ticket:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// ── List tickets, scoped to who's asking ─────────────────────────────────
exports.getTickets = async (req, res) => {
  try {
    const who = await identify(req);
    const tickets = await Ticket.find(lv.scopeQuery(who.level, who.id)).sort({ createdAt: -1 }).lean();
    res.json({ isOk: true, level: who.level, data: tickets.map((t) => listRow(t, who)) });
  } catch (error) {
    console.error("Error fetching tickets:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// ── One ticket, full thread ──────────────────────────────────────────────
exports.getTicketDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const who = await identify(req);

    const ticket = await Ticket.findById(id).lean();
    if (!ticket) return res.status(404).json({ isOk: false, message: "Ticket not found" });
    if (!lv.canSee(ticket, who.level, who.id)) return res.status(403).json({ isOk: false, message: "Access denied" });

    // Opening it counts as seen for the pop-up.
    if (!lv.hasSeen(ticket, who.id)) markSeen({ _id: ticket._id }, who.id).catch(() => {});

    const { seenBy, ...rest } = ticket;
    res.json({ isOk: true, level: who.level, data: { ...rest, watching: lv.watchingOnly(ticket, who.level, who.id) } });
  } catch (error) {
    console.error("Error fetching ticket details:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// ── Reply ─────────────────────────────────────────────────────────────────
exports.replyToTicket = async (req, res) => {
  try {
    const { id } = req.params;
    const { message } = req.body;
    if (!message) return res.status(400).json({ isOk: false, message: "Message cannot be empty" });

    const who = await identify(req);
    const ticket = await Ticket.findById(id);
    if (!ticket) return res.status(404).json({ isOk: false, message: "Ticket not found" });
    if (!lv.canSee(ticket, who.level, who.id)) return res.status(403).json({ isOk: false, message: "Access denied" });
    if (lv.watchingOnly(ticket, who.level, who.id)) {
      return res.status(403).json({ isOk: false, message: "Owners can watch this ticket but not reply to it." });
    }

    ticket.messages.push({ senderModel: who.model, senderId: who.id, senderName: who.name, message, attachments: files(req), isRead: false });

    // First response from the handler moves it out of Pending.
    let statusChanged = false;
    const raiser = lv.isRaiser(ticket, who.id);
    if (lv.canHandle(ticket, who.level) && !raiser && ticket.status === "Pending") {
      ticket.status = "In Progress";
      statusChanged = true;
    }

    await ticket.save();
    emitMessageToTicket(id, ticket.messages[ticket.messages.length - 1]);
    if (statusChanged) emitTicketUpdated(id);

    // The queues are shared (every approver / Super Admin, owners watching),
    // so nudge every badge, not just the raiser's.
    refreshAll();

    res.json({ isOk: true, data: ticket });
  } catch (error) {
    console.error("Error replying to ticket:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// ── Approver sends a low-level ticket up to Super Admin ──────────────────
exports.forwardTicket = async (req, res) => {
  try {
    const { id } = req.params;
    const who = await identify(req);

    if (who.isAdmin) return res.status(400).json({ isOk: false, message: "Already with SuperAdmin." });
    if (who.level !== "approver") {
      return res.status(403).json({ isOk: false, message: "Only an approver (high level) can send a ticket to Super Admin." });
    }

    const ticket = await Ticket.findById(id);
    if (!ticket) return res.status(404).json({ isOk: false, message: "Ticket not found" });
    if (ticket.tier === "admin") return res.status(400).json({ isOk: false, message: "This ticket is already with SuperAdmin." });
    if (ticket.status === "Closed") return res.status(400).json({ isOk: false, message: "This ticket is already closed." });

    ticket.tier = "admin";
    ticket.forwardedByEmployeeId = who.id;
    ticket.forwardedByName = who.name;
    ticket.forwardedAt = new Date();
    ticket.messages.push(systemNote(who, "Forwarded this ticket to SuperAdmin."));
    await ticket.save();

    emitMessageToTicket(id, ticket.messages[ticket.messages.length - 1]);
    emitTicketUpdated(id); // tier/ownership actually changed — worth a refetch
    await notify(
      asUsers(await lv.superAdmins()),
      `${highFirst(ticket)}Ticket ${ticket.ticketId} sent to you`,
      `${who.name} sent ${ticket.raisedByName}'s ticket: ${ticket.subject}`,
      ticket,
      who.id,
    );
    refreshAll();

    res.json({ isOk: true, data: ticket });
  } catch (error) {
    console.error("Error forwarding ticket:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// One status change by the handler: checks, system note, save, live updates.
const handlerStep = (from, to, note, failMessage) => async (req, res) => {
  try {
    const { id } = req.params;
    const who = await identify(req);
    const ticket = await Ticket.findById(id);
    if (!ticket) return res.status(404).json({ isOk: false, message: "Ticket not found" });

    if (!lv.canHandle(ticket, who.level)) return res.status(403).json({ isOk: false, message: "You can't update this ticket." });
    if (ticket.status !== from) return res.status(400).json({ isOk: false, message: failMessage(ticket) });

    ticket.status = to;
    ticket.messages.push(systemNote(who, note));
    await ticket.save();

    emitMessageToTicket(id, ticket.messages[ticket.messages.length - 1]);
    emitTicketUpdated(id);
    const io = getSocketIo();
    if (io) io.to(String(ticket.raisedById)).emit("refresh_unread_count");

    res.json({ isOk: true, data: ticket });
  } catch (error) {
    console.error(`Error moving ticket to ${to}:`, error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// ── Handler starts work: Pending -> In Progress ──────────────────────────
exports.startProgress = handlerStep("Pending", "In Progress", "Started working on this ticket.", (t) => `Ticket is already ${t.status}.`);

// ── Handler asks for confirmation: In Progress -> Confirmation ──────────
exports.askForConfirmation = handlerStep(
  "In Progress",
  "Confirmation",
  "Marked this ticket as resolved — waiting for confirmation.",
  () => "Ticket must be In Progress first.",
);

// ── Handler closes it directly (an approver solving it internally) ──────
exports.closeTicket = async (req, res) => {
  try {
    const { id } = req.params;
    const note = String(req.body?.note || "").trim();
    const who = await identify(req);
    const ticket = await Ticket.findById(id);
    if (!ticket) return res.status(404).json({ isOk: false, message: "Ticket not found" });

    if (!lv.canHandle(ticket, who.level)) return res.status(403).json({ isOk: false, message: "You can't close this ticket." });
    if (ticket.status === "Closed") return res.status(400).json({ isOk: false, message: "This ticket is already closed." });

    const how = who.level === "approver" ? "Solved internally and closed this ticket" : "Closed this ticket";
    ticket.status = "Closed";
    ticket.messages.push(systemNote(who, note ? `${how}: ${note}` : `${how}.`));
    await ticket.save();

    emitMessageToTicket(id, ticket.messages[ticket.messages.length - 1]);
    emitTicketUpdated(id);
    if (ticket.raisedByModel === "Operator") {
      await notify([{ model: "Operator", id: String(ticket.raisedById) }], `Ticket ${ticket.ticketId} closed`, `${who.name} closed your ticket: ${ticket.subject}`, ticket, who.id);
    }
    refreshAll();

    res.json({ isOk: true, data: ticket });
  } catch (error) {
    console.error("Error closing ticket:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// The raiser did not accept the fix: whoever handles the ticket (approvers on
// the low-level queue, Super Admin on its own) and the owners watching hear
// it — on the bell, and the notification pops their "tickets for you" pop-up.
const reopenedText = (ticket) =>
  `${ticket.reopenedByName || ticket.raisedByName} did not accept the fix${ticket.reopenReason ? `: "${ticket.reopenReason}"` : ""} · ${ticket.subject}`;
const notifyReopened = async (ticket, who) => {
  const [handlers, owners] = await Promise.all([
    ticket.tier === "admin" ? lv.superAdmins().then(asUsers) : lv.peopleAtLevel("approver").then(asOperators),
    lv.peopleAtLevel("owner").then(asOperators),
  ]);
  await notify([...handlers, ...owners], `${highFirst(ticket)}Ticket ${ticket.ticketId} reopened`, reopenedText(ticket), ticket, who.id);
};

// ── Raiser verifies: Confirmation -> Closed (Accept) or In Progress (Reject) ─
exports.verifyTicket = async (req, res) => {
  try {
    const { id } = req.params;
    const { action, reason } = req.body; // action: "Accept" | "Reject"
    const who = await identify(req);

    const ticket = await Ticket.findById(id);
    if (!ticket) return res.status(404).json({ isOk: false, message: "Ticket not found" });

    if (!lv.isRaiser(ticket, who.id)) {
      return res.status(403).json({ isOk: false, message: "Only the person who raised this ticket can verify it." });
    }
    if (ticket.status !== "Confirmation") {
      return res.status(400).json({ isOk: false, message: "This ticket isn't waiting for confirmation." });
    }

    if (action === "Accept") {
      ticket.status = "Closed";
      ticket.messages.push(systemNote(who, "Confirmed the fix — ticket closed."));
    } else if (action === "Reject") {
      const why = String(reason || "").trim();
      ticket.status = "In Progress";
      ticket.messages.push(systemNote(who, why ? `Not resolved yet: ${why}` : "Not resolved yet — reopened."));
      ticket.reopenedAt = new Date();
      ticket.reopenedByName = who.name;
      ticket.reopenReason = why;
      ticket.reopenCount = (ticket.reopenCount || 0) + 1;
      // Back in everyone else's "tickets for you" pop-up, marked Reopened.
      ticket.seenBy = [who.id];
    } else {
      return res.status(400).json({ isOk: false, message: "action must be Accept or Reject" });
    }

    await ticket.save();

    emitMessageToTicket(id, ticket.messages[ticket.messages.length - 1]);
    emitTicketUpdated(id);
    if (action === "Reject") await notifyReopened(ticket, who);
    refreshAll();

    res.json({ isOk: true, data: ticket });
  } catch (error) {
    console.error("Error verifying ticket:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// ── Delete: only the raiser, only while still Pending ────────────────────
exports.deleteTicket = async (req, res) => {
  try {
    const { id } = req.params;
    const who = await identify(req);
    const ticket = await Ticket.findById(id);
    if (!ticket) return res.status(404).json({ isOk: false, message: "Ticket not found" });

    if (!lv.isRaiser(ticket, who.id)) {
      return res.status(403).json({ isOk: false, message: "Only the ticket creator can delete it." });
    }

    // Once work has started, the ticket is a real record of what happened
    // (and who's handling it) — nobody can delete it past that point,
    // regardless of role. Only a still-Pending, untouched ticket can be
    // removed.
    if (ticket.status !== "Pending") {
      return res.status(400).json({ isOk: false, message: "This ticket is already in progress and can no longer be deleted." });
    }

    await Ticket.findByIdAndDelete(id);
    refreshAll();

    res.json({ isOk: true, message: "Ticket deleted." });
  } catch (error) {
    console.error("Error deleting ticket:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// ── Mark every message NOT from me as read ───────────────────────────────
exports.markMessagesAsRead = async (req, res) => {
  try {
    const { id } = req.params;
    const who = await identify(req);

    const ticket = await Ticket.findById(id);
    if (!ticket) return res.status(404).json({ isOk: false, message: "Ticket not found" });
    if (!lv.canSee(ticket, who.level, who.id)) return res.status(403).json({ isOk: false, message: "Access denied" });

    // An owner watching only marks it seen for themselves — the people
    // actually talking keep their unread messages.
    if (lv.watchingOnly(ticket, who.level, who.id)) {
      if (!lv.hasSeen(ticket, who.id)) {
        await markSeen({ _id: ticket._id }, who.id);
        const io = getSocketIo();
        if (io) io.to(who.id).emit("refresh_unread_count");
      }
      return res.json({ isOk: true, updated: false });
    }

    let updated = false;
    ticket.messages.forEach((msg) => {
      if (String(msg.senderId) !== who.id && !msg.isRead) {
        msg.isRead = true;
        updated = true;
      }
    });

    if (updated) {
      await ticket.save();
      const io = getSocketIo();
      if (io) {
        io.to(`ticket_${id}`).emit("messages_read", { ticketId: id, readBy: who.id });
        io.to(who.id).emit("refresh_unread_count");
      }
    }

    res.json({ isOk: true, updated });
  } catch (error) {
    console.error("Error marking messages as read:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// ── Unread count for the sidebar badge ────────────────────────────────────
exports.getUnreadTicketCount = async (req, res) => {
  try {
    const who = await identify(req);
    const tickets = await Ticket.find(lv.scopeQuery(who.level, who.id)).select("messages status raisedById tier seenBy").lean();
    const unreadCount = tickets.filter((t) => lv.isUnreadFor(t, who.level, who.id)).length;
    res.json({ isOk: true, unreadCount });
  } catch (error) {
    console.error("Error fetching unread count:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// ── The "new tickets for you" pop-up ─────────────────────────────────────
// Tickets that came to me and I haven't opened or dismissed yet, High
// priority first. Shown once after login, and again when a new one arrives.
const INBOX_FIELDS = "ticketId subject priority status tier platform raisedByName forwardedByName reopenedAt reopenedByName reopenReason reopenCount createdAt updatedAt";
exports.getInbox = async (req, res) => {
  try {
    const who = await identify(req);
    const query = lv.inboxQuery(who.level, who.id);
    const tickets = query ? await Ticket.find(query).select(INBOX_FIELDS).lean() : [];
    tickets.sort(lv.byPriorityThenNewest);
    res.json({ isOk: true, level: who.level, count: tickets.length, data: tickets.slice(0, 20) });
  } catch (error) {
    console.error("Error fetching ticket inbox:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};

// The pop-up was dismissed: these tickets (or, with no ids, every ticket in
// my pop-up) count as seen, so it won't list them again.
exports.markInboxSeen = async (req, res) => {
  try {
    const who = await identify(req);
    const query = lv.inboxQuery(who.level, who.id);
    if (!query) return res.json({ isOk: true, updated: 0 });
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((v) => mongoose.isValidObjectId(v)) : null;
    const filter = ids ? { $and: [query, { _id: { $in: ids } }] } : query;
    const result = await markSeen(filter, who.id);
    const io = getSocketIo();
    if (io) io.to(who.id).emit("refresh_unread_count");
    res.json({ isOk: true, updated: result?.modifiedCount || 0 });
  } catch (error) {
    console.error("Error marking ticket inbox seen:", error);
    res.status(500).json({ isOk: false, message: error.message });
  }
};
