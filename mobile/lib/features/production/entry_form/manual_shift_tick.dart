import 'package:flutter/material.dart';

import '../shared/planned_shift.dart' show ShiftSetting, manualShiftHint;
import '../shared/shift_hours.dart' show hoursToHm;
import 'entry_style.dart';

/// "Enter manual Operator Planned Shift" — port of the web's
/// Components/Production/ManualShiftToggle.jsx. Every entry form shows it under
/// its first line when the block's process locks the Planned Operator Shift but
/// allows a manual one (Process Master's "Allow manual Operator Planned Shift in
/// data entry"). Ticked, the Planned Operator Shift box unlocks (and its line
/// opens) so this entry's own hours can be typed; the entry is then worked out
/// on them and goes to OEE Review, counted in the daily and weekly totals only
/// once its approver approves it.
///
/// [setting] is the block's full setting (`plannedShiftFor`); nothing shows
/// unless the process allows a manual shift, or the entry being edited was
/// saved with one (so it can be unticked).
class ManualShiftTick extends StatelessWidget {
  const ManualShiftTick({super.key, required this.setting, required this.checked, required this.onChanged});

  final ShiftSetting? setting;
  final bool checked;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final s = setting;
    if (s == null || !s.offersManual) return const SizedBox.shrink();
    // The process stopped allowing it: an entry saved manual may only go back to the lock.
    final canTick = s.manualAllowed || checked;
    final scheme = Theme.of(context).colorScheme;
    final dark = scheme.brightness == Brightness.dark;
    final amber = dark ? const Color(0xFFB45309) : const Color(0xFFF59E0B);
    final fill = checked
        ? (dark ? const Color(0xFFF59E0B).withValues(alpha: 0.12) : const Color(0xFFFFFBEB))
        : EntryStyle.fill(context);
    final hint = manualShiftHint(s, checked: checked, hm: hoursToHm(s.hours));
    void toggle() => onChanged(!checked);
    return Semantics(
      key: const ValueKey('manual-shift-toggle'),
      checked: checked,
      enabled: canTick,
      label: 'Enter manual Operator Planned Shift',
      hint: hint,
      excludeSemantics: true,
      onTap: canTick ? toggle : null,
      child: Material(
        color: fill,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(EntryStyle.radius),
          side: BorderSide(color: checked ? amber : scheme.outlineVariant),
        ),
        child: InkWell(
          key: const ValueKey('manual-shift-check'),
          borderRadius: BorderRadius.circular(EntryStyle.radius),
          onTap: canTick ? toggle : null,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(4, 4, 12, 8),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ExcludeFocus(
                  child: IgnorePointer(
                    child: Checkbox(
                      value: checked,
                      onChanged: canTick ? (_) {} : null,
                      visualDensity: VisualDensity.compact,
                      materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                  ),
                ),
                const SizedBox(width: 2),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Enter manual Operator Planned Shift',
                          style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                            height: 1.25,
                            color: canTick ? scheme.onSurface : scheme.onSurfaceVariant,
                          ),
                        ),
                        const SizedBox(height: 3),
                        Text(
                          hint,
                          style: TextStyle(fontSize: EntryStyle.noteSize, height: 1.3, color: EntryStyle.hint(context)),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
