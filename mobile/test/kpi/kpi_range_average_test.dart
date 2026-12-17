// The Date filter's Range: a From card and a To card (side by side on a
// tablet, stacked on a phone), picked in either order, then "Show …". And the
// sheet: a row per objective (its KPI on the left), a column per month, and
// one Average column — the filled months' average, only the picked range's
// (client kpiBits.jsx DatePicker / KpiSheet.jsx).
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/kpi/kpi_logic.dart';
import 'package:indo/features/kpi/kpi_models.dart';
import 'package:indo/features/kpi/kpi_sheet.dart';
import 'package:indo/features/kpi/kpi_widgets.dart';

KpiObjective _obj(String id, String kpi, String objective) => KpiObjective.from({
      '_id': id,
      'kpi': kpi,
      'objective': objective,
      'department': {'_id': 'd1', 'departmentName': 'Accounts'},
      'year': 2026,
      'source': 'manual',
      'unit': '%',
      'rollup': 'avg',
      'months': [
        for (var m = 1; m <= 12; m++) {'month': m, 'value': m == 2 ? 50 : null, 'okQty': 0, 'cumulative': 0},
      ],
    });

Future<void> _sheet(WidgetTester tester, Size size, {int month = 12, int toMonth = 0, List<KpiObjective>? objectives}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MaterialApp(
    home: Scaffold(
      body: SingleChildScrollView(
        child: KpiSheetCard(
          year: 2026,
          month: month,
          toMonth: toMonth,
          department: const KpiDepartment('d1', 'Accounts'),
          objectives: objectives ?? [_obj('a1', 'Accounts Payable', 'Total Payables Amount'), _obj('a2', 'Accounts Payable', 'Payment Effectiveness Index'), _obj('r1', 'Accounts Receivables', 'Total Receivable Amount')],
          edits: const {},
          onCell: (_, _, _) {},
          canEdit: true,
          onEdit: (_) {},
        ),
      ),
    ),
  ));
  await tester.pumpAndSettle();
}

KpiObjective _pay() => KpiObjective.from({
      '_id': 'o1',
      'kpi': 'Accounts Payable',
      'objective': 'Total Payables Amount',
      'department': {'_id': 'd1', 'departmentName': 'Accounts'},
      'year': 2026,
      'source': 'manual',
      'unit': 'Rs',
      'rollup': 'sum',
      'target': {'value': 500, 'uom': 'Rs'},
      'remarks': 'Formula = payables / purchase',
      'months': [
        {'month': 1, 'value': 100, 'okQty': 100, 'cumulative': 100},
        {'month': 4, 'value': 40, 'okQty': 40, 'cumulative': 140},
        {'month': 5, 'value': null, 'okQty': 0, 'cumulative': 140},
        {'month': 6, 'value': 80, 'okQty': 80, 'cumulative': 220},
        {'month': 9, 'value': 300, 'okQty': 300, 'cumulative': 520},
      ],
    });

Future<(int, int, int)?> _openCalendar(WidgetTester tester, Size size, {int month = 12, int to = 0}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  (int, int, int)? popped;
  await tester.pumpWidget(MaterialApp(
    home: Scaffold(
      body: Builder(
        builder: (context) => Center(
          child: TextButton(
            onPressed: () async => popped = await showDialog<(int, int, int)>(context: context, builder: (_) => MonthCalendarDialog(year: 2026, month: month, to: to, years: const [2026])),
            child: const Text('open'),
          ),
        ),
      ),
    ),
  ));
  await tester.tap(find.text('open'));
  await tester.pumpAndSettle();
  return popped;
}

Text _text(WidgetTester tester, String key) => tester.widget<Text>(find.byKey(ValueKey(key)));

void main() {
  test('the Average: the filled months only, and only the picked range', () {
    final o = _pay();
    expect(yearBy(o, 'avg'), 130); // 100, 40, 80, 300
    expect(yearBy(o, 'avg', 4, 6), 60); // Apr – Jun: 40 and 80, the blank May left out
    expect(yearByText(o, 'avg', 4, 6), '₹ 60');
    expect(yearByText(o, 'avg', 10, 12), '—');
  });

  for (final (name, size, sideBySide) in [('phone', const Size(390, 844), false), ('tablet', const Size(1024, 768), true)]) {
    testWidgets('Range on a $name: From and To cards, To first then From, then Show', (tester) async {
      (int, int, int)? result;
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => Center(
              child: TextButton(
                onPressed: () async => result = await showDialog<(int, int, int)>(context: context, builder: (_) => const MonthCalendarDialog(year: 2026, month: 12, years: [2026])),
                child: const Text('open'),
              ),
            ),
          ),
        ),
      ));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Range'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      // Two cards; side by side on a tablet, stacked on a phone.
      final from = tester.getRect(find.byKey(const ValueKey('kpi/date/from/card')));
      final to = tester.getRect(find.byKey(const ValueKey('kpi/date/to/card')));
      expect((from.top - to.top).abs() < 1, sideBySide);
      expect(_text(tester, 'kpi/date/from').data, 'Pick a month');
      expect(_text(tester, 'kpi/date/to').data, 'Pick a month');
      expect(find.text('Pick From and To'), findsOneWidget);
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('kpi/date/apply'))).onPressed, isNull);

      // To first: From can't go after it.
      await tester.tap(find.byKey(const ValueKey('kpi/date/to/m6')));
      await tester.pumpAndSettle();
      expect(_text(tester, 'kpi/date/to').data, 'Jun 2026');
      expect(tester.widget<InkWell>(find.byKey(const ValueKey('kpi/date/from/m7'))).onTap, isNull);
      expect(find.text('Pick the From month'), findsOneWidget);

      await tester.ensureVisible(find.byKey(const ValueKey('kpi/date/from/m4')));
      await tester.tap(find.byKey(const ValueKey('kpi/date/from/m4')));
      await tester.pumpAndSettle();
      expect(_text(tester, 'kpi/date/from').data, 'Apr 2026');
      // To can't go before From.
      expect(tester.widget<InkWell>(find.byKey(const ValueKey('kpi/date/to/m3'))).onTap, isNull);
      expect(find.text('Show Apr – Jun 2026'), findsOneWidget);

      await tester.ensureVisible(find.byKey(const ValueKey('kpi/date/apply')));
      await tester.tap(find.byKey(const ValueKey('kpi/date/apply')));
      await tester.pumpAndSettle();
      expect(result, (2026, 4, 6));
    });
  }

  testWidgets('a range already on opens with its From and To; the same month twice is one month', (tester) async {
    await _openCalendar(tester, const Size(1024, 768), month: 4, to: 9);
    expect(_text(tester, 'kpi/date/from').data, 'Apr 2026');
    expect(_text(tester, 'kpi/date/to').data, 'Sep 2026');
    expect(find.text('Show Apr – Sep 2026'), findsOneWidget);
    // From after To is greyed until To moves.
    expect(tester.widget<InkWell>(find.byKey(const ValueKey('kpi/date/from/m10'))).onTap, isNull);
    await tester.tap(find.byKey(const ValueKey('kpi/date/to/m4')));
    await tester.pumpAndSettle();
    expect(find.text('Show Apr 2026'), findsOneWidget);
  });

  testWidgets('the sheet: a row per objective beside its KPI, a column per month, Average last', (tester) async {
    await _sheet(tester, const Size(1024, 900), month: 1, toMonth: 12);
    expect(tester.takeException(), isNull);
    expect(find.text('KPI'), findsOneWidget);
    expect(find.text('OBJECTIVE'), findsOneWidget);
    expect(find.text('Month'), findsNothing);
    // Objectives go down, in KPI order; the KPI is one merged box beside its objectives.
    final a1 = tester.getRect(find.byKey(const ValueKey('kpi/sheet/obj/a1')));
    final a2 = tester.getRect(find.byKey(const ValueKey('kpi/sheet/obj/a2')));
    final r1 = tester.getRect(find.byKey(const ValueKey('kpi/sheet/obj/r1')));
    expect(a2.top, greaterThan(a1.top));
    expect(r1.top, greaterThan(a2.top));
    expect(find.text('Accounts Payable'), findsOneWidget);
    final payable = tester.getRect(find.text('Accounts Payable'));
    expect(payable.right, lessThan(a1.left)); // the KPI sits left of its objectives
    expect(payable.center.dy, greaterThan(a1.bottom - 20)); // centred over its two rows
    // Months go across, then Average.
    final jan = tester.getRect(find.byKey(const ValueKey('kpi/sheet/m1')));
    final feb = tester.getRect(find.byKey(const ValueKey('kpi/sheet/m2')));
    expect(feb.top, jan.top);
    expect(feb.left, greaterThan(jan.left));
    expect(jan.left, greaterThan(a1.right - 10));
    expect(find.text('AVERAGE'), findsOneWidget);
    expect(tester.widget<Text>(find.byKey(const ValueKey('kpi/sheet/avg/a1'))).data, '50.0%');
    // The scrollbar shows over the table as well as under it.
    expect(tester.widget<Scrollbar>(find.byKey(const ValueKey('kpi/frozen/topbar'))).scrollbarOrientation, ScrollbarOrientation.top);
  });

  testWidgets('scrolling the months: on a tablet the KPI and Objective columns stay; on a phone only the Objective column stays', (tester) async {
    for (final (size, kpiStays) in [(const Size(1024, 900), true), (const Size(390, 844), false)]) {
      await _sheet(tester, size, month: 1, toMonth: 12);
      expect(tester.takeException(), isNull);
      final kpi = find.text('Accounts Payable');
      final obj = find.byKey(const ValueKey('kpi/sheet/obj/a1'));
      final kpiX = tester.getTopLeft(kpi).dx;
      final objX = tester.getTopLeft(obj).dx;
      final jan = tester.getTopLeft(find.byKey(const ValueKey('kpi/sheet/m1'))).dx;
      await tester.drag(find.byKey(const ValueKey('kpi/sheet/m3')), const Offset(-400, 0));
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(find.byKey(const ValueKey('kpi/sheet/m1'))).dx, lessThan(jan - 100), reason: 'the months moved');
      if (kpiStays) {
        expect(tester.getTopLeft(kpi).dx, closeTo(kpiX, 1), reason: '$size: KPI column stays');
        expect(tester.getTopLeft(obj).dx, closeTo(objX, 1), reason: '$size: Objective column stays');
      } else {
        expect(tester.getTopLeft(kpi).dx, lessThan(kpiX - 100), reason: '$size: the KPI column scrolls away');
        expect(tester.getTopLeft(obj).dx, closeTo(0, 14), reason: '$size: the Objective column stays at the left edge');
      }
      // The edit pencil on a frozen row still opens the objective.
      expect(find.descendant(of: obj, matching: find.byIcon(Icons.edit_outlined)).hitTestable(), findsOneWidget);
    }
  });

  testWidgets('the sheet has one Average column after the months — no Year / Counted as / Target / Achievement / Remarks', (tester) async {
    tester.view.physicalSize = const Size(1024, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    Future<void> sheet(int month, int toMonth) => tester.pumpWidget(MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: KpiSheetCard(
                year: 2026,
                month: month,
                toMonth: toMonth,
                department: const KpiDepartment('d1', 'Accounts'),
                objectives: [_pay()],
                edits: const {},
                onCell: (_, _, _) {},
                canEdit: false,
                onEdit: (_) {},
              ),
            ),
          ),
        ));
    await sheet(4, 6);
    await tester.pumpAndSettle();
    expect(find.text('AVERAGE'), findsOneWidget);
    expect(find.byKey(const ValueKey('kpi/sheet/avg')), findsOneWidget);
    expect(tester.widget<Text>(find.byKey(const ValueKey('kpi/sheet/avg/o1'))).data, '₹ 60');
    for (final gone in ['YEAR', 'APR – JUN', 'COUNTED AS', 'TARGET', 'ACHIEVEMENT', 'REMARKS', 'Formula = payables / purchase']) {
      expect(find.text(gone), findsNothing, reason: gone);
    }
    // The whole year: every filled month.
    await sheet(12, 0);
    await tester.pumpAndSettle();
    expect(tester.widget<Text>(find.byKey(const ValueKey('kpi/sheet/avg/o1'))).data, '₹ 130');
  });
}
