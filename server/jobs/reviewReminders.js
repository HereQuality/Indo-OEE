const logger = require("../config/logger");
const { MODELS } = require("../controllers/oeeReview.controller");
const { approverRecipients, processIdOfEntry } = require("../utils/reviewAccess");
const { adminRecipients } = require("../utils/adminAccess");
const { reasonText, reviewDetails, labelOf, machineNamesOf, keyOf, present, whoText } = require("../utils/entryAudit");
const { createNotificationForMany } = require("../services/notification.service");

/**
 * jobs/reviewReminders.js
 * ─────────────────────────
 * "Your approval is pending" reminders for entries held for OEE Review
 * (utils/entryAudit.js reviewFor). An entry waiting for approval is left out
 * of the daily and weekly totals (utils/countedEntries.js), so its process's
 * approvers are reminded three times in its first 24 hours:
 *
 *   1st  4 hours after it went to review
 *   2nd  8 hours after the 1st   (hour 12)
 *   3rd  12 hours after the 2nd  (hour 24)
 *
 * (the user's schedule, 2026-12-23). The reminders stop as soon as it is
 * approved or rejected; an edit that sends it to review again (a new flag)
 * starts the three over. Each goes to the process's approvers (Process Master's
 * "OEE Review approver / higher authority") — to the admins when a process has
 * none — on the bell, in the web and the app.
 *
 * `review.remindersSent` / `review.lastRemindedAt` on the entry say how many
 * went and when, so a restart (or a second server instance) never repeats one:
 * each reminder is claimed by a conditional update before it is sent. An entry
 * already waiting when this first runs gets its 1st at the first check, then
 * the others 8 and 12 hours apart.
 */
const HOUR = 60 * 60 * 1000;
const REMINDER_GAPS_HOURS = [4, 8, 12];
const MAX_REMINDERS = REMINDER_GAPS_HOURS.length;
const CHECK_EVERY_MS = 5 * 60 * 1000;

// When this review's next reminder is due (ms), or null when all have gone.
const nextReminderAt = (review) => {
  if (!review || review.status !== "pending") return null;
  const sent = Number(review.remindersSent) || 0;
  if (sent >= MAX_REMINDERS) return null;
  const from = new Date(review.lastRemindedAt || review.flaggedAt).getTime();
  if (!Number.isFinite(from)) return null;
  return from + REMINDER_GAPS_HOURS[sent] * HOUR;
};

// "23 Dec 2026, 2:05 PM" in Indian Standard Time.
const istText = (d) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(d));

const reminderTitle = (n) => `Reminder ${n} of ${MAX_REMINDERS} — OEE Review approval pending`;

const notifyReminder = async (sheet, entry, n) => {
  const processId = await processIdOfEntry(entry);
  let recipients = await approverRecipients(processId);
  if (!recipients.length) recipients = await adminRecipients();
  if (!recipients.length) return 0;
  const names = await machineNamesOf(keyOf(entry));
  const machineName = names[String(keyOf(entry))] || "";
  const label = labelOf(sheet, entry, machineName);
  const who = whoText(entry);
  const review = entry.review;
  const reason = reasonText(review.flagged, review.manualShift);
  await createNotificationForMany(
    recipients,
    reminderTitle(n),
    `${label}${who ? ` · ${who}` : ""}${reason ? ` — ${reason}` : ""} · Waiting since ${istText(review.flaggedAt)}. Approve, reject or edit it — until then it is not counted in the daily and weekly totals.`,
    "oeeReview",
    {
      sheet,
      entry: String(entry._id),
      date: present("date", entry.date, {}),
      reminder: n,
      details: reviewDetails(entry, machineName, review.flagged || [], sheet, review.manualShift || null),
    },
  );
  return recipients.length;
};

// One pass over every sheet: sends each reminder now due. Returns how many went.
const tick = async (now = new Date()) => {
  let sent = 0;
  for (const [sheet, Model] of Object.entries(MODELS)) {
    const waiting = await Model.find({ "review.status": "pending" }).lean();
    for (const entry of waiting) {
      const due = nextReminderAt(entry.review);
      if (due === null || due > now.getTime()) continue;
      const count = Number(entry.review.remindersSent) || 0;
      // Claim it first: only one check (or one server) sends each reminder.
      const claimed = await Model.findOneAndUpdate(
        {
          _id: entry._id,
          "review.status": "pending",
          "review.flaggedAt": entry.review.flaggedAt,
          "review.remindersSent": count ? count : { $in: [null, 0] },
        },
        { $set: { "review.remindersSent": count + 1, "review.lastRemindedAt": now } },
        { new: true, timestamps: false },
      ).lean();
      if (!claimed) continue;
      try {
        await notifyReminder(sheet, claimed, count + 1);
        sent += 1;
      } catch (error) {
        logger.error(`OEE review reminder for ${sheet} ${entry._id} failed: ${error.message}`);
      }
    }
  }
  return sent;
};

let timer = null;
const start = () => {
  if (timer) return;
  let busy = false;
  const run = () => {
    if (busy) return;
    busy = true;
    tick()
      .then((n) => n && logger.info(`OEE review: sent ${n} approval reminder(s)`))
      .catch((e) => logger.error(`OEE review reminder check failed: ${e.message}`))
      .finally(() => {
        busy = false;
      });
  };
  timer = setInterval(run, CHECK_EVERY_MS);
  timer.unref?.();
  logger.info("OEE review reminders: checking every 5 minutes");
};

module.exports = { start, tick, nextReminderAt, reminderTitle, REMINDER_GAPS_HOURS, MAX_REMINDERS };
