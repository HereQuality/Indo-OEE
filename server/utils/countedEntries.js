"use strict";
/**
 * utils/countedEntries.js
 * ─────────────────────────
 * Which entries count in the totals. An entry held for OEE Review (a figure
 * above 100% or at 50% and under, or a manual Planned Operator Shift — see
 * utils/entryAudit.js reviewFor) counts only once its approver approves it:
 * while it is pending, or after it is rejected, it is left out of every total
 * — the Production Dashboard (web and app), the daily / weekly summary mails
 * and their PDF, and the KPI / Company Level Objective pages. An entry that
 * never needed review always counts.
 *
 * The user's rule (2026-12-23): "all OEE review entries should be calculated
 * in daily, weekly when and only when its approver approves".
 */
const HELD_STATUSES = ["pending", "rejected"];

// Mongo filter: entries that count. `$nin` also matches entries with no review.
const COUNTED_FILTER = Object.freeze({ "review.status": { $nin: HELD_STATUSES } });

// The same rule for an entry already loaded.
const isCounted = (entry) => !HELD_STATUSES.includes(entry?.review?.status);

// { pending, rejected } — how many of `entries` are left out, by why.
const heldCounts = (entries = []) => {
  const out = { pending: 0, rejected: 0 };
  for (const e of entries) {
    const s = e?.review?.status;
    if (s === "pending" || s === "rejected") out[s] += 1;
  }
  return out;
};

module.exports = { HELD_STATUSES, COUNTED_FILTER, isCounted, heldCounts };
