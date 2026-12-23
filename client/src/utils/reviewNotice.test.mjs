import test from "node:test";
import assert from "node:assert/strict";
import { metricsAtOrUnder50, metricsOver100 } from "./productionSheet.js";
import { flagKind, reasonText, reviewNotice, runTime, timesText } from "./reviewNotice.js";

/**
 * The "50% or under" half of the Admin-review rule (the over-100% half is in
 * productionSheet.test.mjs), and the words the Save popup / review desk /
 * Logs use for both — kept in step with server/utils/oeeMetrics.js
 * metricsForReview and server/utils/entryAudit.js reasonText.
 */
const calc = (o = {}) => ({ availability: 0.9, performance: 0.8, quality: 1, effectiveHours: 4, oeeLosses: 0.7, oeeLunch: 0.72, oeeLunchCot: 0.75, ...o });

test("a figure at or under 50% is named; just above is not; exactly 50% counts", () => {
  assert.deepEqual(metricsAtOrUnder50(calc()), []);
  assert.deepEqual(metricsAtOrUnder50(calc({ performance: 0.5 })), ["performance"]);
  assert.deepEqual(metricsAtOrUnder50(calc({ performance: 0.5000001 })), []);
  assert.deepEqual(metricsAtOrUnder50(calc({ availability: 0.3478, oeeLosses: 0.2 })), ["availability", "oeeLosses"]);
  assert.deepEqual(metricsAtOrUnder50(calc({ quality: 0.5 })), ["quality"]);
});

test("not on a Non Working entry; the OEE figures are skipped when there is no cycle time, Availability is not", () => {
  assert.deepEqual(metricsAtOrUnder50(calc({ performance: 0.1 }), { nonWorking: true }), []);
  // No cycle → no Effective Run Time: OEE can only read 0%, which says nothing.
  assert.deepEqual(metricsAtOrUnder50(calc({ effectiveHours: null, performance: null, oeeLosses: 0, oeeLunch: 0, oeeLunchCot: 0 })), []);
  assert.deepEqual(metricsAtOrUnder50(calc({ effectiveHours: null, performance: null, availability: 0.4, oeeLosses: 0 })), ["availability"]);
  // A calc without effectiveHours falls back on Performance being known.
  assert.deepEqual(metricsAtOrUnder50({ availability: 1, performance: null, quality: 1, productivity: 0 }), []);
  assert.deepEqual(metricsAtOrUnder50({ availability: 1, performance: 0.9, quality: 1, productivity: 0.5 }), ["productivity"]);
});

test("over 100% and 50% or under are told apart by the value, and worded the way the server does", () => {
  assert.equal(flagKind(1.125), "over");
  assert.equal(flagKind(0.5), "low");
  assert.equal(reasonText([{ metric: "performance", value: 1.125 }]), "Over 100%: Performance 112.5%");
  assert.equal(reasonText([{ metric: "quality", value: 0.5 }]), "50% or under: Quality 50.0%");
  assert.equal(
    reasonText([{ metric: "availability", value: 1.0833 }, { metric: "oeeLosses", value: 0.5 }]),
    "Over 100%: Availability 108.3% · 50% or under: OEE considering losses 50.0%",
  );
  assert.equal(reasonText([]), "");
  // A figure is never in both lists.
  const c = calc({ performance: 1.2, availability: 0.5 });
  assert.deepEqual(metricsOver100(c), ["performance"]);
  assert.deepEqual(metricsAtOrUnder50(c), ["availability"]);
});

test("the Save popup lists each flagged figure with why, per entry when more than one was sent", () => {
  const one = reviewNotice([{ slot: 2, review: { flagged: [{ metric: "performance", value: 1.125 }] } }]);
  assert.equal(one[1].title, "Sent to OEE Review");
  assert.match(one[0], /^The entry was saved and sent to OEE Review/);
  assert.deepEqual(one[1].details, [{ label: "Performance", value: "112.50% — above 100%", highlight: true }]);
  assert.equal(one[1].returnFocus, false);
  const two = reviewNotice([
    { slot: 1, review: { flagged: [{ metric: "availability", value: 0.3478 }] } },
    { slot: 3, review: { flagged: [{ metric: "oeeLosses", value: 0.5 }] } },
  ]);
  assert.match(two[0], /^2 of the entries were saved/);
  assert.deepEqual(
    two[1].details.map((d) => `${d.label} = ${d.value}`),
    ["Entry 1 · Availability = 34.78% — 50% or under", "Entry 3 · OEE considering losses = 50.00% — 50% or under"],
  );
});

test("an entry's ON / OFF times read as the review shows them, with how long between them", () => {
  const t = (on, off) => ({ title: "Machine ON / OFF Time", on, off });
  assert.equal(timesText(t("08:00", "09:00")), "08:00 → 09:00 · 1 h");
  assert.equal(timesText(t("08:00", "16:30")), "08:00 → 16:30 · 8 h 30 m");
  assert.equal(timesText(t("08:15", "09:00")), "08:15 → 09:00 · 45 m");
  // Past midnight counts on into the next day.
  assert.equal(runTime(t("20:00", "04:00")), "8 h");
  // One not typed: a dash, and no length.
  assert.equal(timesText(t("08:00", "")), "08:00 → —");
  assert.equal(timesText(t("", "")), "");
  assert.equal(timesText(null), "");
  assert.equal(runTime(t("08:00", "08:00")), "");
});

// ── Manual Operator Shift, and entries left out of the totals (2026-12-23) ──
import { manualShiftText, reviewReasonText, heldNoteText, reviewNotice as reviewNotice2 } from "./reviewNotice.js";

test("a manual Operator Planned Shift is named as the reason, first — as the server words it", () => {
  assert.equal(manualShiftText({ hours: 10, lockedHours: 12 }), "Manual Operator Shift: 10:00 hr (locked at 12:00 hr)");
  assert.equal(manualShiftText({ hours: 7.5, lockedHours: null }), "Manual Operator Shift: 7:30 hr");
  assert.equal(manualShiftText(null), "");
  assert.equal(reviewReasonText({ flagged: [], manualShift: { hours: 10, lockedHours: 12 } }), "Manual Operator Shift: 10:00 hr (locked at 12:00 hr)");
  assert.equal(
    reviewReasonText({ flagged: [{ metric: "performance", value: 1.2 }], manualShift: { hours: 10, lockedHours: 12 } }),
    "Manual Operator Shift: 10:00 hr (locked at 12:00 hr) · Over 100%: Performance 120.0%",
  );
  assert.equal(reviewReasonText({ flagged: [{ metric: "quality", value: 0.5 }] }), "50% or under: Quality 50.0%");
});

test("the Save popup lists a manual shift and says the entry isn't counted until approved", () => {
  const [message, opts] = reviewNotice2([{ slot: 1, review: { status: "pending", flagged: [], manualShift: { hours: 9, lockedHours: 12 } } }]);
  assert.match(message, /not counted in the daily and weekly totals/);
  assert.deepEqual(opts.details, [{ label: "Manual Operator Shift", value: "9:00 hr (locked at 12:00 hr)", highlight: true }]);
});

test("the dashboard's note on entries left out for OEE Review", () => {
  assert.equal(heldNoteText(null), "");
  assert.equal(heldNoteText({ pending: 0, rejected: 0 }), "");
  assert.equal(heldNoteText({ pending: 1, rejected: 0 }), "Not counted: 1 entry waiting for OEE Review approval. An entry held for OEE Review counts in these totals only once its approver approves it.");
  assert.equal(
    heldNoteText({ pending: 3, rejected: 2 }),
    "Not counted: 3 entries waiting for OEE Review approval and 2 entries rejected in OEE Review. An entry held for OEE Review counts in these totals only once its approver approves it.",
  );
});

test("the login pop-up of approval reminders: headline, and how many had their last reminder", async () => {
  const { remindersHeadline, lastRemindersText, REMINDERS_INTRO } = await import("./reviewNotice.js");
  assert.equal(remindersHeadline(1), "1 entry is waiting for your OEE Review approval");
  assert.equal(remindersHeadline(3), "3 entries are waiting for your OEE Review approval");
  assert.match(REMINDERS_INTRO, /not counted in the daily and weekly totals/);
  assert.equal(lastRemindersText([{ reminder: 1, of: 3 }, { reminder: 2, of: 3 }]), "");
  assert.equal(lastRemindersText([{ reminder: 3, of: 3 }, { reminder: 2, of: 3 }]), "1 has had its last reminder.");
  assert.equal(lastRemindersText([{ reminder: 3, of: 3 }, { reminder: 3, of: 3 }]), "2 have had their last reminder.");
  assert.equal(lastRemindersText(null), "");
});
