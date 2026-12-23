import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Modal, ModalHeader, ModalBody, ModalFooter, Button } from "reactstrap";
import { useNavigate, useParams } from "react-router-dom";
import { BellRing, ChevronRight, RotateCcw } from "lucide-react";
import { AuthContext } from "../../context/AuthContext";
import { useSocket } from "../../context/SocketContext";
import { getTicketInbox, markTicketInboxSeen } from "../../api/tickets.api";
import { toRolePath } from "../../utils/roleUrl";
import { isReopened, inboxShownKey, reopenedLine, inboxTitle } from "../../utils/ticketAccess";

/**
 * Components/Common/TicketInboxPopup.jsx
 * ────────────────────────────────────────
 * "New support tickets" pop-up for approvers (new low-level tickets to
 * approve), owners (new tickets anywhere) and Super Admin (tickets that reached
 * it), High priority first — server ticket.controller.js getInbox.
 *
 * Shows after login, and again the moment a new ticket notification arrives.
 * "Later" only hides it for this login (it comes back next time); "Mark as
 * seen", "Open Support" or opening a ticket stops it listing those tickets.
 *
 * A ticket whose raiser did not accept the fix and reopened it comes back
 * here, marked Reopened with their reason (server verifyTicket "Reject").
 */
// Tickets already shown this login (sign-out clears sessionStorage).
const SHOWN_KEY = "ticketInboxShown:";

const PRIORITY = { High: { bg: "#FEE2E2", fg: "#991B1B" }, Medium: { bg: "#FEF3C7", fg: "#92400E" }, Low: { bg: "#F3F4F6", fg: "#4B5563" } };
const INTRO = {
  superadmin: "These tickets reached you and need an answer.",
  approver: "Low-level tickets waiting for you. Close them when they're solved here, or send them to Super Admin.",
  owner: "New tickets from your team. You're watching them.",
};
const when = (v) => {
  const d = new Date(v);
  return isNaN(d) ? "" : d.toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

export default function TicketInboxPopup() {
  const navigate = useNavigate();
  const { roleSlug } = useParams();
  const { adminData } = useContext(AuthContext) || {};
  const { socket, connected } = useSocket() || {};
  const [inbox, setInbox] = useState(null); // { level, count, data }
  const [open, setOpen] = useState(false);
  const myId = adminData?._id;
  const key = `${SHOWN_KEY}${myId || ""}`;
  const busy = useRef(false);

  // Open only when something is listed that this login hasn't been shown yet.
  const check = useCallback(async () => {
    if (!myId || busy.current) return;
    busy.current = true;
    try {
      const res = await getTicketInbox();
      const data = res?.data?.data || [];
      const shown = new Set(JSON.parse(sessionStorage.getItem(key) || "[]"));
      setInbox({ level: res?.data?.level, count: res?.data?.count || data.length, data });
      if (data.some((t) => !shown.has(inboxShownKey(t)))) {
        data.forEach((t) => shown.add(inboxShownKey(t)));
        sessionStorage.setItem(key, JSON.stringify([...shown]));
        setOpen(true);
      } else if (!data.length) {
        setOpen(false);
      }
    } catch {
      /* no pop-up this time */
    } finally {
      busy.current = false;
    }
  }, [key, myId]);

  useEffect(() => { check(); }, [check]);

  useEffect(() => {
    if (!socket || !connected) return undefined;
    const onNew = (n) => { if (/ticket/i.test(String(n?.type || ""))) check(); };
    socket.on("new_notification", onNew);
    return () => socket.off("new_notification", onNew);
  }, [socket, connected, check]);

  const ids = (inbox?.data || []).map((t) => String(t._id));
  const markSeen = () => markTicketInboxSeen(ids).catch(() => {});
  const supportUrl = (ticketId) => `${toRolePath("/hqepl/support", roleSlug)}${ticketId ? `?ticket=${ticketId}` : ""}`;
  const go = (ticketId) => {
    setOpen(false);
    if (!ticketId) markSeen();
    navigate(supportUrl(ticketId));
  };

  if (!inbox?.data?.length) return null;
  const high = inbox.data.filter((t) => t.priority === "High").length;
  const reopened = inbox.data.filter(isReopened).length;
  const more = Math.max(0, inbox.count - inbox.data.length);

  return (
    <Modal isOpen={open} toggle={() => setOpen(false)} centered scrollable size="md" data-testid="ticket-inbox">
      <ModalHeader toggle={() => setOpen(false)} tag="div" className="w-100">
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <span className="d-inline-flex align-items-center justify-content-center rounded-circle"
            style={{ width: 32, height: 32, background: high ? "#FEE2E2" : "#EEF2FF", color: high ? "#B91C1C" : "#4F46E5" }}>
            <BellRing size={17} />
          </span>
          <span style={{ fontWeight: 700, fontSize: "1.02rem" }} data-testid="ticket-inbox-title">
            {inboxTitle(inbox.data, inbox.count)}
          </span>
          {reopened > 0 && (
            <span className="ticket-inbox__reopened-chip" data-testid="ticket-inbox-reopened">{reopened} reopened</span>
          )}
          {high > 0 && (
            <span style={{ background: "#FEE2E2", color: "#991B1B", fontSize: "0.7rem", fontWeight: 700, padding: "3px 9px", borderRadius: 999 }}>
              {high} High priority
            </span>
          )}
        </div>
      </ModalHeader>
      <ModalBody className="pt-2">
        <div className="text-muted mb-2" style={{ fontSize: "0.84rem" }}>{INTRO[inbox.level] || ""}</div>
        <div className="d-flex flex-column gap-2">
          {inbox.data.map((t) => {
            const p = PRIORITY[t.priority] || PRIORITY.Medium;
            return (
              <button key={t._id} type="button" onClick={() => go(t._id)} data-testid="ticket-inbox-row"
                className="text-start w-100 d-flex align-items-center gap-2 border rounded-3 px-3 py-2"
                style={{ background: "var(--bs-body-bg,#fff)", color: "inherit", borderLeft: `4px solid ${p.fg}`, cursor: "pointer" }}>
                <div className="flex-grow-1" style={{ minWidth: 0 }}>
                  <div className="d-flex align-items-center gap-2 flex-wrap">
                    <span style={{ fontWeight: 700, fontSize: "0.82rem" }}>{t.ticketId}</span>
                    <span style={{ background: p.bg, color: p.fg, fontSize: "0.66rem", fontWeight: 700, padding: "2px 8px", borderRadius: 999 }}>{t.priority}</span>
                    {isReopened(t) && (
                      <span className="ticket-inbox__reopened" data-testid="ticket-inbox-reopened-badge">
                        <RotateCcw size={11} /> Reopened{t.reopenCount > 1 ? ` ×${t.reopenCount}` : ""}
                      </span>
                    )}
                    {t.status !== "Pending" && <span className="text-muted" style={{ fontSize: "0.7rem" }}>{t.status}</span>}
                  </div>
                  <div style={{ fontWeight: 600, fontSize: "0.88rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.subject}</div>
                  <div className="text-muted" style={{ fontSize: "0.74rem" }}>
                    by {t.raisedByName}{t.forwardedByName ? ` · sent on by ${t.forwardedByName}` : ""} · {when(t.createdAt)}
                  </div>
                  {isReopened(t) && (
                    <div className="ticket-inbox__reopened-line" data-testid="ticket-inbox-reopened-line">
                      {reopenedLine(t)} · reopened {when(t.reopenedAt)}
                    </div>
                  )}
                </div>
                <ChevronRight size={16} className="text-muted flex-shrink-0" />
              </button>
            );
          })}
        </div>
        {more > 0 && <div className="text-muted mt-2" style={{ fontSize: "0.78rem" }}>+{more} more on the Support page</div>}
      </ModalBody>
      {/* Phone: Later + Mark as seen side by side, Open Support full width below. */}
      <ModalFooter className="ticket-inbox__foot gap-2">
        <Button color="light" className="border me-sm-auto" onClick={() => setOpen(false)} data-testid="ticket-inbox-later">Later</Button>
        <Button color="light" className="border" onClick={() => { setOpen(false); markSeen(); }} data-testid="ticket-inbox-seen">Mark as seen</Button>
        <Button color="primary" className="ticket-inbox__open" onClick={() => go(null)} data-testid="ticket-inbox-open">Open Support</Button>
      </ModalFooter>
    </Modal>
  );
}
