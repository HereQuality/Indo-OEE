import { OEE_METRIC_LABELS, fmtPct } from "./productionSheet";

/**
 * utils/reviewNotice.js
 * ───────────────────────
 * Why an entry is held for OEE Review, in words — shared by the Save popup
 * on every data entry page, the review desk, the Logs and the notification
 * card. An entry is held when any of Availability / Performance / Quality or
 * its OEE (Productivity) figures is above 100%, or at or under 50%
 * (server/utils/oeeMetrics.js metricsForReview). `flagged` is the entry's
 * review.flagged list: [{ metric, value }] with value as a fraction.
 */

// "over" (above 100%) or "low" (50% or under) — read off a flagged figure's value.
export const flagKind = (value) => (Number(value) > 1 + 1e-9 ? "over" : "low");
export const FLAG_WORDS = { over: "above 100%", low: "50% or under" };

const pct1 = (v) => `${(Number(v) * 100).toFixed(1)}%`;
const list = (rows) => rows.map((f) => `${OEE_METRIC_LABELS[f.metric] || f.label || f.metric} ${pct1(f.value)}`).join(", ");

// "Over 100%: Performance 112.5% · 50% or under: Availability 34.8%" — the same
// text the server writes in the audit log and notification (entryAudit.js reasonText).
export const reasonText = (flagged = []) => {
  const over = (flagged || []).filter((f) => flagKind(f.value) === "over");
  const low = (flagged || []).filter((f) => flagKind(f.value) === "low");
  return [over.length ? `Over 100%: ${list(over)}` : "", low.length ? `50% or under: ${list(low)}` : ""].filter(Boolean).join(" · ");
};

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
  const details = rows.flatMap((r) =>
    (r?.review?.flagged || []).map((f) => ({
      label: `${many && r.slot ? `Entry ${r.slot} · ` : ""}${OEE_METRIC_LABELS[f.metric] || f.metric}`,
      value: `${fmtPct(f.value) || pct1(f.value)} — ${FLAG_WORDS[flagKind(f.value)]}`,
      highlight: true,
    })),
  );
  const message = many
    ? `${rows.length} of the entries were saved and sent to OEE Review — an Admin will approve or reject them.`
    : "The entry was saved and sent to OEE Review — an Admin will approve or reject it.";
  return [
    message,
    {
      title: "Sent to OEE Review",
      details,
      hint: "Figures above 100% or at 50% and under go to review. Check the cycle time, quantities and stoppage; you will be notified of the decision.",
      okText: "OK",
      returnFocus: false,
    },
  ];
};
