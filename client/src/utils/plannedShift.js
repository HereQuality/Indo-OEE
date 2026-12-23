/**
 * utils/plannedShift.js
 * ───────────────────────
 * The Operator Planned Shift a machine's entries must use, from its process
 * (Process Master): locked — the default — is the hours set there (12 unless changed); unlocked
 * (or no process) is null: the hours are typed by hand on each entry.
 *
 * A locked process may also allow a Manual Operator Shift (Process Master tick,
 * `manualShiftAllowed`): the entry form then offers an "Enter manual Operator
 * Planned Shift" tick, which unlocks the box for that one entry. Such an entry
 * is worked out on its typed hours and always goes to OEE Review — it counts in
 * the totals only once its approver approves it.
 *
 * Keep in step with server/utils/plannedShift.js, which enforces this on save.
 */
export const LOCKED_SHIFT_HOURS = 12;

export const lockedHours = (process) => {
  const h = Number(process?.plannedShiftHours);
  return Number.isFinite(h) && h > 0 && h <= 24 ? h : LOCKED_SHIFT_HOURS;
};

export const shiftSettingOf = (process) => {
  if (!process) return null;
  if (process.plannedShiftLocked === false) return null;
  return { locked: true, hours: lockedHours(process), manualAllowed: process.manualShiftAllowed === true };
};

// The setting for one machine id, given the machine and process lists the
// entry pages already load.
export const shiftSettingForMachine = (machineId, machines = [], processes = []) => {
  const machine = machines.find((m) => String(m._id) === String(machineId));
  if (!machine?.process) return null;
  return shiftSettingOf(processes.find((p) => String(p._id) === String(machine.process)));
};

// The lock one entry form block works under — `setting` (shiftSettingFor…) with:
//   fromEntry  while editing an entry that keeps the shift it was saved with
//              (the box holds the saved hours, read-only);
//   manual     while the block's "manual shift" tick is on and the process
//              allows it (the box is typed by hand);
//   savedManual  the edited entry was saved with a manual shift — its tick
//              stays offered (to untick) even if the process stopped allowing it.
// `editing` is the page's edit state ({ savedPlanned, savedManual }), null when adding.
export const entryShiftLock = (setting, values, editing = null) => {
  if (!setting) return null;
  const savedManual = !!editing?.savedManual;
  const ticked = !!values?.manualShift;
  const manual = ticked && !!setting.manualAllowed;
  const hasSaved = !!editing && editing.savedPlanned !== null && editing.savedPlanned !== undefined;
  // Unticking a saved manual shift goes back to the process's own hours.
  const fromEntry = hasSaved && !(savedManual && !ticked);
  return { ...setting, fromEntry, manual, savedManual };
};

// The lock the form's Planned Operator Shift box obeys: none while the manual
// tick is on (the box is typed like an unlocked process's).
export const activeShiftLock = (lock) => (lock && !lock.manual ? lock : null);
