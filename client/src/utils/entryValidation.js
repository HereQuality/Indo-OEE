import { isNonWorking } from "./productionSheet";
import { CYCLE_OP_FIELDS, normalizeTime, rowCalc, spanMinutes } from "./productionSheet";
import { hoursToHm, parseShiftHours } from "./shiftHours";

/**
 * utils/entryValidation.js
 * ──────────────────────────
 * Every rule the Production Data Entry form enforces, in one place, so the
 * Save button, the per-field messages and the "scroll to the first thing
 * still missing" behaviour all read from the same answer.
 *
 *   Required    Date, Machine No., Operator, Part Name, Machine ON/OFF Time,
 *               Actual Qty, OK Qty, Planned Operator Shift. Planned Operator
 *               Shift is typed as hours:minutes (7:45 = 7 h 45 min,
 *               taken to the whole minute) and can't be less than the Machine Shift.
 *   Quantities  Actual ≤ Ideal, OK ≤ Actual, and the Rejection Master split has
 *               to account for every rejected piece (Rejected = Actual − OK).
 *   Times       Machine OFF Time must be after Machine ON Time, and one machine's
 *               entries on a date can't overlap in time (see overlapErrors).
 *   Downtime    Optional (Lunch / Rest included — blank counts as 0), but
 *               whatever is typed must be 0–1440, and the total can't exceed
 *               the Machine Shift itself, in minutes — stoppage/lunch happens
 *               inside the machine's own ON–OFF span, not some separate block
 *               of time beyond it (see dayCalc's dayAvailH in productionSheet.js,
 *               which is what keeps OEE math correct no matter how much of
 *               the shift was lost to it).
 *   "Other"     Rejecting pieces as "Other", or logging Other downtime, needs
 *               its own remark.
 *
 * The server re-checks the required fields, the remarks and the stoppage cap
 * (server/controllers/productionSheet.controller.js — entryRuleError); keep
 * the two in step.
 */

const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
const isNum = (v) => v !== null && Number.isFinite(v);
const blank = (v) => v === "" || v === null || v === undefined || String(v).trim() === "";

const CYCLE_OP_KEYS = CYCLE_OP_FIELDS.map((f) => f.key);

// ── Machine ON/OFF times ───────────────────────────────────────────────────
// Two rules, both also enforced by the server (saveRow): OFF comes after ON
// (a shift through midnight is two entries, one per date), and one machine's
// entries on a date never overlap in time. Keep in step with
// server/utils/machineTimes.js and the phone app's production_entry_validation.dart.

const clock = (t) => {
  const n = normalizeTime(t);
  return n ? Number(n.slice(0, 2)) * 60 + Number(n.slice(3)) : null;
};

// 0..1439 (or a next-day stretch beyond it) → "08:05" — 24-hour, so there is no AM/PM to mix up.
// (Still exported as fmt12, the name its callers use.)
export const fmt12 = (minutes) => {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

// The stretch of the day an entry occupies — { start, end } in minutes — or
// null when a time is missing. Rows saved before "OFF after ON" may run through
// midnight (OFF <= ON); they are stretched into the next day so they still
// block the late hours they really covered.
export const timeInterval = (on, off) => {
  const start = clock(on);
  const end = clock(off);
  if (start === null || end === null) return null;
  return { start, end: end > start ? end : end + 1440 };
};

// Touching is fine: one entry ending at 16:00 and the next starting at 16:00.
const intervalsOverlap = (a, b) => a.start < b.end && b.start < a.end;

const intervalText = (i) => `${fmt12(i.start)} – ${fmt12(i.end)}`;

// "End before Start", in each sheet's own words ("Machine OFF Time must be after
// Machine ON Time", "Working End Time must be after Working Start Time", …).
export const isEndBeforeStartMessage = (message) => typeof message === "string" && message.includes(" Time must be after ");

// The two time rules speak up as soon as the times are picked, not only after
// Save is pressed like the other messages ("is required" and the like).
// (The Planned Operator Shift being shorter than the Machine Shift, and an operator
// already being on another machine then, speak up the same way.)
export const isTimeRuleMessage = (message) =>
  typeof message === "string" &&
  (isEndBeforeStartMessage(message) ||
    message.includes("overlaps another entry") ||
    message.includes("is already on machine") ||
    message.startsWith("Planned Operator Shift can't be less than"));

// What a box shows under it before Save is pressed: the time rules above, a
// typed time that isn't one (the time box keeps what was typed, so it can be
// said), and a machine or worker that already has its entries for the date.
export const isLiveMessage = (message) =>
  isTimeRuleMessage(message) ||
  (typeof message === "string" && (message === "Enter a valid time" || / already has \d+ entries on /.test(message)));

// Only when a row's times, or the date or machine (worker) they're on, are set
// or changed do the rules apply — an older row that already breaks them stays
// editable. Moving a row to another date is a change: nothing it meets there
// was checked when it was saved. `saved` is the row as it was loaded (edit
// mode: { date, machine, machineOnTime, machineOffTime, … }), else null.
export const timesUnchanged = (v, saved) =>
  !!saved &&
  String(v.date ?? "") === String(saved.date ?? "") &&
  String(v.machine ?? "") === String(saved.machine ?? "") &&
  normalizeTime(v.machineOnTime) === normalizeTime(saved.machineOnTime) &&
  normalizeTime(v.machineOffTime) === normalizeTime(saved.machineOffTime);

// The row being edited is not "another" entry — but only on the date and
// machine it was saved on. Moved elsewhere, whatever holds its slot number
// there is a different entry. (Without `saved`, the slot alone decides.)
const isEditedRow = (o, v, editSlot, saved) =>
  editSlot !== null && o.slot === editSlot && (!saved || (v.date === saved.date && v.machine === saved.machine));

// What the machine already has on this entry's date, as readable ranges, for the
// "already booked" hint. `occupied` maps "machine|date" → [{ slot, machineOnTime,
// machineOffTime }] (the server's saved entries); `editSlot` / `saved` are the
// row being edited (see isEditedRow).
export const bookedRanges = (v, occupied = {}, editSlot = null, saved = null) =>
  (occupied[`${v.machine}|${v.date}`] || [])
    .filter((o) => !isEditedRow(o, v, editSlot, saved))
    .map((o) => timeInterval(o.machineOnTime, o.machineOffTime))
    .filter(Boolean)
    .map(intervalText);

// How the overlap message names the two boxes and whose entries they are — a
// worker sheet passes its own (see RUBBER_TIME_WORDS / POWDER_TIME_WORDS).
export const MACHINE_TIME_WORDS = { start: "Machine ON Time", end: "Machine OFF Time", owner: "this machine" };

// Overlap problems for every block: { [machineOnTime | machineOffTime]: message }.
// Each block is checked against the machine's saved entries on its date AND
// against the other blocks of the same form (same machine, same date).
export const overlapErrors = (entries, occupied = {}, { editSlot = null, saved = null, words = MACHINE_TIME_WORDS } = {}) =>
  entries.map((v, i) => {
    const mine = timeInterval(v.machineOnTime, v.machineOffTime);
    if (!mine || blank(v.machine) || blank(v.date) || timesUnchanged(v, saved)) return {};
    const others = [
      ...(occupied[`${v.machine}|${v.date}`] || []).filter((o) => !isEditedRow(o, v, editSlot, saved)),
      ...entries.filter((o, j) => j !== i && o.machine === v.machine && o.date === v.date),
    ]
      .map((o) => timeInterval(o.machineOnTime, o.machineOffTime))
      .filter(Boolean);
    const hit = others.find((o) => intervalsOverlap(mine, o));
    if (!hit) return {};
    // Point at the box to change: the start if it lands inside the other
    // entry, otherwise the end that runs into it.
    const startInside = mine.start >= hit.start && mine.start < hit.end;
    return {
      [startInside ? "machineOnTime" : "machineOffTime"]:
        `${startInside ? words.start : words.end} overlaps another entry for ${words.owner} on this date (${intervalText(hit)})`,
    };
  });

// One machine (or worker) takes at most this many entries on a date; the
// server refuses one more on Save (saveRow's MAX_SLOTS = DEFAULT_MAX_SLOTS in
// server/models/entryCommon.js — keep the two in step).
export const MAX_ENTRIES_PER_DAY = 12;

const dayText = (iso) => {
  const [y, m, d] = String(iso).split("-");
  return `${d}/${m}/${y}`;
};

// The server's "already has N entries" refusal, said on the box as soon as the
// machine and date are picked instead of only after Save. A block still on
// its own saved date and machine (edit) is one of those entries, not a new
// one. Earlier blocks of the same form count too: they're saved first.
// `who(machineId)` names the row key the way the server does ("This machine",
// or the worker's name). `max`: a sheet that takes more entries a day
// (BEFORE POWDER COATING) passes its own. { machine | date: message } per block.
export const slotsFullErrors = (entries, occupied = {}, { editSlot = null, saved = null, who = () => "This machine", max = MAX_ENTRIES_PER_DAY } = {}) =>
  entries.map((v, i) => {
    if (blank(v.machine) || blank(v.date)) return {};
    if (saved && v.date === saved.date && v.machine === saved.machine) return {};
    const taken =
      (occupied[`${v.machine}|${v.date}`] || []).filter((o) => !isEditedRow(o, v, editSlot, saved)).length +
      entries.filter((o, j) => j < i && o.machine === v.machine && o.date === v.date).length;
    if (taken < max) return {};
    const full = `${who(v.machine)} already has ${max} entries on ${dayText(v.date)}`;
    // An edited row is moved by its Date (its machine stays locked); a new one
    // is placed by its Machine / Worker.
    return saved ? { date: `${full} — can't move this entry there` } : { machine: `${full} — edit one of them instead` };
  });

// One operator runs one machine at a time: on a date, their entries on DIFFERENT
// machines can't overlap in time. `operatorOccupied` maps "operator|date" → the
// server's saved entries [{ machine, machineName, slot, machineOnTime,
// machineOffTime }] for that operator (any machine); `machineName(id)` names the
// machine of another block in the same form. `editing` = { machine, slot } is the
// saved row being edited (not "another" entry). Checked only when the times or the
// operator are new or changed, so an older row that already breaks it stays editable.
// Same-machine clashes are overlapErrors' job. Keep in step with the server's saveRow.
export const operatorOverlapErrors = (entries, operatorOccupied = {}, { editing = null, saved = null, machineName = () => "" } = {}) =>
  entries.map((v, i) => {
    const op = String(v.operator ?? "").trim();
    const mine = timeInterval(v.machineOnTime, v.machineOffTime);
    if (!op || !mine || blank(v.machine) || blank(v.date)) return {};
    if (timesUnchanged(v, saved) && String(saved?.operator ?? "").trim() === op) return {};
    // The edited row itself only counts as itself on the date it was saved on.
    const isSelf = (o) => editing && o.machine === editing.machine && o.slot === editing.slot && (!saved || v.date === saved.date);
    const others = [
      ...(operatorOccupied[`${op}|${v.date}`] || [])
        .filter((o) => o.machine !== v.machine && !isSelf(o))
        .map((o) => ({ name: o.machineName, on: o.machineOnTime, off: o.machineOffTime })),
      ...entries
        .filter((o, j) => j !== i && String(o.operator ?? "").trim() === op && o.date === v.date && o.machine !== v.machine)
        .map((o) => ({ name: machineName(o.machine), on: o.machineOnTime, off: o.machineOffTime })),
    ]
      .map((o) => ({ ...o, interval: timeInterval(o.on, o.off) }))
      .filter((o) => o.interval);
    const hit = others.find((o) => intervalsOverlap(mine, o.interval));
    if (!hit) return {};
    const startInside = mine.start >= hit.interval.start && mine.start < hit.interval.end;
    return {
      [startInside ? "machineOnTime" : "machineOffTime"]:
        `Operator ${op} is already on machine ${hit.name || "another machine"} from ${intervalText(hit.interval)} on this date — an operator can't run two machines at the same time`,
    };
  });

// The downtime boxes on the form. Lunch / Rest is a stoppage too (it has its
// own box at the head of the group) and counts toward the total (see rowCalc).
export const DOWNTIME_KEYS = [
  "setupMin",
  "noManPowerMin",
  "materialShiftingMin",
  "noMaterialMin",
  "bdMechMin",
  "bdEleMin",
  "noPowerMin",
  "otherMin",
];

// Top to bottom, the way the form reads — the first key with an error is
// where Save scrolls to.
export const FIELD_ORDER = [
  "date",
  "machine",
  "operator",
  "itemName",
  "machineOnTime",
  "machineOffTime",
  "actualQty",
  "okQty",
  "rejectBreakdown",
  "rejectOtherRemark",
  "plannedOperatorShiftHours",
  "lunchMin",
  ...DOWNTIME_KEYS,
  "stoppageTotal",
  "otherMinRemark",
  ...CYCLE_OP_KEYS,
];

// The most stoppage (Lunch / Rest included) an entry can account for — the
// Machine Shift itself, since stoppage happens inside the machine's own
// ON–OFF span, not in some separate block of time beyond it. null until
// Machine ON/OFF are both usable. dayCalc's dayAvailH (productionSheet.js)
// is what keeps the OEE formulas correct regardless of how much of the
// shift this stoppage actually was — this cap is just the physical sanity
// bound (an entry can't log more downtime than the shift it happened in).
export const stoppageLimitMin = (v) => {
  const shiftMin = spanMinutes(v.machineOnTime, v.machineOffTime);
  if (shiftMin === null) return null;
  return shiftMin;
};

// A form block with Planned Operator Shift converted from the typed decimal hours
// (to the whole minute) ("" when it isn't a usable time).
// With the entry form's `plannedLock` (the machine's process, from Process Master), a row whose
// Planned is the locked day (a new entry on a locked process) is marked `plannedLocked`, as the
// server does on Save — so the day's figures count that 12 h once, not on top of the other
// entries'. An edited entry keeps the flag it was saved with (the form values carry it).
// A manual shift (the form's "manual shift" tick) is typed hours: never plannedLocked.
export const withDecimalPlanned = (v, lock = null) => ({
  ...v,
  plannedOperatorShiftHours: parseShiftHours(v.plannedOperatorShiftHours).hours ?? "",
  ...(v.manualShift ? { plannedLocked: false } : lock && lock.locked && !lock.fromEntry ? { plannedLocked: true } : {}),
});

// The Rejection Master boxes as clean numbers: blanks dropped, the rest > 0.
export const cleanSplit = (split) =>
  Object.fromEntries(
    Object.entries(split || {})
      .map(([reason, v]) => [reason, blank(v) ? 0 : Number(v)])
      .filter(([, n]) => Number.isFinite(n) && n > 0),
  );

// One block's values → { fieldKey: message }. Empty object = ready to save.
// `saved` (edit mode) is the row's times as loaded — see timesUnchanged.
export const validateEntry = (v, { saved = null } = {}) => {
  const errors = {};
  const calc = rowCalc(v);

  if (blank(v.date)) errors.date = "Date is required";
  if (blank(v.machine)) errors.machine = "Machine No. is required";
  // Non Working: the machine did not run, so nothing else is asked for.
  if (isNonWorking(v)) return errors;
  if (blank(v.operator)) errors.operator = "Operator is required";
  if (blank(v.itemName)) errors.itemName = "Part Name is required";

  for (const [key, label] of [
    ["machineOnTime", "Machine ON Time"],
    ["machineOffTime", "Machine OFF Time"],
  ]) {
    if (blank(v[key])) errors[key] = `${label} is required`;
    else if (!normalizeTime(v[key])) errors[key] = "Enter a valid time";
  }
  // The machine runs within one day: OFF must come after ON.
  if (!errors.machineOnTime && !errors.machineOffTime && !timesUnchanged(v, saved)) {
    const on = clock(v.machineOnTime);
    const off = clock(v.machineOffTime);
    if (on !== null && off !== null && off <= on) errors.machineOffTime = "Machine OFF Time must be after Machine ON Time";
  }

  // Actual can't beat what the shift could make; OK can't beat Actual.
  const actual = num(v.actualQty);
  if (blank(v.actualQty)) errors.actualQty = "Actual Quantity is required";
  else if (!Number.isFinite(actual) || actual < 0) errors.actualQty = "Must be 0 or more";
  else if (isNum(calc.idealQty) && actual > calc.idealQty) {
    errors.actualQty = `Actual can't be more than Ideal Quantity (${calc.idealQty})`;
  }

  const ok = num(v.okQty);
  if (blank(v.okQty)) errors.okQty = "OK Quantity is required";
  else if (!Number.isFinite(ok) || ok < 0) errors.okQty = "Must be 0 or more";
  else if (isNum(actual) && ok > actual) errors.okQty = `OK can't be more than Actual Quantity (${actual})`;

  // Rejected = Actual − OK, and every rejected piece needs a reason. Can only
  // be checked once Actual and OK are both usable.
  const rejectedKnown = isNum(actual) && isNum(ok) && ok <= actual;
  const rejected = rejectedKnown ? actual - ok : 0;
  const split = cleanSplit(v.rejectBreakdown);
  const splitTotal = Object.values(split).reduce((s, n) => s + n, 0);
  if (Object.values(v.rejectBreakdown || {}).some((n) => !blank(n) && (!Number.isFinite(Number(n)) || Number(n) < 0))) {
    errors.rejectBreakdown = "Rejected quantities must be 0 or more";
  } else if (rejectedKnown && splitTotal < rejected) {
    errors.rejectBreakdown = `${rejected - splitTotal} of ${rejected} rejected piece(s) still have no reason — the boxes must add up to the rejected quantity`;
  } else if (rejectedKnown && splitTotal > rejected) {
    errors.rejectBreakdown =
      rejected > 0
        ? `Split is ${splitTotal - rejected} more than the ${rejected} rejected — the boxes must add up to the rejected quantity`
        : "Nothing was rejected (Actual − OK is 0), so these boxes should be empty";
  }
  if (split.Other > 0 && blank(v.rejectOtherRemark)) {
    errors.rejectOtherRemark = 'Remark is required when "Other" is a reject reason';
  }

  // Planned Operator Shift is typed as hours:minutes (7:45 = 7 h 45 min).
  const plannedParse = parseShiftHours(v.plannedOperatorShiftHours);
  const planned = plannedParse.hours;
  if (blank(v.plannedOperatorShiftHours)) errors.plannedOperatorShiftHours = "Planned Operator Shift is required";
  else if (planned === null) errors.plannedOperatorShiftHours = "Enter hours:minutes, like 8:30 or 5:20";
  else if (planned <= 0 || planned > 24) errors.plannedOperatorShiftHours = "Must be more than 0:00 and at most 24:00";
  else {
    // The operator's planned shift has to cover the time the machine ran —
    // once that time makes sense. With OFF not after ON the span would wrap
    // past midnight (23 h and the like), and the OFF box already says what's wrong.
    const shiftMin = errors.machineOffTime ? null : spanMinutes(v.machineOnTime, v.machineOffTime);
    if (shiftMin !== null && Math.round(planned * 60) < shiftMin) {
      errors.plannedOperatorShiftHours = `Planned Operator Shift can't be less than the Machine Shift (${hoursToHm(shiftMin / 60)})`;
    }
  }
  v = withDecimalPlanned(v);

  // Lunch / Rest is optional, like every other stoppage box: blank counts as 0.
  const lunch = num(v.lunchMin);
  if (!blank(v.lunchMin) && (!Number.isFinite(lunch) || lunch < 0 || lunch > 1440)) errors.lunchMin = "0–1440";

  for (const key of DOWNTIME_KEYS) {
    const n = num(v[key]);
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > 1440)) errors[key] = "0–1440";
  }
  for (const key of CYCLE_OP_KEYS) {
    const n = num(v[key]);
    if (n !== null && (!Number.isFinite(n) || n < 0)) errors[key] = "Must be 0 or more";
  }

  const limit = stoppageLimitMin(v);
  if (limit !== null && calc.totalStoppageMin > limit) {
    errors.stoppageTotal = `Total stoppage is ${calc.totalStoppageMin} min but the Machine Shift is only ${limit} min`;
  }
  if (num(v.otherMin) > 0 && blank(v.otherMinRemark)) {
    errors.otherMinRemark = "Remark is required when Other downtime is entered";
  }

  return errors;
};

// The first field with an error, in form order — { index, field } — or null.
export const firstError = (errorsList) => {
  for (let index = 0; index < errorsList.length; index += 1) {
    const errors = errorsList[index] || {};
    const field = FIELD_ORDER.find((k) => errors[k]) || Object.keys(errors)[0];
    if (field) return { index, field };
  }
  return null;
};

