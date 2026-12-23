// Manual Operator Planned Shift, the hours:minutes Planned box and the entries
// held out of the totals — the phone's half of the web's ManualShiftToggle.jsx,
// ShiftHoursInput.jsx, utils/plannedShift.js (entryShiftLock / activeShiftLock),
// utils/reviewNotice.js (manualShiftText / heldNoteText / reviewNotice) and the
// dashboard's held note. Keep in step with client/src/utils/entryValidation.test.mjs
// and reviewNotice.test.mjs.

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/notifications/notification_model.dart';
import 'package:indo/features/production/dashboard/data/dashboard_models.dart';
import 'package:indo/features/production/entry_form/entry_number_input.dart';
import 'package:indo/features/production/entry_form/manual_shift_tick.dart';
import 'package:indo/features/production/process_master/process_master_logic.dart';
import 'package:indo/features/production/shared/limit_notice.dart';
import 'package:indo/features/production/shared/planned_shift.dart';
import 'package:indo/features/production/shared/production_entry_validation.dart';
import 'package:indo/features/production/shared/shift_hours.dart';

const _machines = [
  {'_id': 'm1', 'machineName': 'CNC-1', 'process': 'p1'},
];
const _allowed = [
  {'_id': 'p1', 'plannedShiftLocked': true, 'plannedShiftHours': 12, 'manualShiftAllowed': true},
];
const _notAllowed = [
  {'_id': 'p1', 'plannedShiftLocked': true, 'plannedShiftHours': 12},
];

TextEditingValue _v(String t) => TextEditingValue(text: t, selection: TextSelection.collapsed(offset: t.length));

void main() {
  group('hours:minutes Planned box', () {
    test('a stored shift shows as hours:minutes, and 7:45 reads back as 7 h 45 min', () {
      expect(hoursToShiftInput(7.75), '7:45');
      expect(hoursToShiftInput(12), '12:00');
      expect(hoursToShiftInput(16 / 3), '5:20');
      expect(parseShiftHours('7:45').hours, 7.75);
      expect(parseShiftHours('7:60').hours, isNull);
      // A decimal from before (a saved draft) still reads.
      expect(parseShiftHours('7.5').hours, 7.5);
    });

    test('typedShift: "." and "," type the ":", minutes past 59 are refused', () {
      expect(typedShift('7.45').text, '7:45');
      expect(typedShift('7,45').text, '7:45');
      expect(typedShift('7:60'), (text: null, reason: 'minutes'));
      expect(typedShift('7a').reason, 'format');
      expect(typedShift('123').reason, 'format');
    });

    test('ShiftHoursFormatter keeps 7:45, refuses a 60th minute and more than 24 hours', () {
      var minutes = 0;
      double? over;
      final f = ShiftHoursFormatter(max: 24, onMinutesOver: () => minutes++, onExceedMax: (m) => over = m);
      expect(f.formatEditUpdate(_v('7:4'), _v('7:45')).text, '7:45');
      expect(f.formatEditUpdate(_v('7'), _v('7.')).text, '7:');
      expect(f.formatEditUpdate(_v('7:6'), _v('7:60')).text, '7:6');
      expect(minutes, 1);
      expect(f.formatEditUpdate(_v('24:0'), _v('24:01')).text, '24:0');
      expect(over, 24);
      // A value that is already over may still fall (backspace).
      expect(f.formatEditUpdate(_v('25'), _v('2')).text, '2');
    });
  });

  group('manual shift setting (web entryShiftLock / activeShiftLock)', () {
    test('the process offers the tick only when Process Master allows it', () {
      expect(shiftSettingOf(_allowed.first)!.manualAllowed, isTrue);
      expect(shiftSettingOf(_notAllowed.first)!.manualAllowed, isFalse);
      expect(shiftSettingOf(_notAllowed.first)!.offersManual, isFalse);
    });

    test('ticked and allowed: the box is typed by hand and keeps its hours', () {
      final s = plannedShiftFor(machineId: 'm1', machines: _machines, processes: _allowed, manualShift: true)!;
      expect(s.manual, isTrue);
      expect(activeShift(s), isNull);
      expect(plannedShiftDefault(s), isNull);
      final off = plannedShiftFor(machineId: 'm1', machines: _machines, processes: _allowed)!;
      expect(activeShift(off), off);
      expect(plannedShiftDefault(off), '12:00');
    });

    test('not allowed: a tick does nothing; an entry saved manual keeps its tick to untick', () {
      final s = plannedShiftFor(machineId: 'm1', machines: _machines, processes: _notAllowed, manualShift: true)!;
      expect(s.manual, isFalse);
      final saved = plannedShiftFor(
        machineId: 'm1',
        machines: _machines,
        processes: _notAllowed,
        isEdit: true,
        savedPlanned: 8,
        manualShift: true,
        savedManual: true,
      )!;
      expect(saved.offersManual, isTrue);
      expect(saved.fromEntry, isTrue);
      // Unticked: back to the process's own hours.
      final unticked = plannedShiftFor(machineId: 'm1', machines: _machines, processes: _notAllowed, isEdit: true, savedPlanned: 8, savedManual: true)!;
      expect(unticked.fromEntry, isFalse);
      expect(plannedShiftDefault(unticked), '12:00');
    });

    test('calculations use the typed hours, never the locked day', () {
      final v = withDecimalPlanned({'plannedOperatorShiftHours': '7:45', 'manualShift': true}, plannedLocked: true);
      expect(v['plannedOperatorShiftHours'], 7.75);
      expect(v['plannedLocked'], isFalse);
      expect(withDecimalPlanned({'plannedOperatorShiftHours': '12:00'}, plannedLocked: true)['plannedLocked'], isTrue);
    });

    test('the tick says what it does', () {
      final s = shiftSettingOf(_allowed.first)!;
      expect(manualShiftHint(s, checked: false, hm: '12:00'), contains('locked at 12:00 hr'));
      expect(manualShiftHint(s, checked: true, hm: '12:00'), contains('only once its approver approves it'));
    });
  });

  group('Process Master', () {
    test('the manual-shift tick loads, saves and shows in the table', () {
      expect(initialProcessValues()['manualShiftAllowed'], isFalse);
      expect(valuesFromProcess({'manualShiftAllowed': true})['manualShiftAllowed'], isTrue);
      expect(processPayload({...initialProcessValues(), 'manualShiftAllowed': true})['manualShiftAllowed'], isTrue);
      expect(plannedShiftText({'plannedShiftHours': 12, 'manualShiftAllowed': true}), 'Locked · 12 hr · manual allowed');
      expect(plannedShiftText({'plannedShiftHours': 12}), 'Locked · 12 hr');
    });

    test('only someone who may lock / unlock may change it (server shiftChangeError)', () {
      final current = {'plannedShiftLocked': true, 'plannedShiftHours': 12, 'manualShiftAllowed': false};
      expect(shiftChangeAllowed(current: current, next: {'manualShiftAllowed': true}, isAdmin: false), isFalse);
      expect(shiftChangeAllowed(current: current, next: {'manualShiftAllowed': false}, isAdmin: false), isTrue);
      expect(shiftChangeAllowed(current: current, next: {'manualShiftAllowed': true}, isAdmin: true), isTrue);
    });
  });

  group('OEE Review words', () {
    test('manualShiftText', () {
      expect(manualShiftText({'hours': 10, 'lockedHours': 12}), 'Manual Operator Shift: 10:00 hr (locked at 12:00 hr)');
      expect(manualShiftText({'hours': 7.75}), 'Manual Operator Shift: 7:45 hr');
      expect(manualShiftText(null), '');
    });

    test('heldNoteText', () {
      expect(heldNoteText(), '');
      expect(
        heldNoteText(pending: 3, rejected: 1),
        'Not counted: 3 entries waiting for OEE Review approval and 1 entry rejected in OEE Review. An entry held for OEE Review counts in these totals only once its approver approves it.',
      );
      expect(heldNoteText(pending: 1), startsWith('Not counted: 1 entry waiting for OEE Review approval.'));
    });

    test('the after-Save popup names the manual shift and says it is not counted yet', () {
      final n = reviewSavedNotice([
        {
          'review': {
            'manualShift': {'hours': 8, 'lockedHours': 12},
            'flagged': const [],
          },
        },
      ]);
      expect(n.details.single.label, 'Manual Operator Shift');
      expect(n.details.single.value, '8:00 hr (locked at 12:00 hr)');
      expect(n.message, contains('not counted in the daily and weekly totals'));
      expect(n.hint, contains('manual Operator Planned Shift'));
    });

    test('the "review needed" notification carries the manual shift', () {
      final item = AppNotification.fromJson({
        '_id': 'n1',
        'title': 'Manual Operator Shift — review needed',
        'type': 'oeeReview',
        'referenceId': {
          'details': {
            'machineName': 'CNC-1',
            'flagged': const [],
            'manualShift': {'hours': 8, 'lockedHours': 12, 'text': 'Manual Operator Shift: 8:00 hr (locked at 12:00 hr)'},
          },
        },
      });
      expect(item.reviewDetails!.manualShift, 'Manual Operator Shift: 8:00 hr (locked at 12:00 hr)');
      final noText = AppNotification.fromJson({
        '_id': 'n2',
        'type': 'oeeReview',
        'referenceId': {
          'details': {
            'manualShift': {'hours': 7.5},
          },
        },
      });
      expect(noText.reviewDetails!.manualShift, 'Manual Operator Shift: 7:30 hr');
    });
  });

  test('the dashboard reads and merges the held counts', () {
    final a = DashboardEntries.fromResponse({
      'data': const [],
      'held': {'pending': 2, 'rejected': 1},
    });
    expect(a.heldPending, 2);
    expect(a.heldRejected, 1);
    final b = DashboardEntries.fromResponse({'data': const []});
    expect(b.heldPending, 0);
    final m = DashboardEntries.merge([a, a, b]);
    expect(m.heldPending, 4);
    expect(m.heldRejected, 2);
  });

  group('ManualShiftTick', () {
    Future<void> pump(WidgetTester t, ShiftSetting? s, bool checked, ValueChanged<bool> onChanged, {Brightness b = Brightness.light}) =>
        t.pumpWidget(MaterialApp(
          theme: ThemeData(brightness: b),
          home: Scaffold(body: ManualShiftTick(setting: s, checked: checked, onChanged: onChanged)),
        ));

    testWidgets('shows only when the process allows it, and ticks', (t) async {
      final changes = <bool>[];
      await pump(t, shiftSettingOf(_notAllowed.first), false, changes.add);
      expect(find.text('Enter manual Operator Planned Shift'), findsNothing);
      await pump(t, shiftSettingOf(_allowed.first), false, changes.add);
      expect(find.text('Enter manual Operator Planned Shift'), findsOneWidget);
      await t.tap(find.byKey(const ValueKey('manual-shift-check')));
      expect(changes, [true]);
    });

    testWidgets('dark mode and a 320 px phone: no overflow', (t) async {
      t.view.physicalSize = const Size(320, 640);
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.reset);
      await pump(t, shiftSettingOf(_allowed.first), true, (_) {}, b: Brightness.dark);
      expect(t.takeException(), isNull);
      expect(find.textContaining('only once its approver approves it'), findsOneWidget);
    });
  });
}
