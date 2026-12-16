/**
 * utils/ticketAccess.js
 * ───────────────────────
 * Who may do what on a support ticket — the same rules as the server
 * (server/utils/supportLevel.js), so the page never offers an action the
 * server refuses. `level` comes back with the ticket list:
 *
 *   low        raises tickets; they wait for the approvers
 *   approver   "high level": closes low-level tickets or sends them to Super Admin
 *   owner      watches every ticket, acts only on their own
 *   superadmin handles every ticket that reached it
 */
export const LEVEL_LABELS = {
  low: "Low level",
  approver: "High level (approver)",
  owner: "Owner",
  superadmin: "Super Admin",
};

const PRIORITY_RANK = { High: 0, Medium: 1, Low: 2 };

export const ticketAccess = (level, myId) => {
  const me = String(myId || "");
  const isCreator = (t) => String(t?.raisedById || "") === me;
  const canHandle = (t) => (level === "superadmin" && t?.tier === "admin") || (level === "approver" && t?.tier === "agent");
  const watching = (t) => level === "owner" && !isCreator(t);
  const needsMyVerification = (t) => t?.status === "Confirmation" && isCreator(t);
  return {
    level,
    isCreator,
    canHandle,
    watching,
    needsMyVerification,
    canStart: (t) => canHandle(t) && t.status === "Pending",
    canAskConfirmation: (t) => canHandle(t) && t.status === "In Progress",
    canClose: (t) => canHandle(t) && t.status !== "Closed",
    canForward: (t) => level === "approver" && t?.tier === "agent" && t.status !== "Closed",
    canDelete: (t) => t?.status === "Pending" && isCreator(t),
    canReply: (t) => t?.status !== "Closed" && !needsMyVerification(t) && !watching(t),
    // Super Admin has nobody above to raise a ticket to.
    canCreate: level !== "superadmin",
    // Everyone but a low-level person sees other people's tickets.
    seesOthers: level === "approver" || level === "owner" || level === "superadmin",
  };
};

/** Waiting on me first (High priority on top), then the most recently updated. */
export const sortTickets = (list) =>
  [...list].sort(
    (a, b) =>
      (b.needsMe ? 1 : 0) - (a.needsMe ? 1 : 0) ||
      (a.needsMe && b.needsMe ? (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1) : 0) ||
      new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0),
  );

/** Where a ticket stands, in words, for the list and the detail header. */
export const ticketPlace = (t) => {
  if (t?.status === "Closed") return "Closed";
  return t?.tier === "admin" ? "With Super Admin" : "With approvers";
};
