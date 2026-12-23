import React, { useId } from "react";
import { hoursToHm } from "../../utils/shiftHours";

/**
 * Components/Production/ManualShiftToggle.jsx
 * ─────────────────────────────────────────────
 * "Enter manual Operator Planned Shift" — the tick every data entry form shows
 * near its top when the block's process locks the Planned Operator Shift but
 * allows a manual one (Process Master's "Allow manual Operator Planned Shift
 * in data entry"). Ticked, the Planned Operator Shift box below unlocks (and
 * its line opens) so this entry's own hours can be typed; the entry is then
 * worked out on them and goes to OEE Review, counted in the daily and weekly
 * totals only once its approver approves it.
 *
 * `lock` is the block's full lock (utils/plannedShift.js entryShiftLock);
 * nothing shows unless the process allows a manual shift, or the entry being
 * edited was saved with one (so it can be unticked).
 */
const ManualShiftToggle = ({ lock, checked, onChange }) => {
  const id = useId();
  if (!lock || !(lock.manualAllowed || lock.savedManual)) return null;
  // The process stopped allowing it: an entry saved manual may only go back to the lock.
  const canTick = lock.manualAllowed || checked;
  const locked = hoursToHm(lock.hours);
  return (
    <div className={`manual-shift-toggle rounded border px-2 py-1 mb-2 ${checked ? "is-on" : ""}`} data-testid="manual-shift-toggle">
      <div className="form-check mb-0">
        <input
          className="form-check-input"
          type="checkbox"
          id={id}
          checked={!!checked}
          disabled={!canTick}
          onChange={(e) => onChange(e.target.checked)}
          data-testid="manual-shift-check"
        />
        <label className="form-check-label small fw-semibold" htmlFor={id}>
          Enter manual Operator Planned Shift
        </label>
      </div>
      <div className="small text-muted">
        {checked
          ? lock.manualAllowed
            ? `Type this entry's hours in Planned Operator Shift below (locked at ${locked} hr in Process Master). It goes to OEE Review and counts in the daily and weekly totals only once its approver approves it.`
            : `Saved with a manual shift. Manual shifts are now turned off for this process, so the hours can't be changed — untick to go back to the locked ${locked} hr.`
          : `The shift is locked at ${locked} hr in Process Master. Tick to type a different Planned Operator Shift for this entry — it then goes to OEE Review.`}
      </div>
    </div>
  );
};

export default ManualShiftToggle;
