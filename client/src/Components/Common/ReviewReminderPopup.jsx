import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Modal, ModalBody, ModalFooter, Button } from "reactstrap";
import { useNavigate, useParams } from "react-router-dom";
import { BellRing, ChevronRight, Clock } from "lucide-react";
import { AuthContext } from "../../context/AuthContext";
import { useSocket } from "../../context/SocketContext";
import { getMyReviewReminders } from "../../api/oeeReview.api";
import { toRolePath } from "../../utils/roleUrl";
import NotificationDetails from "./NotificationDetails";
import { REMINDERS_INTRO, lastRemindersText, remindersHeadline } from "../../utils/reviewNotice";

/**
 * Components/Common/ReviewReminderPopup.jsx
 * ───────────────────────────────────────────
 * The OEE Review "approval pending" reminders (server jobs/reviewReminders.js —
 * 4 h after an entry goes to review, then 8 h and 12 h later) shown FULL SCREEN
 * at login, not only on the bell (the user's rule, 2026-12-23). Lists every
 * entry this approver was reminded about that is still waiting, at its newest
 * reminder ("Reminder 2 of 3"), with why it is held (server GET
 * /oee-review/reminders).
 *
 * Shows after login, and again the moment a new reminder arrives. "Later" only
 * hides it for this login (it comes back next time while the entries still
 * wait); approving, rejecting or editing an entry on OEE Review takes it off.
 */
// Reminders already shown this login (sign-out clears sessionStorage).
const SHOWN_KEY = "reviewRemindersShown:";

const when = (v) => {
  const d = new Date(v);
  return isNaN(d) ? "" : d.toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

// "Entry 2 · 23 Dec 2026" style line under the sheet's name.
const dayText = (date) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) return "";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
};

export default function ReviewReminderPopup() {
  const navigate = useNavigate();
  const { roleSlug } = useParams();
  const { adminData } = useContext(AuthContext) || {};
  const { socket, connected } = useSocket() || {};
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const myId = adminData?._id;
  const key = `${SHOWN_KEY}${myId || ""}`;
  const busy = useRef(false);

  // Open only when a reminder is listed that this login hasn't been shown yet.
  const check = useCallback(async () => {
    if (!myId || busy.current) return;
    busy.current = true;
    try {
      const res = await getMyReviewReminders();
      const data = res?.data?.data || [];
      const shown = new Set(JSON.parse(sessionStorage.getItem(key) || "[]"));
      setList(data);
      if (data.some((r) => !shown.has(String(r._id)))) {
        data.forEach((r) => shown.add(String(r._id)));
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

  // A reminder arriving while logged in opens it again.
  useEffect(() => {
    if (!socket || !connected) return undefined;
    const onNew = (n) => { if (n?.type === "oeeReview" && /^Reminder \d/.test(String(n?.title || ""))) check(); };
    socket.on("new_notification", onNew);
    return () => socket.off("new_notification", onNew);
  }, [socket, connected, check]);

  const openReview = () => {
    setOpen(false);
    navigate(toRolePath("/hqepl/production/oee-review", roleSlug));
  };

  if (!list.length) return null;
  const last = lastRemindersText(list);

  return (
    <Modal isOpen={open} toggle={() => setOpen(false)} fullscreen scrollable data-testid="review-reminders" contentClassName="review-reminders">
      <ModalBody className="review-reminders__body">
        <div className="review-reminders__inner">
          <div className="d-flex align-items-start gap-3 mb-2">
            <span className="review-reminders__icon flex-shrink-0">
              <BellRing size={24} />
            </span>
            <div className="flex-grow-1" style={{ minWidth: 0 }}>
              <h2 className="review-reminders__title mb-1" data-testid="review-reminders-title">
                {remindersHeadline(list.length)}
              </h2>
              <div className="text-muted" style={{ fontSize: "0.9rem" }}>
                {REMINDERS_INTRO}
                {last && <strong className="review-reminders__last"> {last}</strong>}
              </div>
            </div>
          </div>

          <div className="d-flex flex-column gap-2 mt-3">
            {list.map((r) => (
              <button key={r._id} type="button" onClick={openReview} data-testid="review-reminder-row"
                className={`review-reminders__row text-start w-100 d-flex align-items-center gap-2 border rounded-3 px-3 py-2 ${r.reminder >= r.of ? "is-last" : ""}`}>
                <div className="flex-grow-1" style={{ minWidth: 0 }}>
                  <div className="d-flex align-items-center gap-2 flex-wrap">
                    <span className="review-reminders__badge" data-testid="review-reminder-badge">Reminder {r.reminder} of {r.of}</span>
                    <span style={{ fontWeight: 700, fontSize: "0.88rem" }}>{r.sheetLabel}</span>
                    {dayText(r.date) && <span className="text-muted" style={{ fontSize: "0.78rem" }}>{dayText(r.date)}</span>}
                  </div>
                  <NotificationDetails item={{ type: "oeeReview", referenceId: { details: r.details } }} />
                  <div className="text-muted d-flex align-items-center gap-1 mt-1" style={{ fontSize: "0.74rem" }}>
                    <Clock size={12} /> Waiting since {when(r.waitingSince)} · reminded {when(r.remindedAt)}
                  </div>
                </div>
                <ChevronRight size={18} className="text-muted flex-shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </ModalBody>
      <ModalFooter className="review-reminders__foot gap-2">
        <div className="review-reminders__inner d-flex gap-2 flex-wrap justify-content-end">
          <Button color="light" className="border me-sm-auto" onClick={() => setOpen(false)} data-testid="review-reminders-later">Later</Button>
          <Button color="primary" className="review-reminders__open" onClick={openReview} data-testid="review-reminders-open">Open OEE Review</Button>
        </div>
      </ModalFooter>
    </Modal>
  );
}
