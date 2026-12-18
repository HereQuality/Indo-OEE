// Company Level Objective (2026-12-17): the page is the company's own sheet in
// the KPI sheet's layout — a row per figure, a column per month, the Year last;
// type in the boxes and Save (money in Lakhs). The objectives, the Monthly
// figures table and OK Qty by year are gone (the user asked to remove them,
// same as the website). Like the KPI sheet: the Date button in the sheet's
// header (one month, a range, All 12 months — no separate Year stepper) and a
// pencil on each figure for its MOU (the KPI sheet's list or a typed one).
import 'package:flutter/gestures.dart' show PointerDeviceKind;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/models/menu_models.dart';
import 'package:indo/features/kpi/company_objective_screen.dart';
import 'package:indo/features/kpi/kpi_models.dart' show kpiMonths;
import 'package:indo/features/kpi/kpi_sheet.dart' show KpiYesNoCell;
import 'package:indo/features/kpi/kpi_widgets.dart';

import '../support/fake_api.dart';

const _lakh = 100000;
// The screen opens on this year and this month.
final _y = DateTime.now().year;
final _thisMonth = DateTime.now().month;
// Apr-22 of the company's sheet as January, in rupees.
Map<String, dynamic> _summary(Map<String, String> units) => {
      'year': _y,
      'monthly': [
        {'month': 1, 'values': {'rmValue': 200 * _lakh, 'fgValue': 77 * _lakh, 'wipValue': 175 * _lakh, 'sales': 22193000, 'salary': 1875000, 'electricityBill': 147000, 'onTimeDelivery': 90, 'customerComplaints': 3}},
      ],
      'figureYears': [2022, _y],
      'figureUnits': {
        'rmValue': 'Rs. (Lakhs)', 'fgValue': 'Rs. (Lakhs)', 'wipValue': 'Rs. (Lakhs)', 'totalInventory': 'Rs. (Lakhs)', 'sales': 'Rs. (Lakhs)', 'inventoryTurnover': 'Ratio',
        'salary': 'Rs. (Lakhs)', 'labourProductivity': 'Ratio', 'electricityBill': 'Rs. (Lakhs)', 'electricityPerformance': 'Ratio', 'onTimeDelivery': '%', 'customerComplaints': 'Nos.',
        ...units,
      },
      // What the server still sends for the app before 1.0.13 — not shown any more.
      'objectives': [{'_id': 'o1', 'objective': 'Grow sales by 20%', 'year': _y}],
      'byYear': [{'year': _y, 'okQty': 145150}],
    };

const _labels = [
  'RM Rs. (Lakhs)', 'FG Rs. (Lakhs)', 'WIP (semi finished) Rs. (Lakhs)', 'Total Inventory Rs. (Lakhs)', 'Total Sales Rs. (Lakhs)', 'Inventory Turnover (Ratio)',
  'Total Salary Rs. (Lakhs)', 'Labour Productivity (Total Salary) Ratio', 'Electricity Bill Rs. (Lakhs)', 'Electricity Performance Ratio', 'On Time Delivery (%)', 'Customer Complaints (Nos.)',
];
const _gone = ['Objectives ·', 'Grow sales by 20%', 'Monthly figures ·', 'OK Qty by year', 'Add Objective', 'Monthly Figures'];

Finder _box(String key, int month) => find.descendant(of: find.byKey(ValueKey('co/cell/$key/$month')), matching: find.byType(TextField));
String _shown(WidgetTester tester, String key, int month) => tester.widget<Text>(find.descendant(of: find.byKey(ValueKey('co/cell/$key/$month')), matching: find.byType(Text)).first).data!;
String _text(WidgetTester tester, String key) => tester.widget<Text>(find.byKey(ValueKey(key))).data!;

/// The fake server: the summary (with the pencil's MOUs so far), Save, and the pencil.
FakeApi _api() {
  final api = FakeApi.install();
  final units = <String, String>{};
  api.on('GET', '/api/v1/kpi/company', (_) => {'isOk': true, 'data': _summary(units)});
  api.on('PUT', '/api/v1/kpi/company/monthly/bulk', (_) => {'isOk': true, 'message': '2 figures saved'});
  for (final key in ['sales', 'onTimeDelivery', 'customerComplaints']) {
    api.on('PUT', '/api/v1/kpi/company/figures/$key', (r) {
      units[key] = '${(r.body as Map)['unit']}';
      return {'isOk': true, 'message': 'MOU saved'};
    });
  }
  return api;
}

/// The Date: one month of this year, or Range › All 12 months.
Future<void> _date(WidgetTester tester, {int? month}) async {
  await tester.tap(find.byKey(const ValueKey('kpi/date')));
  await tester.pumpAndSettle();
  if (month == null) {
    await tester.tap(find.text('Range'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('kpi/date/all')));
  } else {
    await tester.tap(find.byKey(ValueKey('kpi/date/m$month')));
  }
  await tester.pumpAndSettle();
}

/// The pencil on a figure, then a MOU from the list (or Custom… and a typed one), then Update.
Future<void> _mou(WidgetTester tester, String key, String unit, {String? custom}) async {
  await tester.tap(find.byKey(ValueKey('co/edit/$key')));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(const ValueKey('co/mou')));
  await tester.pumpAndSettle();
  await tester.tap(find.text(unit).last);
  await tester.pumpAndSettle();
  if (custom != null) {
    await tester.enterText(find.byKey(const ValueKey('co/mou/custom')), custom);
    await tester.pump();
  }
  await tester.tap(find.byKey(const ValueKey('co/mou/save')));
  await tester.pumpAndSettle();
}

void main() {
  for (final (name, size, dark) in [('tablet', const Size(1024, 2600), false), ('phone, dark', const Size(390, 2600), true)]) {
    testWidgets('$name: the Date in the sheet (no Year stepper) — this month first, All 12 months with the Year; 12 figures with pencils; nothing else', (tester) async {
      _api();
      await pumpScreen(tester, const CompanyObjectiveScreen(), size: size, dark: dark);

      // Opens on this month: one column, no Year column; the Date says so.
      expect(find.byType(YearStepper), findsNothing);
      expect(find.text('${kpiMonths[_thisMonth - 1]} $_y'), findsOneWidget);
      expect(find.text('Company Level Objective · ${kpiMonths[_thisMonth - 1]} $_y'), findsOneWidget);
      expect(find.text('${kpiMonths[_thisMonth - 1]} - $_y'), findsOneWidget);
      expect(find.byKey(const ValueKey('co/sheet/year')), findsNothing);
      for (final l in _labels) {
        expect(find.text(l), findsOneWidget, reason: l);
      }
      for (final key in ['rmValue', 'totalInventory', 'onTimeDelivery', 'customerComplaints']) {
        expect(find.byKey(ValueKey('co/edit/$key')), findsOneWidget, reason: key);
      }
      for (final text in _gone) {
        expect(find.textContaining(text), findsNothing, reason: '"$text" should be gone');
      }

      // Range › All 12 months: every month and the Year.
      await _date(tester);
      expect(find.text('Company Level Objective · $_y'), findsOneWidget);
      expect(find.text('Jan - $_y'), findsOneWidget);
      expect(find.text('Dec - $_y'), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('co/sheet/year')), matching: find.text('YEAR')), findsOneWidget);
      expect(find.byKey(const ValueKey('kpi/date/clear')), findsOneWidget);
      // The Auto rows, worked out like the company sheet; the Year column.
      expect(_shown(tester, 'totalInventory', 1), '452');
      expect(_shown(tester, 'inventoryTurnover', 1), '5.9');
      expect(_shown(tester, 'labourProductivity', 1), '11.84');
      expect(_shown(tester, 'electricityPerformance', 1), '151.0');
      expect(_text(tester, 'co/year/sales'), '221.93');
      expect(_text(tester, 'co/year/onTimeDelivery'), '90.0%');
      // The typed boxes start with the saved figure in Lakhs.
      expect(tester.widget<TextField>(_box('sales', 1)).controller!.text, '221.93');
      expect(find.byKey(const ValueKey('co/savebar')), findsNothing);
      // No Yearly rows in this summary (a server before the Yearly): the card under the sheet says so.
      expect(find.byKey(const ValueKey('co/yearly/empty')), findsOneWidget);
      // The hand: a mouse drags the months sideways, like the website's sheet.
      expect(tester.widget<MouseRegion>(find.byKey(const ValueKey('kpi/frozen/grab'))).cursor, SystemMouseCursors.grab);
      expect(tester.takeException(), isNull);
    });
  }

  for (final (name, size, dark) in [('tablet', const Size(1024, 2600), false), ('phone, dark', const Size(390, 2600), true)]) {
    testWidgets("$name: Yearly under the sheet — the company sheet's Yearly tab, a row per April–March year, each figure its months' average", (tester) async {
      final api = FakeApi.install();
      api.on('GET', '/api/v1/kpi/company', (_) => {
            'isOk': true,
            'data': {
              ..._summary(const {'customerComplaints': 'Points'}),
              'yearly': [
                {'fy': 2022, 'label': 'Avg 22-23', 'months': 12, 'values': {'rmValue': 255.75 * _lakh, 'fgValue': 75.0833333 * _lakh, 'totalInventory': 556.75 * _lakh, 'sales': 279.0287 * _lakh, 'inventoryTurnover': 6.014, 'salary': 23.31 * _lakh, 'labourProductivity': 11.9712, 'onTimeDelivery': 93.3, 'customerComplaints': 4}},
                // A year with nothing saved yet still has its row — dashes, no "0 months".
                {'fy': 2023, 'label': 'Avg 23-24', 'months': 0, 'values': {'sales': null}},
                {'fy': 2026, 'label': 'Avg 26-27', 'months': 8, 'values': {'sales': 547.4871 * _lakh}},
              ],
            },
          });
      await pumpScreen(tester, const CompanyObjectiveScreen(), size: size, dark: dark);

      expect(find.byKey(const ValueKey('co/yearly/empty')), findsNothing);
      expect(find.byKey(const ValueKey('co/yearly/title')), findsOneWidget);
      // Oldest year first, labelled like the tab; a year not over yet says how many months it has.
      expect(_text(tester, 'co/yearly/label/2022'), 'Avg 22-23');
      expect(_text(tester, 'co/yearly/label/2026'), 'Avg 26-27');
      expect(tester.getTopLeft(find.byKey(const ValueKey('co/yearly/label/2022'))).dy, lessThan(tester.getTopLeft(find.byKey(const ValueKey('co/yearly/label/2026'))).dy));
      expect(find.descendant(of: find.byKey(const ValueKey('co/yearly/years')), matching: find.text('8 months')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('co/yearly/years')), matching: find.text('12 months')), findsNothing);
      // The figures across in the sheet's order, a heading following a changed MOU.
      expect(_text(tester, 'co/yearly/head/rmValue'), 'RM Rs. (Lakhs)');
      expect(_text(tester, 'co/yearly/head/labourProductivity'), 'Labour Productivity (Total Salary) Ratio');
      expect(_text(tester, 'co/yearly/head/customerComplaints'), 'Customer Complaints (Points)');
      expect(tester.getTopLeft(find.byKey(const ValueKey('co/yearly/col/rmValue'))).dx, lessThan(tester.getTopLeft(find.byKey(const ValueKey('co/yearly/col/fgValue'))).dx));
      // Shown like the tab: money in Lakhs to 2 decimals, the ratios and % the sheet's way.
      expect(_text(tester, 'co/yearly/rmValue/2022'), '255.75');
      expect(_text(tester, 'co/yearly/fgValue/2022'), '75.08');
      expect(_text(tester, 'co/yearly/totalInventory/2022'), '556.75');
      expect(_text(tester, 'co/yearly/sales/2022'), '279.03');
      expect(_text(tester, 'co/yearly/inventoryTurnover/2022'), '6.0');
      expect(_text(tester, 'co/yearly/salary/2022'), '23.31');
      expect(_text(tester, 'co/yearly/labourProductivity/2022'), '11.97');
      expect(_text(tester, 'co/yearly/onTimeDelivery/2022'), '93.3%');
      expect(_text(tester, 'co/yearly/sales/2026'), '547.49');
      expect(_text(tester, 'co/yearly/rmValue/2026'), '—');
      expect(_text(tester, 'co/yearly/label/2023'), 'Avg 23-24');
      expect(_text(tester, 'co/yearly/sales/2023'), '—');
      expect(_text(tester, 'co/yearly/onTimeDelivery/2023'), '—');
      expect(find.descendant(of: find.byKey(const ValueKey('co/yearly/years')), matching: find.text('0 months')), findsNothing);
      // The monthly sheet above is as it was — its rows still once each.
      expect(find.text('Total Sales Rs. (Lakhs)'), findsNWidgets(2));
      expect(find.byKey(const ValueKey('co/sheet')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('a range: its months and a last column with its figure; Clear goes back to one month', (tester) async {
    _api();
    await pumpScreen(tester, const CompanyObjectiveScreen(), size: const Size(1024, 2600));

    await tester.tap(find.byKey(const ValueKey('kpi/date')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Range'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('kpi/date/from/m1')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('kpi/date/to/m3')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('kpi/date/apply')));
    await tester.pumpAndSettle();

    expect(find.text('Jan – Mar $_y'), findsOneWidget);
    expect(find.text('Company Level Objective · Jan – Mar $_y'), findsOneWidget);
    expect(find.text('Mar - $_y'), findsOneWidget);
    expect(find.text('Apr - $_y'), findsNothing);
    expect(find.descendant(of: find.byKey(const ValueKey('co/sheet/year')), matching: find.text('JAN – MAR')), findsOneWidget);
    expect(_text(tester, 'co/year/sales'), '221.93');
    expect(_text(tester, 'co/year/customerComplaints'), '3');

    await tester.tap(find.byKey(const ValueKey('kpi/date/clear')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('co/sheet/year')), findsNothing);
    expect(find.byKey(const ValueKey('kpi/date/clear')), findsNothing);
  });

  testWidgets('a mouse drag on the sheet moves the months sideways', (tester) async {
    _api();
    await pumpScreen(tester, const CompanyObjectiveScreen(), size: const Size(1024, 2600));
    await _date(tester);

    final scroll = tester.widget<SingleChildScrollView>(find.byKey(const ValueKey('kpi/frozen/scroll'))).controller!;
    expect(scroll.offset, 0);
    final g = await tester.startGesture(tester.getCenter(find.byKey(const ValueKey('co/sheet/m3'))), kind: PointerDeviceKind.mouse);
    await g.moveBy(const Offset(-60, 0));
    await g.moveBy(const Offset(-240, 0));
    await g.up();
    await tester.pumpAndSettle();
    expect(scroll.offset, greaterThan(200));
  });

  testWidgets('typing boxes works the Auto rows out at once; Save sends the changed months in rupees', (tester) async {
    final api = _api();
    await pumpScreen(tester, const CompanyObjectiveScreen(), size: const Size(1024, 2600));
    await _date(tester);

    await tester.enterText(_box('rmValue', 2), '100');
    await tester.enterText(_box('sales', 2), '50');
    await tester.pump();
    expect(_shown(tester, 'totalInventory', 2), '100');
    expect(_shown(tester, 'inventoryTurnover', 2), '6.0');
    expect(_text(tester, 'co/year/sales'), '271.93');
    expect(find.textContaining('2 changes not saved yet', findRichText: true), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('co/save')));
    await tester.pumpAndSettle();
    final put = api.requests.where((r) => r.method == 'PUT').single;
    expect(put.path, '/api/v1/kpi/company/monthly/bulk');
    expect(put.body, {
      'year': _y,
      'months': [
        {'month': 2, 'values': {'rmValue': 10000000.0, 'sales': 5000000.0}},
      ],
    });
    expect(find.byKey(const ValueKey('co/savebar')), findsNothing);
  });

  testWidgets("a box takes what its MOU takes: no % over 100, no decimals in Nos.; Discard puts the saved figures back", (tester) async {
    final api = _api();
    await pumpScreen(tester, const CompanyObjectiveScreen(), size: const Size(1024, 2600));
    await _date(tester, month: 2);

    // The KPI sheet's typing rule: the keystroke that breaks it isn't taken.
    await tester.enterText(_box('onTimeDelivery', 2), '120');
    await tester.enterText(_box('customerComplaints', 2), '1.5');
    await tester.pump();
    expect(tester.widget<TextField>(_box('onTimeDelivery', 2)).controller!.text, isNot('120'));
    expect(tester.widget<TextField>(_box('customerComplaints', 2)).controller!.text, isNot('1.5'));
    expect(find.textContaining('not right', findRichText: true), findsNothing);

    await tester.enterText(_box('onTimeDelivery', 2), '95');
    await tester.pump();
    expect(find.textContaining('1 change not saved yet', findRichText: true), findsOneWidget);
    await tester.tap(find.text('Discard'));
    await tester.pump();
    expect(find.byKey(const ValueKey('co/savebar')), findsNothing);
    expect(api.requests.where((r) => r.method == 'PUT'), isEmpty);
  });

  testWidgets('a new year with boxes not saved asks first', (tester) async {
    _api();
    await pumpScreen(tester, const CompanyObjectiveScreen(), size: const Size(1024, 2600));
    await _date(tester, month: 3);

    await tester.enterText(_box('sales', 3), '10');
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('kpi/date')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('kpi/date/prev')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('kpi/date/m3')));
    await tester.pumpAndSettle();
    expect(find.textContaining('typed but not saved'), findsOneWidget);
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(find.text('Company Level Objective · Mar $_y'), findsOneWidget);
    expect(find.textContaining('1 change not saved yet', findRichText: true), findsOneWidget);
  });

  testWidgets("the pencil: the KPI sheet's MOU list; Yes/No turns the boxes into Yes / No and saves 1 / 0", (tester) async {
    final api = _api();
    await pumpScreen(tester, const CompanyObjectiveScreen(), size: const Size(1024, 2600));
    await _date(tester, month: 2);

    await tester.tap(find.byKey(const ValueKey('co/edit/customerComplaints')));
    await tester.pumpAndSettle();
    expect(find.text('Edit — Customer Complaints'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('co/mou')));
    await tester.pumpAndSettle();
    for (final u in ['%', 'Nos.', 'Ratio', 'Rs', 'Days', 'Yes/No', 'Custom…']) {
      expect(find.text(u), findsWidgets, reason: u);
    }
    await tester.tap(find.text('Yes/No').last);
    await tester.pumpAndSettle();
    expect(find.textContaining("The sheet's MOU is Nos."), findsOneWidget);
    expect(find.byKey(const ValueKey('co/mou/sheet')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('co/mou/save')));
    await tester.pumpAndSettle();

    final put = api.requests.where((r) => r.method == 'PUT').single;
    expect(put.path, '/api/v1/kpi/company/figures/customerComplaints');
    expect(put.body, {'unit': 'Yes/No'});
    expect(find.text('Customer Complaints (Yes/No)'), findsOneWidget);
    expect(find.text('Customer Complaints (Nos.)'), findsNothing);

    // The box is a Yes / No pick now.
    final yn = find.descendant(of: find.byKey(const ValueKey('co/cell/customerComplaints/2')), matching: find.byType(KpiYesNoCell));
    expect(yn, findsOneWidget);
    await tester.tap(yn);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Yes').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('co/save')));
    await tester.pumpAndSettle();
    expect(api.requests.where((r) => r.method == 'PUT').last.body, {
      'year': _y,
      'months': [
        {'month': 2, 'values': {'customerComplaints': 1.0}},
      ],
    });
  });

  testWidgets("the pencil's Custom…: a typed MOU heads the row and its boxes take any number; the sheet's MOU puts it back", (tester) async {
    final api = _api();
    await pumpScreen(tester, const CompanyObjectiveScreen(), size: const Size(1024, 2600));
    await _date(tester, month: 2);

    await _mou(tester, 'onTimeDelivery', 'Custom…', custom: 'Points');
    expect(api.requests.where((r) => r.method == 'PUT').last.body, {'unit': 'Points'});
    expect(find.text('On Time Delivery (Points)'), findsOneWidget);
    await tester.enterText(_box('onTimeDelivery', 2), '120');
    await tester.pump();
    expect(tester.widget<TextField>(_box('onTimeDelivery', 2)).controller!.text, '120');
    expect(find.textContaining('not right', findRichText: true), findsNothing);
    await tester.tap(find.text('Discard'));
    await tester.pump();

    // Back to the sheet's own MOU.
    await tester.tap(find.byKey(const ValueKey('co/edit/onTimeDelivery')));
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(find.byKey(const ValueKey('co/mou/custom'))).controller!.text, 'Points');
    await tester.tap(find.byKey(const ValueKey('co/mou/sheet')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('co/mou/custom')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('co/mou/save')));
    await tester.pumpAndSettle();
    expect(api.requests.where((r) => r.method == 'PUT').last.body, {'unit': '%'});
    expect(find.text('On Time Delivery (%)'), findsOneWidget);
  });

  testWidgets('a login that may only view sees the figures, no boxes and no pencils', (tester) async {
    _api();
    await pumpScreen(tester, const CompanyObjectiveScreen(), size: const Size(1024, 2600), perms: const PagePerms(view: true));
    await _date(tester, month: 1);

    expect(_box('sales', 1), findsNothing);
    expect(find.byKey(const ValueKey('co/edit/sales')), findsNothing);
    expect(_shown(tester, 'sales', 1), '221.93');
    expect(_shown(tester, 'onTimeDelivery', 1), '90.0%');
    expect(find.text('Money in Lakhs · the Auto rows are worked out'), findsOneWidget);
  });
}
