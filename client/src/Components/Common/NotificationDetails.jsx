import React from "react";
import { FLAG_WORDS, manualShiftText, timesText } from "../../utils/reviewNotice";

/**
 * Components/Common/NotificationDetails.jsx
 * ──────────────────────────────────────────
 * The detail card under an "OEE review needed" notification, in the bell
 * and on the Notifications page: which machine / worker and entry, who ran
 * it, which part, its Machine ON / OFF (Start / End) times, and each flagged figure — red when above 100%, amber when
 * 50% or under — and a manual Operator Planned Shift it is held for. The server puts these in referenceId.details
 * (utils/entryAudit.js reviewDetails). Nothing for other notifications.
 */
const NotificationDetails = ({ item, mutedColor }) => {
  const d = item?.type === "oeeReview" ? item?.referenceId?.details : null;
  if (!d) return null;
  const who = [
    d.machineName ? `${d.machineName}${d.slot ? ` · Entry ${d.slot}` : ""}` : "",
    d.operator ? `Operator: ${d.operator}` : "",
    d.part ? `Part: ${d.part}` : "",
  ].filter(Boolean);
  const flagged = Array.isArray(d.flagged) ? d.flagged : [];
  const manual = d.manualShift ? d.manualShift.text || manualShiftText(d.manualShift) : "";
  // Notifications sent before the times were added have none — nothing shows.
  const times = d.times ? timesText(d.times) : "";
  return (
    <div className="mt-1 text-break" style={{ fontSize: "0.75rem", lineHeight: 1.35 }} data-testid="notification-details">
      {who.length > 0 && <div style={mutedColor ? { color: mutedColor } : undefined}>{who.join(" · ")}</div>}
      {times && <div style={mutedColor ? { color: mutedColor } : undefined} data-testid="notification-times">{d.times.title || "Machine ON / OFF Time"}: {times}</div>}
      {(flagged.length > 0 || manual) && (
        <div className="d-flex flex-wrap gap-1 mt-1" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {manual && (
            <span className="badge rounded-pill bg-info-subtle text-info-emphasis" style={{ whiteSpace: "normal", textAlign: "left", fontWeight: 600 }} data-testid="notification-manual-shift">
              {manual}
            </span>
          )}
          {flagged.map((f) => (
            <span
              key={f.metric}
              className={`badge rounded-pill ${f.kind === "over" ? "bg-danger-subtle text-danger-emphasis" : "bg-warning-subtle text-warning-emphasis"}`}
              style={{ whiteSpace: "normal", textAlign: "left", fontWeight: 600 }}
            >
              {f.label || f.metric} {(Number(f.value) * 100).toFixed(1)}% · {FLAG_WORDS[f.kind] || ""}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export default NotificationDetails;
