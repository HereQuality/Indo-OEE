import 'production_sheet_calc.dart' show jsToNumber;
import 'shift_hours.dart' show hoursToShiftInput;

/// The Operator Planned Shift a machine's entries must use, from its process
/// (Process Master) — a port of client/src/utils/plannedShift.js (and the rule
/// in server/utils/plannedShift.js, which enforces it on Save).
///
/// Locked — the default, and what a process saved before the setting existed
/// reads as — is the hours set on the process (12 unless an Admin changed
/// them); unlocked (or a machine in no process) is `null`: the hours are typed
/// by hand on each entry.
///
/// A locked process may also allow a Manual Operator Shift (Process Master tick,
/// `manualShiftAllowed`): the entry form then offers an "Enter manual Operator
/// Planned Shift" tick, which unlocks the box for that one entry. Such an entry
/// is worked out on its typed hours and always goes to OEE Review — it counts
/// in the totals only once its approver approves it.
const double lockedShiftHours = 12;

/// What a form block's Planned Operator Shift box does under a setting.
class ShiftSetting {
  const ShiftSetting({
    required this.locked,
    required this.hours,
    this.fromEntry = false,
    this.manualAllowed = false,
    this.manual = false,
    this.savedManual = false,
  });

  /// Always true for a setting [shiftSettingOf] returns (unlocked = no setting).
  final bool locked;

  /// Decimal hours the box is fixed at.
  final double hours;

  /// An edited entry keeps the shift it was SAVED with (a later change to the
  /// setting never rewrites it): the box is read-only but holds the entry's own
  /// hours.
  final bool fromEntry;

  /// The process allows a manual shift on its entries (Process Master tick).
  final bool manualAllowed;

  /// This block's "manual shift" tick is on and allowed: the box is typed by
  /// hand, like an unlocked process's (web `lock.manual`).
  final bool manual;

  /// The entry being edited was saved with a manual shift — its tick stays
  /// offered (to untick) even if the process stopped allowing it.
  final bool savedManual;

  /// Whether the form offers the "manual shift" tick at all.
  bool get offersManual => manualAllowed || savedManual;

  /// The box text ("7.5" for 7.5 hr) a new entry is filled with.
  String get boxText => hoursToShiftInput(hours);

  ShiftSetting copyWith({bool? fromEntry, bool? manual, bool? savedManual}) => ShiftSetting(
        locked: locked,
        hours: hours,
        fromEntry: fromEntry ?? this.fromEntry,
        manualAllowed: manualAllowed,
        manual: manual ?? this.manual,
        savedManual: savedManual ?? this.savedManual,
      );

  @override
  bool operator ==(Object other) =>
      other is ShiftSetting &&
      other.locked == locked &&
      other.hours == hours &&
      other.fromEntry == fromEntry &&
      other.manualAllowed == manualAllowed &&
      other.manual == manual &&
      other.savedManual == savedManual;

  @override
  int get hashCode => Object.hash(locked, hours, fromEntry, manualAllowed, manual, savedManual);

  @override
  String toString() =>
      'ShiftSetting(locked: $locked, hours: $hours, fromEntry: $fromEntry, manualAllowed: $manualAllowed, manual: $manual, savedManual: $savedManual)';
}

/// Web `activeShiftLock`: the setting the Planned Operator Shift box obeys —
/// none while the block's manual tick is on (the box is typed by hand).
ShiftSetting? activeShift(ShiftSetting? s) => (s == null || s.manual) ? null : s;

/// Web `lockedHours`: the process's hours when 0 < h <= 24, else 12.
double lockedHoursOf(Map<String, dynamic>? process) {
  final h = jsToNumber(process?['plannedShiftHours']);
  return h.isFinite && h > 0 && h <= 24 ? h : lockedShiftHours;
}

/// Web `shiftSettingOf`: null when the process leaves the hours to the entry.
ShiftSetting? shiftSettingOf(Map<String, dynamic>? process) {
  if (process == null) return null;
  if (process['plannedShiftLocked'] == false) return null;
  return ShiftSetting(locked: true, hours: lockedHoursOf(process), manualAllowed: process['manualShiftAllowed'] == true);
}

/// Web `shiftSettingForMachine`: the setting for one machine id, given the
/// machine and process lists the entry pages already load.
ShiftSetting? shiftSettingForMachine(
  Object? machineId,
  List<Map<String, dynamic>> machines,
  List<Map<String, dynamic>> processes,
) {
  Map<String, dynamic>? machine;
  for (final m in machines) {
    if ('${m['_id']}' == '${machineId ?? ''}') {
      machine = m;
      break;
    }
  }
  final owner = machine?['process'];
  if (owner == null || owner == '' || owner == false || owner == 0) return null;
  final id = owner is Map ? '${owner['_id']}' : '$owner';
  for (final p in processes) {
    if ('${p['_id']}' == id) return shiftSettingOf(p);
  }
  return shiftSettingOf(null);
}

/// The setting a form block uses (web `entryShiftLock`): [shiftSettingForMachine],
/// with `fromEntry` set while EDITING an entry that already carries a saved
/// shift (the web's `editing.savedPlanned`) — then the box keeps the saved
/// hours — and `manual` while the block's [manualShift] tick is on and the
/// process allows it. Unticking an entry saved manual ([savedManual]) goes back
/// to the process's own hours.
ShiftSetting? plannedShiftFor({
  required Object? machineId,
  required List<Map<String, dynamic>> machines,
  required List<Map<String, dynamic>> processes,
  bool isEdit = false,
  Object? savedPlanned,
  bool manualShift = false,
  bool savedManual = false,
}) {
  final s = shiftSettingForMachine(machineId, machines, processes);
  if (s == null) return null;
  final saved = isEdit && savedManual;
  final hasSaved = isEdit && savedPlanned != null && savedPlanned != '';
  return s.copyWith(
    fromEntry: hasSaved && !(saved && !manualShift),
    manual: manualShift && s.manualAllowed,
    savedManual: saved,
  );
}

/// The box text a block should hold under [setting], or null when it should be
/// left alone (no setting, the entry keeps its own saved hours, or the manual
/// tick is on). The editor writes this into `plannedOperatorShiftHours` when it differs.
String? plannedShiftDefault(ShiftSetting? setting) =>
    (setting == null || setting.fromEntry || setting.manual) ? null : setting.boxText;

/// What the "Enter manual Operator Planned Shift" tick says under it
/// (web ManualShiftToggle.jsx). [hm] is `hoursToHm(setting.hours)`.
String manualShiftHint(ShiftSetting setting, {required bool checked, required String hm}) => checked
    ? setting.manualAllowed
        ? "Type this entry's hours in Planned Operator Shift below (locked at $hm hr in Process Master). It goes to OEE Review and counts in the daily and weekly totals only once its approver approves it."
        : "Saved with a manual shift. Manual shifts are now turned off for this process, so the hours can't be changed — untick to go back to the locked $hm hr."
    : 'The shift is locked at $hm hr in Process Master. Tick to type a different Planned Operator Shift for this entry — it then goes to OEE Review.';

/// The note under a locked Planned Operator Shift box (web ProductionEntryForm).
/// [hm] is `hoursToHm(setting.hours)` ("12:00").
String plannedShiftReason(ShiftSetting setting, String hm) => setting.fromEntry
    ? 'Kept as this entry was saved — set by Process Master'
    : setting.locked
        ? 'Fixed at $hm hr — locked in Process Master'
        : 'Set to $hm hr in Process Master';

/// Server rule `shiftChangeError` (controllers/process.controller.js): only an
/// Admin / Super Admin may change a process's Operator Planned Shift — the lock,
/// the hours (even those kept behind a lock) or the manual-shift tick. Anyone else may still save
/// the rest of the process as long as what they send matches what is there.
/// The phone's Process Master screen hides the lock/hours for anyone else; this is the same rule.
bool shiftChangeAllowed({
  required Map<String, dynamic>? current,
  required Map<String, dynamic> next,
  required bool isAdmin,
}) {
  final beforeLocked = current?['plannedShiftLocked'] != false;
  final beforeHours = current?['plannedShiftHours'] ?? 12;
  final afterLocked = next.containsKey('plannedShiftLocked') ? next['plannedShiftLocked'] != false && next['plannedShiftLocked'] != 'false' : beforeLocked;
  final afterHours = next.containsKey('plannedShiftHours') && next['plannedShiftHours'] != '' && next['plannedShiftHours'] != null ? next['plannedShiftHours'] : beforeHours;
  // The manual-shift tick is part of the setting too (server `shiftChangeError`).
  final beforeManual = current?['manualShiftAllowed'] == true;
  final afterManual = next.containsKey('manualShiftAllowed') ? next['manualShiftAllowed'] == true || next['manualShiftAllowed'] == 'true' : beforeManual;
  final changed = beforeLocked != afterLocked || jsToNumber(beforeHours) != jsToNumber(afterHours) || beforeManual != afterManual;
  return !changed || isAdmin;
}
