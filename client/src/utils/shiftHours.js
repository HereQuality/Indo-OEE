/**
 * utils/shiftHours.js
 * ────────────────────
 * The Planned Operator Shift is typed as hours:minutes — 7:45 is 7 h 45 min,
 * 8 is 8 h — and shown back the same way ("7:45"). The minutes run 0–59: a
 * 60th minute is the next hour, so the box refuses it (typedShift). On a phone
 * keypad, which has no ":", a "." or "," types the ":" (the user's rule,
 * 2026-12-23). A decimal still reads as before (7.5 is 7 h 30 min) — for a
 * value from before this change, like a saved draft. The server and the
 * reports keep it as decimal hours. These helpers are the only place the two
 * meet.
 */

// Decimal hours → "H:MM" (3.5 → "3:30"). "" when not a number.
export const hoursToHm = (hours) => {
  if (hours === "" || hours === null || hours === undefined || !Number.isFinite(Number(hours))) return "";
  const total = Math.round(Number(hours) * 60);
  const abs = Math.abs(total);
  return `${total < 0 ? "-" : ""}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, "0")}`;
};

// Decimal hours → what the Planned box shows: hours:minutes (7 h 45 min →
// "7:45", 12 → "12:00"), to the whole minute.
export const hoursToShiftInput = (hours) => {
  if (hours === "" || hours === null || hours === undefined || !Number.isFinite(Number(hours))) return "";
  return hoursToHm(Math.abs(Number(hours)));
};

const CLOCK = /^(\d{1,2}):(\d{0,2})$/;

// "7:45" → { hours: 7 h 45 min }, "7:5" → 7 h 05 min, "8" / "8:" → 8 h; a
// decimal from before ("5.33" → 5 h 20 min, "3.5" → 3 h 30 min); minutes past
// 59, blank or anything else unusable → { hours: null }.
export const parseShiftHours = (text) => {
  const raw = String(text ?? "").trim();
  const clock = CLOCK.exec(raw);
  if (clock) {
    const minutes = clock[2] === "" ? 0 : Number(clock[2]);
    if (minutes > 59) return { hours: null };
    return { hours: (Number(clock[1]) * 60 + minutes) / 60 };
  }
  const t = raw.replace(",", ".");
  if (!/^\d{0,3}(?:\.\d*)?$/.test(t) || !/\d/.test(t)) return { hours: null };
  return { hours: Math.round(Number(t) * 60) / 60 };
};

// The Planned box's text after a keystroke: { text } to take, or { text: null,
// reason } to refuse it. "." and "," type the ":" (a phone keypad has none);
// only digits and one ":" — two hour digits, two minute digits — and the
// minutes stop at 59 (reason "minutes"). The 24-hour ceiling is the box's own
// `max` (ShiftHoursInput).
export const typedShift = (next) => {
  const text = String(next ?? "").replace(/[.,]/g, ":");
  if (!/^\d{0,2}(?::\d{0,2})?$/.test(text)) return { text: null, reason: "format" };
  const minutes = text.split(":")[1];
  if (minutes !== undefined && minutes !== "" && Number(minutes) > 59) return { text: null, reason: "minutes" };
  return { text };
};

export const MINUTES_OVER_MESSAGE = "Minutes can't be more than 59 — 60 minutes is the next hour. Type it as hours:minutes, like 7:45.";

// Decimal hours for the server, without float noise (5 h 20 min → 5.333333).
export const hmToWireHours = (hours) => Number(hours.toFixed(6));
