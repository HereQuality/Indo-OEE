import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Bell } from "lucide-react";
import { useSocket } from "../../context/SocketContext";
import { ThemeContext } from "../../context/ThemeContext";
import {
  getNotifications,
  getUnreadNotificationCount,
  markNotificationRead,
  markAllNotificationsRead,
} from "../../api/notifications.api";
import { NOTIFICATIONS_CHANGED, announceNotificationsRead, prepareNotification, useNotificationLink } from "../../utils/notifications";
import NotificationDetails from "./NotificationDetails";

const formatTime = (value) => {
  if (!value) return "Now";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Now";
  return date.toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

/**
 * Components/Common/NotificationBell.jsx
 * ─────────────────────────────────────────
 * Lives in the top bar (Layouts/Layout.jsx). Uses the app's one shared
 * socket connection (SocketContext) — no separate connection of its own.
 * Generic (title/message/type/referenceId): clicking one marks it read and
 * opens the page it's about, when there is one (utils/notifications.js).
 */
export default function NotificationBell() {
  const { socket, connected } = useSocket();
  const { isDarkMode } = useContext(ThemeContext) || {};
  const navigate = useNavigate();
  const { roleSlug } = useParams();
  const containerRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const linkOf = useNotificationLink();

  const refreshCount = useCallback(() => {
    getUnreadNotificationCount()
      .then((res) => setUnreadCount(res?.data?.unreadCount || 0))
      .catch(() => {});
  }, []);

  useEffect(refreshCount, [refreshCount]);

  // Kept in step with the Notifications page (which announces what it marks
  // read) and with other tabs (refetched when this one comes back into view).
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && refreshCount();
    window.addEventListener(NOTIFICATIONS_CHANGED, refreshCount);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(NOTIFICATIONS_CHANGED, refreshCount);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshCount]);

  useEffect(() => {
    if (!socket || !connected) return undefined;

    const onNew = (notification) => {
      if (!notification) return;
      setNotifications((prev) => {
        const id = String(notification._id || "");
        if (id && prev.some((n) => String(n._id) === id)) return prev;
        return [notification, ...prev];
      });
      if (!notification.isRead) setUnreadCount((c) => c + 1);
    };

    socket.on("new_notification", onNew);
    return () => socket.off("new_notification", onNew);
  }, [socket, connected]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) setIsOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [isOpen]);

  const togglePanel = async () => {
    const next = !isOpen;
    setIsOpen(next);
    if (next) {
      setLoading(true);
      try {
        const res = await getNotifications();
        setNotifications(res?.data?.data || []);
      } catch {
        setNotifications([]);
      } finally {
        setLoading(false);
      }
    }
  };

  // Only an unread one lowers the count — clicking an already-read one used
  // to take it down again.
  const markRead = async (item) => {
    if (item.isRead) return;
    try {
      await markNotificationRead(item._id);
      setNotifications((prev) => prev.map((n) => (String(n._id) === String(item._id) ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => (c > 0 ? c - 1 : 0));
      announceNotificationsRead({ id: String(item._id) });
    } catch {
      /* ignore */
    }
  };

  const handleOpen = async (item) => {
    markRead(item);
    const link = linkOf(item);
    if (link) {
      setIsOpen(false);
      await prepareNotification(item);
      navigate(link);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      announceNotificationsRead({ all: true });
    } catch {
      /* ignore */
    }
  };

  const panelBg = isDarkMode ? "#18181f" : "#ffffff";
  const border = isDarkMode ? "1px solid #272727" : "1px solid #e2e8f0";
  const textMuted = isDarkMode ? "#94a3b8" : "#64748b";

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={togglePanel}
        className="relative h-9 w-9 touch-hit flex items-center justify-center rounded-full transition"
        style={{ color: isDarkMode ? "#cbd5e1" : "#475569", background: "transparent" }}
        title="Notifications"
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        aria-expanded={isOpen}
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 flex items-center justify-center rounded-full text-white"
            style={{ minWidth: 16, height: 16, fontSize: 9.5, fontWeight: 700, background: "#ef4444", padding: "0 3px" }}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        // On a phone the bell sits too far left for a 320px panel hung off
        // its right edge (it ran off the left of the screen), so there the
        // panel spans the viewport just under the header instead.
        <div
          className="fixed inset-x-3 top-[4.25rem] z-50 overflow-hidden rounded-xl shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80"
          style={{ background: panelBg, border }}
        >
          <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: border }}>
            <div>
              <div className="text-sm font-bold" style={{ color: isDarkMode ? "#f1f1f1" : "#1e293b" }}>Notifications</div>
              <div className="text-xs" style={{ color: textMuted }}>Unread: {unreadCount}</div>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-xs font-medium"
                style={{ color: "#6366f1" }}
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto">
            {loading ? (
              <div className="px-4 py-5 text-sm" style={{ color: textMuted }}>Loading...</div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-5 text-sm" style={{ color: textMuted }}>No notifications yet.</div>
            ) : (
              notifications.map((item) => (
                <button
                  key={item._id}
                  type="button"
                  onClick={() => handleOpen(item)}
                  className="w-full px-4 py-3 text-left transition-colors"
                  style={{
                    borderBottom: border,
                    background: item.isRead ? "transparent" : (isDarkMode ? "rgba(99,102,241,0.08)" : "#eff6ff"),
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold" style={{ color: isDarkMode ? "#f1f1f1" : "#1e293b" }}>
                        {item.title}
                      </div>
                      <div className="mt-1 text-xs" style={{ color: textMuted }}>{item.message}</div>
                      <NotificationDetails item={item} mutedColor={textMuted} />
                    </div>
                    {!item.isRead && <span className="mt-1 h-2 w-2 rounded-full flex-shrink-0" style={{ background: "#6366f1" }} />}
                  </div>
                  <div className="mt-2 text-[11px]" style={{ color: isDarkMode ? "#525252" : "#94a3b8" }}>
                    {formatTime(item.createdAt)}
                  </div>
                </button>
              ))
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              navigate(`/${roleSlug}/notifications`);
            }}
            className="w-full py-2.5 text-center text-sm font-semibold"
            style={{ borderTop: border, color: "#6366f1", background: "transparent" }}
          >
            View all notifications
          </button>
        </div>
      )}
    </div>
  );
}
