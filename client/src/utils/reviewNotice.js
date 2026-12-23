import { OEE_METRIC_LABELS, fmtPct } from "./productionSheet";
import { hoursToHm } from "./shiftHours";

/**
 * utils/reviewNotice.js
 * ───────────────────────
 * Why an entry is held for OEE Review, in words — shared by the Save popup
 * on every data entry page, the review desk, the Logs and the notification
 * card. An entry is held when any of Availability / Performance / Quality or
 * its OEE (Productivity) figures is above 100%, or at or under 50%
 * (server/utils/oeeMetrics.js metricsForReview), or when it carries a manual
 * Planned Operator Shift (review.manualShift: { hours, lockedHours }). `flagged`
 * is the entry's review.flagged list: [{ metric, value }] with value as a
 * fraction. A held entry counts in the totals only once approved.
 */

// "over" (above 100%) or "low" (50% or under) — read off a flagged figure's value.
export const flagKind = (value) => (Number(value) > 1 + 1e-9 ? "over" : "low");
export const FLAG_WORDS = { over: "above 100%", low: "50% or under" };

const pct1 = (v) => `${(Number(v) * 100).toFixed(1)}%`;
const list = (rows) => rows.map((f) => `${OEE_METRIC_LABELS[f.metric] || f.label || f.metric} ${pct1(f.value)}`).join(", ");

// "Manual Operator Shift: 10:00 hr (locked at 12:00 hr)" — "" when not manual.
export const manualShiftText = (manual) => {
  if (!manual || !Number.isFinite(Number(manual.hours))) return "";
  const locked = manual.lockedHours !== null && manual.lockedHours !== undefined && Number.isFinite(Number(manual.lockedHours));
  return `Manual Operator Shift: ${hoursToHm(Number(manual.hours))} hr${locked ? ` (locked at ${hoursToHm(Number(manual.lockedHours))} hr)` : ""}`;
};

// "Manual Operator Shift: … · Over 100%: Performance 112.5% · 50% or under: Availability 34.8%"
// — the same text the server writes in the audit log and notification (entryAudit.js reasonText).
export const reasonText = (flagged = [], manual = null) => {
  const over = (flagged || []).filter((f) => flagKind(f.value) === "over");
  const low = (flagged || []).filter((f) => flagKind(f.value) === "low");
  return [manualShiftText(manual), over.length ? `Over 100%: ${list(over)}` : "", low.length ? `50% or under: ${list(low)}` : ""].filter(Boolean).join(" · ");
};

// The dashboard's note on what it left out — `held` is the server's
// { pending, rejected } (GET /processes/entries): "Not counted: 3 entries
// waiting for OEE Review approval and 1 entry rejected in OEE Review. …", or ""
// when nothing was. Worded like the summary mail's (server jobs/summaryMail.js heldNote).
export const heldNoteText = (held) => {
  const pending = Number(held?.pending) || 0;
  const rejected = Number(held?.rejected) || 0;
  if (!pending && !rejected) return "";
  const n = (k, word) => `${k} ${k === 1 ? "entry" : "entries"} ${word}`;
  const parts = [pending ? n(pending, "waiting for OEE Review approval") : "", rejected ? n(rejected, "rejected in OEE Review") : ""].filter(Boolean);
  return `Not counted: ${parts.join(" and ")}. An entry held for OEE Review counts in these totals only once its approver approves it.`;
};

// The full-screen login pop-up of OEE Review approval reminders
// (Components/Common/ReviewReminderPopup.jsx; the app's review_reminders.dart).
export const remindersHeadline = (count) =>
  count === 1 ? "1 entry is waiting for your OEE Review approval" : `${count} entries are waiting for your OEE Review approval`;
export const REMINDERS_INTRO =
  "Approve, reject or edit them on OEE Review. Until then they are not counted in the daily and weekly totals, or in the summary mails.";
// How many listed reminders were the last one ("Reminder 3 of 3") — "" when none.
export const lastRemindersText = (rows = []) => {
  const last = (rows || []).filter((r) => Number(r?.reminder) >= Number(r?.of || 3)).length;
  if (!last) return "";
  return last === 1 ? "1 has had its last reminder." : `${last} have had their last reminder.`;
};

// Why a review (an entry's `review`) is held, in words.
export const reviewReasonText = (review) => reasonText(review?.flagged, review?.manualShift);

// An entry's ON / OFF (Start / End) times as the review desk and the "OEE review
// needed" card show them — `times` is { title, on, off } from the server
// (entryAudit.js entryTimes): "08:00 → 09:00 · 1 h", "—" for a time not typed,
// and how long between them (past midnight counts on into the next day).
// "" when neither was typed.
const minutesOf = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const runTime = (times) => {
  const on = minutesOf(times?.on);
  const off = minutesOf(times?.off);
  if (on === null || off === null) return "";
  const mins = (off - on + 1440) % 1440;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return mins === 0 ? "" : h && m ? `${h} h ${m} m` : h ? `${h} h` : `${m} m`;
};
export const timesText = (times) => {
  if (!times || (!times.on && !times.off)) return "";
  const run = runTime(times);
  return `${times.on || "—"} → ${times.off || "—"}${run ? ` · ${run}` : ""}`;
};

// The popup after Save for the entries this save sent to OEE Review
// (`rows`: the saved entries the server answered with, each carrying its
// review). Returns the [message, options] AlertContext's notice() takes.
export const reviewNotice = (rows = []) => {
  const many = rows.length > 1;
  const details = rows.flatMap((r) => [
    ...(r?.review?.manualShift
      ? [{ label: `${many && r.slot ? `Entry ${r.slot} · ` : ""}Manual Operator Shift`, value: manualShiftText(r.review.manualShift).replace(/^Manual Operator Shift: /, ""), highlight: true }]
      : []),
    ...(r?.review?.flagged || []).map((f) => ({
      label: `${many && r.slot ? `Entry ${r.slot} · ` : ""}${OEE_METRIC_LABELS[f.metric] || f.metric}`,
      value: `${fmtPct(f.value) || pct1(f.value)} — ${FLAG_WORDS[flagKind(f.value)]}`,
      highlight: true,
    })),
  ]);
  const message = many
    ? `${rows.length} of the entries were saved and sent to OEE Review — the approver will approve or reject them. Until approved they are not counted in the daily and weekly totals.`
    : "The entry was saved and sent to OEE Review — the approver will approve or reject it. Until approved it is not counted in the daily and weekly totals.";
  return [
    message,
    {
      title: "Sent to OEE Review",
      details,
      hint: "Figures above 100% or at 50% and under, and a manual Operator Planned Shift, go to review. Check the cycle time, quantities and stoppage; you will be notified of the decision.",
      okText: "OK",
      returnFocus: false,
    },
  ];
};
