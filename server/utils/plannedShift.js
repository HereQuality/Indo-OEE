const Machine = require("../models/Machine");
const Process = require("../models/Process");

/**
 * utils/plannedShift.js
 * ───────────────────────
 * The Operator Planned Shift an entry must use, from its machine's process
 * (Process Master). Locked — the default, and what a process saved before
 * this setting existed reads as — is the hours set on the process (12 unless an Admin changed them); unlocked means the
 * hours are typed by hand on each entry (null, nothing enforced). A machine in
 * no process also has no setting (null).
 *
 * Manual Operator Shift: a locked process can also allow (Process Master tick,
 * Process.manualShiftAllowed) an entry to carry hours typed by hand instead of
 * the locked ones — the entry form's "manual shift" tick sends `manualShift:
 * true`. Such an entry is worked out on its typed hours, marked `manualShift`
 * ({ lockedHours } — what it replaced) and always held for OEE Review (see
 * reviewFor in utils/entryAudit.js), so it counts in the totals only once its
 * approver approves it.
 *
 * Keep in step with client/src/utils/plannedShift.js.
 */
const LOCKED_SHIFT_HOURS = 12;

const lockedHours = (process) => {
  const h = Number(process?.plannedShiftHours);
  return Number.isFinite(h) && h > 0 && h <= 24 ? h : LOCKED_SHIFT_HOURS;
};

const settingOf = (process) => {
  if (!process) return null;
  if (process.plannedShiftLocked === false) return null;
  return { locked: true, hours: lockedHours(process), manualAllowed: process.manualShiftAllowed === true };
};

const SHIFT_FIELDS = "plannedShiftLocked plannedShiftHours manualShiftAllowed";

// The refusals a manual shift can meet on Save.
const MANUAL_OFF = "Manual Operator Planned Shift is turned off for this process in Process Master — untick \"Enter manual Operator Planned Shift\" to use the locked hours, or ask an Admin to allow it.";
const MANUAL_HOURS = "Type the manual Planned Operator Shift in hours — at least 0.25 and at most 24.";

// Hours the save must use, or null when the machine's process has no setting.
const settingForMachine = async (machineId) => {
  const machine = await Machine.findById(machineId).select("process").lean();
  if (!machine?.process) return null;
  return settingOf(await Process.findById(machine.process).select(SHIFT_FIELDS).lean());
};

// Hours the save must use for an entry made straight on a process — the After
// Powder Coating sheet, whose entries have a worker, not a machine.
const settingForProcess = async (processId) =>
  settingOf(await Process.findById(processId).select(SHIFT_FIELDS).lean());

// Overrides body.plannedOperatorShiftHours with the value this entry must
// carry under `setting`: an edited entry keeps the shift it was saved with (a
// later change to the setting never rewrites it); a new one takes the
// process's locked hours. An unlocked process enforces nothing: the typed
// value stands. Left alone when the body leaves it blank (clearing a row, or a
// status-only day) and when there's no setting.
//
// It also sets body.plannedLocked — whether the hours came from the lock — so
// the day figures can count a locked shift once per machine per day (see
// plannedLocked in models/entryCommon.js). Never taken from the request.
//
// Manual shift (body.manualShift === true, the form's tick): on a locked
// process that allows it, the typed hours stand and body.manualShift becomes
// { lockedHours } (plannedLocked false — typed hours add up per entry). An
// entry already saved manual may keep its hours unchanged after the process
// stops allowing it; anything else manual is refused with a message. Unticked
// on an entry saved manual: it goes back to the process's locked hours.
// Returns that message, or null.
const applySetting = (body, existing, setting) => {
  const wantsManual = body.manualShift === true || body.manualShift === "true";
  delete body.manualShift;
  const typed = body.plannedOperatorShiftHours;
  if (typed === undefined || typed === null || String(typed).trim() === "") return null;
  if (!setting) {
    body.plannedLocked = false;
    return null;
  }
  const kept = existing?.plannedOperatorShiftHours;
  const hasKept = kept !== undefined && kept !== null && Number.isFinite(Number(kept));
  const savedManual = !!existing?.manualShift;
  if (wantsManual) {
    const hours = Number(typed);
    if (!Number.isFinite(hours) || hours < 0.25 || hours > 24) return MANUAL_HOURS;
    const unchanged = savedManual && hasKept && Math.abs(hours - Number(kept)) < 0.0005;
    if (!setting.manualAllowed && !unchanged) return MANUAL_OFF;
    body.plannedOperatorShiftHours = hours;
    body.plannedLocked = false;
    body.manualShift = { lockedHours: unchanged && Number.isFinite(Number(existing.manualShift.lockedHours)) ? Number(existing.manualShift.lockedHours) : setting.hours };
    return null;
  }
  if (hasKept && !savedManual) {
    body.plannedOperatorShiftHours = Number(kept);
    // An entry saved before the flag existed: its hours came from the lock
    // when they are the lock's.
    body.plannedLocked = typeof existing.plannedLocked === "boolean" ? existing.plannedLocked : Number(kept) === setting.hours;
  } else {
    body.plannedOperatorShiftHours = setting.hours;
    body.plannedLocked = true;
  }
  return null;
};

// What a save writes for the two flags enforcePlannedShift left on the body:
// plannedLocked and manualShift, each set or (absent) unset. Every sheet's
// saveRow calls this, so none can forget one.
const copyShiftFlags = (body, set, unset) => {
  if (typeof body.plannedLocked === "boolean") set.plannedLocked = body.plannedLocked;
  else unset.plannedLocked = "";
  if (body.manualShift && typeof body.manualShift === "object") set.manualShift = body.manualShift;
  else unset.manualShift = "";
};

// The rule for the machine's process — every machine sheet.
// Returns a message when the save must be refused (a manual shift not
// allowed), else null.
const enforcePlannedShift = async (body, existing) => {
  delete body.plannedLocked;
  const typed = body.plannedOperatorShiftHours;
  if (typed === undefined || typed === null || String(typed).trim() === "") {
    delete body.manualShift;
    return null;
  }
  return applySetting(body, existing, await settingForMachine(body.machine));
};

// The same rule for an entry saved straight on a process (After Powder Coating).
const enforcePlannedShiftForProcess = async (body, existing, processId) => {
  delete body.plannedLocked;
  const typed = body.plannedOperatorShiftHours;
  if (typed === undefined || typed === null || String(typed).trim() === "") {
    delete body.manualShift;
    return null;
  }
  return applySetting(body, existing, await settingForProcess(processId));
};

module.exports = {
  LOCKED_SHIFT_HOURS,
  lockedHours,
  settingOf,
  settingForMachine,
  settingForProcess,
  enforcePlannedShift,
  enforcePlannedShiftForProcess,
  copyShiftFlags,
  MANUAL_OFF,
  MANUAL_HOURS,
};
