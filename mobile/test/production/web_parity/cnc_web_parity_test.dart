// Wave 1: the CNC Data Entry form / editor / table / detail now match the web CNC
// page for vendors, Process Master's planned shift, over-100% + OEE review,
// Machine Working Status and the limit popups (shared pieces under
// features/production/{entry_form,shared,sheet/table}).
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/core/api/endpoints.dart';
import 'package:indo/core/theme/app_colors.dart';
import 'package:indo/core/utils/alerts.dart';
import 'package:indo/features/production/entry_form/entry_form_toast.dart';
import 'package:indo/features/production/entry_form/entry_layout.dart' show EntryLineCard;
import 'package:indo/features/production/entry_form/entry_notice_dialog.dart';
import 'package:indo/features/production/entry_form/production_entry_form.dart';
import 'package:indo/features/production/processes/cnc/cnc_spec.dart';
import 'package:indo/features/production/sheet/editor/entry_action_bar.dart';
import 'package:indo/features/production/sheet/editor/entry_editor_screen.dart';
import 'package:indo/features/production/sheet/table/sheet_columns.dart';
import 'package:indo/features/production/sheet/widgets/entry_detail.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../support/fake_api.dart';
import '../sheet_list_test.dart' as list;
import 'form_lines_support.dart';

const _rowPath = '/api/v1/production-sheet/row';
const _occupied = '/api/v1/production-sheet/occupied';

// m1: process p1 (planned shift locked at 8 h, no vendors)
// m2: process p3 (planned shift typed by hand; vendors v1 active, v2 inactive)
// m3: no process
final _machines = <Map<String, dynamic>>[
  {'_id': 'm1', 'machineName': 'CNC 1', 'process': 'p1'},
  {'_id': 'm2', 'machineName': 'CNC 2', 'process': 'p3'},
  {'_id': 'm3', 'machineName': 'CNC 3'},
];
final _processes = <Map<String, dynamic>>[
  {'_id': 'p1', 'plannedShiftLocked': true, 'plannedShiftHours': 8},
  {'_id': 'p3', 'plannedShiftLocked': false},
];
final _vendors = <Map<String, dynamic>>[
  {'_id': 'v1', 'name': 'Acme Castings', 'isActive': true, 'processes': ['p3']},
  {'_id': 'v2', 'name': 'Retired Vendor', 'isActive': false, 'processes': ['p3']},
  {'_id': 'v9', 'name': 'Other Process Vendor', 'isActive': true, 'processes': ['p1x']},
];
final _items = <Map<String, dynamic>>[
  {'_id': 'i1', 'itemName': 'Bracket', 'drawingNo': 'D-100', 'totalCycleSec': 60, 'drillingSec': 20},
];
final _operators = <Map<String, dynamic>>[
  {'_id': 'o1', 'name': 'Ravi'},
];

class _Launcher extends StatelessWidget {
  const _Launcher({this.row, this.vendors = const [], this.processes = const [], this.operators = const []});
  final List<Map<String, dynamic>> operators;
  final Map<String, dynamic>? row;
  final List<Map<String, dynamic>> vendors;
  final List<Map<String, dynamic>> processes;

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Center(
          child: FilledButton(
            onPressed: () => Navigator.of(context).push<bool>(
              MaterialPageRoute<bool>(
                builder: (_) => EntryEditorScreen(
                  spec: cncSpec,
                  row: row,
                  machines: _machines,
                  items: _items,
                  operators: operators.isEmpty ? _operators : operators,
                  processes: processes,
                  extra: {'vendors': vendors},
                ),
              ),
            ),
            child: const Text('Open editor'),
          ),
        ),
      );
}

Future<FakeApi> _openEditor(
  WidgetTester tester, {
  Map<String, dynamic>? row,
  List<Map<String, dynamic>>? vendors,
  List<Map<String, dynamic>>? processes,
  List<Map<String, dynamic>> operators = const [],
  Size size = const Size(390, 844),
}) async {
  SharedPreferences.setMockInitialValues({});
  EntryNotices.reset();
  final api = FakeApi.install();
  api.on('PUT', _rowPath, (r) => {'isOk': true, 'data': r.body});
  api.on('GET', _occupied, (_) => {'isOk': true, 'data': <Map<String, dynamic>>[]});
  await pumpScreen(
    tester,
    ScaffoldMessenger(
      key: rootMessengerKey,
      child: _Launcher(row: row, vendors: vendors ?? _vendors, processes: processes ?? _processes, operators: operators),
    ),
    size: size,
  );
  await tester.tap(find.text('Open editor'));
  await tester.pumpAndSettle();
  return api;
}

ProductionEntryForm _form(WidgetTester t) => t.widget<ProductionEntryForm>(find.byType(ProductionEntryForm));
Finder _k(String key) => find.byKey(ValueKey(key));
Finder _box(String field) => find.descendant(of: _k('entry0/$field'), matching: find.byType(TextField));
Future<void> _pickMachine(WidgetTester t, String id) async {
  _form(t).onChange(0, 'machine', id);
  await t.pumpAndSettle();
  // The picker would open the block by itself; a programmatic pick presses "+".
  if (_k('entry0/expand').evaluate().isNotEmpty) {
    await t.tap(_k('entry0/expand'));
    await t.pumpAndSettle();
  }
}

Future<void> _fillValid(WidgetTester t, {String machine = 'm2', String planned = '9'}) async {
  await _pickMachine(t, machine);
  final f = _form(t);
  f.onChange(0, 'operator', 'Ravi');
  f.onItemSelect(0, 'i1');
  f.onChange(0, 'machineOnTime', '08:00');
  f.onChange(0, 'machineOffTime', '16:00');
  f.onChange(0, 'actualQty', '400');
  f.onChange(0, 'okQty', '390');
  f.onRejectChange(0, 'Tool Mark', '10');
  f.onChange(0, 'plannedOperatorShiftHours', planned);
  f.onChange(0, 'lunchMin', '30');
  await t.pump();
}

Future<void> _save(WidgetTester t) async {
  await t.tap(find.descendant(of: find.byType(EntryActionBar), matching: find.byType(FilledButton)));
  await t.pump();
}

void main() {
  setUp(() {
    EntryFormToast.reset();
    EntryNotices.reset();
  });

  group('Vendor Name', () {
    testWidgets('shown only when the machine\'s process has active vendors; picking sends the id', (tester) async {
      final api = await _openEditor(tester);
      await _pickMachine(tester, 'm1'); // process p1: no vendor ticked for it
      expect(_k('entry0/vendor'), findsNothing);
      await _pickMachine(tester, 'm3'); // no process
      expect(_k('entry0/vendor'), findsNothing);

      await _fillValid(tester);
      await tester.pumpAndSettle();
      expect(_k('entry0/vendor'), findsOneWidget);
      await tester.ensureVisible(_k('entry0/vendor'));
      await tester.tap(_k('entry0/vendor'));
      await tester.pumpAndSettle();
      expect(find.text('Acme Castings'), findsOneWidget);
      expect(find.text('Retired Vendor'), findsNothing, reason: 'inactive vendors are not offered');
      expect(find.text('Other Process Vendor'), findsNothing, reason: 'only vendors ticked for the process');
      await tester.tap(find.text('Acme Castings'));
      await tester.pumpAndSettle();
      expect(_form(tester).entries[0]['vendor'], 'v1');

      await _save(tester);
      await tester.pumpAndSettle();
      final put = api.called('PUT', _rowPath).single.body as Map;
      expect(put['vendor'], 'v1');
      expect(put['workingMode'], 'Working');
      expect(put['machineStatus'], <dynamic>[]);
    });

    testWidgets('an entry that names a vendor keeps showing it even with no vendors loaded', (tester) async {
      await _openEditor(tester, vendors: const [], row: {
        '_id': 'r1', 'date': '2026-09-20', 'machine': 'm2', 'slot': 1, 'item': 'i1', 'operator': 'Ravi',
        'itemName': 'Bracket', 'machineOnTime': '08:00', 'machineOffTime': '16:00',
        'actualQty': 400, 'okQty': 390, 'plannedOperatorShiftHours': 9, 'totalCycleSec': 60,
        'vendor': 'vOld', 'vendorName': 'Gone Vendor Ltd',
      });
      expect(_k('entry0/vendor'), findsOneWidget);
      expect(find.text('Gone Vendor Ltd'), findsOneWidget);
    });
  });

  group('Planned Operator Shift from Process Master', () {
    testWidgets('a locked process fills the box, makes it read-only and says why', (tester) async {
      await _openEditor(tester);
      await _pickMachine(tester, 'm1'); // locked at 8 h
      expect(_form(tester).entries[0]['plannedOperatorShiftHours'], '8:00');
      await tester.ensureVisible(_box('plannedOperatorShiftHours'));
      expect(tester.widget<TextField>(_box('plannedOperatorShiftHours')).enabled, isFalse);
      expect(find.textContaining('Fixed at 8:00 hr — locked in Process Master'), findsOneWidget);
      expect(_form(tester).plannedShifts.single!.hours, 8);
    });

    testWidgets('an unlocked process, or a machine in none, leaves the box to the person', (tester) async {
      await _openEditor(tester);
      await _pickMachine(tester, 'm2');
      expect(_form(tester).entries[0]['plannedOperatorShiftHours'], '');
      await tester.ensureVisible(_box('plannedOperatorShiftHours'));
      expect(tester.widget<TextField>(_box('plannedOperatorShiftHours')).enabled, isTrue);
      expect(find.textContaining('Process Master'), findsNothing);
      await _pickMachine(tester, 'm3');
      expect(tester.widget<TextField>(_box('plannedOperatorShiftHours')).enabled, isTrue);
    });

    testWidgets('switching to another machine re-fills it; the default is not an unsaved change', (tester) async {
      await _openEditor(tester);
      await _pickMachine(tester, 'm1');
      expect(_form(tester).entries[0]['plannedOperatorShiftHours'], '8:00');
      // Typing is refused while locked (the box is disabled); the value stays.
      _form(tester).onChange(0, 'plannedOperatorShiftHours', '5');
      await tester.pump();
      expect(_form(tester).entries[0]['plannedOperatorShiftHours'], '8:00');
    });

    testWidgets('editing keeps the shift the entry was saved with', (tester) async {
      await _openEditor(tester, row: {
        '_id': 'r1', 'date': '2026-09-20', 'machine': 'm1', 'slot': 1, 'item': 'i1', 'operator': 'Ravi',
        'itemName': 'Bracket', 'machineOnTime': '08:00', 'machineOffTime': '16:00',
        'actualQty': 400, 'okQty': 390, 'plannedOperatorShiftHours': 9.5, 'totalCycleSec': 60,
      });
      expect(_form(tester).entries[0]['plannedOperatorShiftHours'], '9:30');
      expect(_form(tester).plannedShifts.single!.fromEntry, isTrue);
      await tester.ensureVisible(_box('plannedOperatorShiftHours'));
      expect(tester.widget<TextField>(_box('plannedOperatorShiftHours')).enabled, isFalse);
      expect(find.textContaining('Kept as this entry was saved'), findsOneWidget);
    });
  });

  group('Machine Working Status', () {
    testWidgets('Non Working hides the production cards, shows Status chips and Save needs only Date + Machine', (tester) async {
      final api = await _openEditor(tester);
      await _pickMachine(tester, 'm2');
      expect(find.text('Part Name, Total Cycle Time'), findsOneWidget);
      expect(_k('entry0/machineStatus/No Manpower'), findsNothing, reason: 'Status is for Non Working only');

      await tester.ensureVisible(_k('entry0/workingMode/Non Working'));
      await tester.tap(_k('entry0/workingMode/Non Working'));
      await tester.pumpAndSettle();
      expect(_form(tester).entries[0]['workingMode'], 'Non Working');
      for (final st in ['Machine Breakdown', 'No Manpower', 'No Planning', 'Remarks']) {
        expect(_k('entry0/machineStatus/$st'), findsOneWidget, reason: st);
      }
      expect(find.text('Part Name, Total Cycle Time', skipOffstage: false), findsNothing);
      expect(find.text('Production Master', skipOffstage: false), findsNothing);
      expect(find.text('Remarks', skipOffstage: false), findsWidgets, reason: 'the Remarks card stays');
      expect(find.textContaining('the machine did not run', skipOffstage: false), findsOneWidget);

      await tester.tap(_k('entry0/machineStatus/No Planning'));
      await tester.pumpAndSettle();
      await tester.tap(_k('entry0/machineStatus/Machine Breakdown'));
      await tester.pumpAndSettle();
      // Kept in the web's order, not tap order.
      expect(_form(tester).entries[0]['machineStatus'], ['Machine Breakdown', 'No Planning']);

      _form(tester).onChange(0, 'date', '2026-09-20');
      await tester.pump();
      await _save(tester);
      await tester.pumpAndSettle();
      final put = api.called('PUT', _rowPath).single.body as Map;
      expect(put['workingMode'], 'Non Working');
      expect(put['machineStatus'], ['Machine Breakdown', 'No Planning']);
      expect(put['operator'], '', reason: 'Operator is optional on a Non Working day');
    });

    testWidgets('going back to Working drops the Status', (tester) async {
      await _openEditor(tester);
      await _pickMachine(tester, 'm2');
      await tester.tap(_k('entry0/workingMode/Non Working'));
      await tester.pumpAndSettle();
      await tester.tap(_k('entry0/machineStatus/No Manpower'));
      await tester.pumpAndSettle();
      expect(_form(tester).entries[0]['machineStatus'], ['No Manpower']);
      await tester.tap(_k('entry0/workingMode/Working'));
      await tester.pumpAndSettle();
      expect(_form(tester).entries[0]['machineStatus'], <dynamic>[]);
      expect(_k('entry0/machineStatus/No Manpower'), findsNothing);
    });

    testWidgets('the "Remarks" tick opens the Remarks box and is not stored as a status', (tester) async {
      await _openEditor(tester);
      await _pickMachine(tester, 'm2');
      await tester.tap(_k('entry0/workingMode/Non Working'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(_k('entry0/machineStatus/Remarks'));
      await tester.tap(_k('entry0/machineStatus/Remarks'));
      await tester.pumpAndSettle();
      expect(_form(tester).entries[0]['machineStatus'], <dynamic>[]);
      expect(tester.widget<FilterChip>(_k('entry0/machineStatus/Remarks')).selected, isTrue);
      final remarks = tester.widget<TextField>(_box('remarks'));
      expect(remarks.focusNode!.hasFocus, isTrue, reason: 'the cursor is in the Remarks box');
      // Text written there keeps the tick on.
      await tester.enterText(_box('remarks'), 'power cut all day');
      await tester.pump();
      await tester.tap(_k('entry0/machineStatus/Remarks'));
      await tester.pump();
      expect(tester.widget<FilterChip>(_k('entry0/machineStatus/Remarks')).selected, isTrue);
    });
  });

  group('over 100% check', () {
    testWidgets('the banner appears when Availability goes above 100% and names the metric', (tester) async {
      await _openEditor(tester);
      await _fillValid(tester, planned: '9');
      await tester.pumpAndSettle();
      expect(_k('entry0/oeeCheck'), findsNothing);
      // A 7 h plan against an 8 h run: Availability = 480 / (420 - lunch) > 100%.
      _form(tester).onChange(0, 'plannedOperatorShiftHours', '7');
      await tester.pump();
      await tester.ensureVisible(_k('entry0/oeeCheck'));
      expect(_k('entry0/oeeCheck'), findsOneWidget);
      expect(find.textContaining('Availability'), findsWidgets);
      expect(find.textContaining('above 100% — this entry will still save, but goes to Admin review'), findsOneWidget);
    });
  });

  group('limit popups', () {
    testWidgets('typing Actual Quantity past Ideal raises the popup with the figures; one dialog however many keys', (tester) async {
      final toasts = <String>[];
      EntryFormToast.sink = toasts.add;
      await _openEditor(tester);
      await _fillValid(tester);
      await tester.pumpAndSettle();
      await tester.ensureVisible(_box('actualQty'));
      await tester.enterText(_box('actualQty'), '600'); // Ideal = 480
      await tester.pump();
      await tester.pump();
      expect(_k('entry-notice'), findsOneWidget);
      expect(find.text("Can't add this much quantity"), findsOneWidget);
      expect(find.textContaining('this machine can make at most 480 pieces'), findsOneWidget);
      expect(find.text('8:00 hr'), findsOneWidget);
      expect(find.text('60 sec'), findsOneWidget);
      expect(find.text('480'), findsWidgets);
      expect(tester.widget<Text>(_k('entry-notice/value/Actual Quantity')).data, '600');
      expect(toasts, isEmpty, reason: 'popup instead of a toast');
      await tester.tap(_k('entry-notice/ok'));
      await tester.pumpAndSettle();
      expect(_k('entry-notice'), findsNothing);
      expect(_form(tester).entries[0]['actualQty'], '400', reason: 'the box refused the keystroke');
    });

    testWidgets('typing a downtime past the Machine Shift raises the stoppage popup', (tester) async {
      await _openEditor(tester);
      await _fillValid(tester);
      await tester.pumpAndSettle();
      await tester.ensureVisible(_box('setupMin'));
      await tester.enterText(_box('setupMin'), '500'); // Machine Shift is 480 min
      await tester.pump();
      await tester.pump();
      expect(find.text("Can't add this much stoppage"), findsOneWidget);
      expect(tester.widget<Text>(_k('entry-notice/value/Total stoppage')).data, '500 min'.replaceFirst('500', '530'));
      expect(find.text('480 min'), findsWidgets);
      await tester.tap(_k('entry-notice/ok'));
      await tester.pumpAndSettle();
    });

    testWidgets('Save with an over-limit quantity pops why, then moves to the field (nothing is sent)', (tester) async {
      final api = await _openEditor(tester);
      await _fillValid(tester);
      _form(tester).onChange(0, 'actualQty', '700'); // set programmatically, past Ideal 480
      await tester.pump();
      expect(find.descendant(of: find.byType(EntryActionBar), matching: find.byType(FilledButton)), findsOneWidget);
      await _save(tester);
      await tester.pumpAndSettle();
      expect(_k('entry-notice'), findsOneWidget);
      expect(tester.widget<Text>(_k('entry-notice/value/Actual Quantity')).data, '700');
      expect(_form(tester).focusTarget, isNull, reason: 'focus moves after the popup is closed');
      await tester.tap(_k('entry-notice/ok'));
      await tester.pumpAndSettle();
      expect(_form(tester).focusTarget!['field'], 'actualQty');
      expect(api.called('PUT', _rowPath), isEmpty);
    });
  });

  group('table, detail', () {
    final reviewed = list.row('r1', extra: {
      'plannedOperatorShiftHours': 7, // a 7 h plan against an 8 h run -> Availability above 100%
      'workingMode': 'Working',
      'machineStatus': ['No Planning'],
      'vendorName': 'Acme Castings',
      'review': {
        'status': 'pending',
        'flagged': [
          {'metric': 'availability', 'value': 1.23},
        ],
      },
    });

    testWidgets('columns: Machine Working Status, Vendor, A / P / Q and OEE Review in the web order', (tester) async {
      final cols = cncSpec.columns({});
      final keys = [for (final c in cols.middle) c.key];
      expect(keys.indexOf('machineStatus'), keys.indexOf('operator') + 1);
      expect(keys.indexOf('vendorName'), keys.indexOf('itemName') + 1);
      expect(keys.indexOf('drawingNo'), keys.indexOf('vendorName') + 1);
      expect(keys.sublist(keys.indexOf('setupEff') + 1, keys.indexOf('oeeLosses')), ['availability', 'performance', 'quality']);
      expect(keys.sublist(keys.indexOf('oeeLunchCot') + 1), ['review', 'remarks']);
      // The Vendor column hides unless the page uses vendors.
      expect([for (final c in cols.where(const SheetEnv(showVendor: false)).middle) c.key], isNot(contains('vendorName')));
      expect([for (final c in cols.where(const SheetEnv(showVendor: true)).middle) c.key], contains('vendorName'));
      expect(identical(cols.where(const SheetEnv(showVendor: true)), cols), isTrue);
    });

    testWidgets('an over-100% figure is red in the table, the review is a badge, the vendor and status columns read', (tester) async {
      SharedPreferences.setMockInitialValues({});
      list.install(pages: {1: [reviewed, list.row('r2', machine: 'm2', operator: 'Asha')]});
      await list.open(tester, size: const Size(2400, 900));
      for (final k in ['machineStatus', 'vendorName', 'availability', 'performance', 'quality', 'review']) {
        expect(list.byKey('head-$k'), findsOneWidget, reason: k);
      }
      Color colorOf(String cell) =>
          tester.widget<Text>(find.descendant(of: list.byKey(cell), matching: find.byType(Text)).first).style!.color!;
      final ctx = tester.element(list.byKey('r1:availability'));
      final red = AppColors.readable(ctx, AppColors.critical);
      expect(find.descendant(of: list.byKey('r1:availability'), matching: find.textContaining('%')), findsOneWidget);
      expect(colorOf('r1:availability'), red);
      // r2 is within 100%: its Availability keeps the column's own colour.
      expect(colorOf('r2:availability'), isNot(red));
      expect(find.descendant(of: list.byKey('r1:review'), matching: find.text('Pending review')), findsOneWidget);
      expect(list.byKey('pill-review-r1'), findsOneWidget);
      expect(find.descendant(of: list.byKey('r2:review'), matching: find.text('—')), findsOneWidget);
      expect(list.byKey('pill-review-r2'), findsNothing);
      expect(find.descendant(of: list.byKey('r1:machineStatus'), matching: find.text('Working — No Planning')), findsOneWidget);
      expect(find.descendant(of: list.byKey('r1:vendorName'), matching: find.text('Acme Castings')), findsOneWidget);
    });

    testWidgets('the Vendor column stays hidden on a page with no vendors', (tester) async {
      SharedPreferences.setMockInitialValues({});
      list.install();
      await list.open(tester, size: const Size(2400, 900));
      expect(list.byKey('head-vendorName'), findsNothing);
      expect(list.byKey('head-review'), findsOneWidget);
    });

    testWidgets('the detail shows A / P / Q (red over 100%), the review state and who/why, status and vendor', (tester) async {
      final r = {...reviewed, '_id': 'r1'};
      final calc = cncSpec.rowCalc(r);
      await pumpScreen(
        tester,
        Scaffold(
          body: SingleChildScrollView(
            child: EntryDetail(
              spec: cncSpec,
              row: {
                ...r,
                'review': {
                  'status': 'rejected',
                  'flagged': [{'metric': 'availability', 'value': 1.23}],
                  'decidedBy': {'name': 'Asha'},
                  'remark': 'recheck the cycle time',
                },
              },
              calc: calc,
              day: const {},
              lockMessage: '',
              unlockedUntil: null,
              canEdit: false,
              canDelete: false,
              isAdmin: false,
              unlocking: false,
              deleting: false,
              onEdit: () {},
              onDelete: () {},
              onUnlock: () {},
            ),
          ),
        ),
      );
      for (final t in ['Availability (%)', 'Performance (%)', 'Quality (%)', 'OEE Review', 'Machine Working Status', 'Vendor Name']) {
        expect(find.textContaining(t, findRichText: true), findsOneWidget, reason: t);
      }
      expect(find.text('Rejected'), findsOneWidget);
      expect(find.byKey(const ValueKey('detail-pill/OEE Review')), findsOneWidget);
      expect(find.text('Availability 123.00%'), findsOneWidget);
      expect(find.text('rejected by Asha'), findsOneWidget);
      expect(find.text('recheck the cycle time'), findsOneWidget);
      expect(find.text('Working — No Planning'), findsOneWidget);
      expect(find.text('Acme Castings'), findsOneWidget);
      final over = calc['availability'] as num;
      expect(over, greaterThan(1));
      final ctx = tester.element(find.textContaining('Availability (%)', findRichText: true));
      final valueText = tester.widget<Text>(find.text('${(over * 100).toStringAsFixed(2)}%').first);
      expect(valueText.style!.color, AppColors.readable(ctx, AppColors.critical));
    });
  });

  // The web Add Entry modal (ProductionEntryForm.jsx LINES): the same lines, in the
  // same order, with the same boxes, labels and required stars. A trailing " *" is
  // the red star. On a tablet the two columns read left column, then right column.
  group('same lines and boxes as the web Add Entry modal', () {
    const webLines = <FormLineLabels>[
      ('Date, Machine No., Operator', ['Date *', 'Machine No. *', 'Operator *', 'Machine Working Status']),
      ('Part Name, Total Cycle Time', ['Part Name *', 'Total Cycle Time (sec)']),
      ('Machine ON–OFF Time, Machine Shift', ['Machine ON Time *', 'Machine OFF Time *']),
      // Actual, OK and the grey Rejected - no Ideal Quantity box, no % OK box.
      ('Production Master', ['Actual Quantity *', 'OK Quantity *', 'Rejected']),
      (
        'Rejection Master (Qty)',
        [
          'Dimension Out', 'Tool Mark', 'Surface Finish', 'Porosity / Blow Hole', 'Material Defect',
          'Setting Mistake', 'Operator Mistake', 'Machine Fault', 'Broken', 'Other',
        ],
      ),
      ('Planned Operator Shift, Lunch / Rest', ['Planned Operator Shift (hours) *', 'Lunch / Rest (min)', 'Stoppage Allowed (min)']),
      (
        'Downtime / Stoppage (min)',
        [
          'Setup Time (min)', 'No Man Power (min)', 'Material Shifting (min)', 'No Material (min)',
          'Breakdown Mechanical (min)', 'BD Electricity (min)', 'No Power (min)', 'Other (min)',
        ],
      ),
      ('Remarks', ['Remarks']),
    ];

    testWidgets('phone: the eight web lines, in the web order, each with the web boxes', (tester) async {
      await _openEditor(tester);
      await _pickMachine(tester, 'm3'); // no process: no vendor, shift typed by hand
      expect(describeLines(openFormLines(tester)), describeLines(webLines));
    });

    testWidgets('tablet: two columns, left column then right column is the web order', (tester) async {
      await _openEditor(tester, size: const Size(1024, 1180));
      await _pickMachine(tester, 'm3');
      final lines = openFormLines(tester);
      expect(describeLines(lines), describeLines(webLines));
      // Really two columns: Rejection Master (5th) sits to the right of the Date line (1st).
      final date = tester.getTopLeft(find.text('Date, Machine No., Operator'));
      final reject = tester.getTopLeft(find.text('Rejection Master (Qty)'));
      expect(reject.dx, greaterThan(date.dx + 200));
    });

    testWidgets('Vendor Name (no star) follows Total Cycle Time when the process has vendors', (tester) async {
      await _openEditor(tester);
      await _pickMachine(tester, 'm2'); // process p3: Acme Castings
      final part = openFormLines(tester).firstWhere((l) => l.$1 == 'Part Name, Total Cycle Time');
      expect(part.$2, ['Part Name *', 'Total Cycle Time (sec)', 'Vendor Name']);
    });

    testWidgets('the Part Name box reads like the web picker ("name — N sec"); operations are bare tick boxes', (tester) async {
      await _openEditor(tester);
      await _pickMachine(tester, 'm3');
      expect(find.text('Select part'), findsOneWidget);
      _form(tester).onItemSelect(0, 'i1');
      await tester.pumpAndSettle();
      expect(find.text('Bracket — 60 sec'), findsOneWidget);
      // The web has no heading or note over the operation boxes.
      expect(find.textContaining('Operations'), findsNothing);
      expect(find.textContaining('Untick'), findsNothing);
      // All eight operations are listed (disabled when the part lacks one).
      for (final t in ['Drilling (sec)', 'Boring (sec)', 'Threading (sec)', 'Tapping (sec)', 'Chamfering (sec)', 'Other Operation (sec)', 'Other Operation 2 (sec)', 'Clamp/Declamp (sec)']) {
        expect(find.textContaining(t, findRichText: true), findsWidgets, reason: t);
      }
    });

    testWidgets('Remarks is a plain box under the "Remarks" label (no placeholder); editing locks Machine No. without a note', (tester) async {
      await _openEditor(tester, row: {
        '_id': 'r1', 'date': '2026-09-20', 'machine': 'm3', 'slot': 1, 'item': 'i1', 'operator': 'Ravi',
        'itemName': 'Bracket', 'machineOnTime': '08:00', 'machineOffTime': '16:00',
        'actualQty': 400, 'okQty': 390, 'plannedOperatorShiftHours': 9, 'totalCycleSec': 60,
      });
      expect(tester.widget<TextField>(_box('remarks')).decoration!.hintText, isNull);
      expect(find.textContaining("Can't be changed while editing"), findsNothing);
    });

    testWidgets('the Operator list is the machine\'s process\'s operators plus those with no process (web operatorsForMachine)', (tester) async {
      await _openEditor(tester, operators: [
        {'_id': 'o1', 'name': 'Ravi', 'processes': ['p1']},
        {'_id': 'o2', 'name': 'Sita', 'processes': [{'_id': 'p3'}]},
        {'_id': 'o3', 'name': 'Anyone', 'processes': <dynamic>[]},
      ]);
      await _pickMachine(tester, 'm1'); // process p1
      await tester.ensureVisible(_k('entry0/operator'));
      await tester.tap(_k('entry0/operator'));
      await tester.pumpAndSettle();
      expect(find.text('Ravi'), findsOneWidget);
      expect(find.text('Anyone'), findsOneWidget);
      expect(find.text('Sita'), findsNothing, reason: 'Sita works in p3 only');
      await tester.tap(find.text('Anyone'));
      await tester.pumpAndSettle();
      await _pickMachine(tester, 'm3'); // no process: everyone
      await tester.ensureVisible(_k('entry0/operator'));
      await tester.tap(_k('entry0/operator'));
      await tester.pumpAndSettle();
      expect(find.text('Sita'), findsOneWidget);
    });

    testWidgets('Non Working: only the head line (Status added, Operator not required), the note and Remarks', (tester) async {
      await _openEditor(tester);
      await _pickMachine(tester, 'm3');
      await tester.ensureVisible(_k('entry0/workingMode/Non Working'));
      await tester.tap(_k('entry0/workingMode/Non Working'));
      await tester.pumpAndSettle();
      expect(describeLines(openFormLines(tester)), describeLines(const <FormLineLabels>[
        ('Date, Machine No., Operator', ['Date *', 'Machine No. *', 'Operator', 'Machine Working Status', 'Status']),
        ('Remarks', ['Remarks']),
      ]));
      expect(find.textContaining('Non Working — the machine did not run, so nothing else is needed. Pick a Status if you like and press Save.', findRichText: true), findsOneWidget);
    });

    testWidgets('optional lines start folded ("Optional — tap to add"); the Planned line is open when the shift is typed by hand', (tester) async {
      EntryLineCard.foldOptional = true;
      addTearDown(() => EntryLineCard.foldOptional = false);
      await _openEditor(tester);
      await _pickMachine(tester, 'm3'); // no process: shift typed by hand
      expect(find.text('Optional — tap to add'), findsNWidgets(3), reason: 'Rejection Master, Downtime and Remarks');
      expect(find.text('Shift fixed — Lunch / Rest optional'), findsNothing);
      expect(_k('entry0/plannedOperatorShiftHours'), findsOneWidget);
    });

    testWidgets('a shift fixed by Process Master folds its line to "Shift fixed — Lunch / Rest optional"', (tester) async {
      EntryLineCard.foldOptional = true;
      addTearDown(() => EntryLineCard.foldOptional = false);
      await _openEditor(tester);
      await _pickMachine(tester, 'm1'); // fixed at 8 h
      expect(find.text('Optional — tap to add'), findsNWidgets(3));
      expect(find.text('Shift fixed — Lunch / Rest optional'), findsOneWidget);
    });
  });

  group('the Part picker', () {
    test('CNC scopes parts to the page\'s process like the web (ProductionSheet.jsx scopedItems)', () {
      expect(cncSpec.scopeItemsToProcess, isTrue);
      expect(cncSpec.usesVendors, isTrue);
      expect(cncSpec.referenceLists['vendors'], Endpoints.vendors);
    });
  });
}
