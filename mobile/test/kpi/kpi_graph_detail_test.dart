// A small KPI graph opens large on a tap (client KpiGraphDetail.jsx): its
// Target / Baseline / Year / Achievement tiles, a Graph | Cards switch (one
// card per month), Previous / Next, and it closes with Close, the footer Close
// or Esc. Full screen on a phone, a dialog on a tablet, light and dark. And a
// long legend under the big chart folds to six with "+N more".
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/kpi/kpi_graph.dart';
import 'package:indo/features/kpi/kpi_graph_detail.dart';
import 'package:indo/features/kpi/kpi_models.dart';

KpiObjective _obj(String id, String name, List<num?> values, {String unit = 'Nos.', num? target, num? baseline, List<double?>? pcts, List<String?>? statuses}) => KpiObjective.from({
      '_id': id,
      'kpi': name,
      'objective': 'To improve $name',
      'department': {'_id': 'd1', 'departmentName': 'Store'},
      'year': 2026,
      'source': 'manual',
      'unit': unit,
      'direction': 'up',
      'rollup': 'sum',
      if (target != null) 'target': {'value': target, 'uom': unit},
      if (baseline != null) 'baseline': {'value': baseline, 'uom': unit},
      'months': [
        for (var i = 0; i < 12; i++)
          {
            'month': i + 1,
            'value': i < values.length ? values[i] : null,
            'okQty': i < values.length ? (values[i] ?? 0) : 0,
            'cumulative': 0,
            'source': i < values.length && values[i] != null ? 'manual' : null,
            'pctOfTarget': pcts != null && i < pcts.length ? pcts[i] : null,
            'status': statuses != null && i < statuses.length ? statuses[i] : null,
          },
      ],
    });

final _erp = _obj('erp', 'ERP Compliance', [null, null, null, 60, 70, 80], unit: '%', target: 80, baseline: 50, pcts: [null, null, null, 75, 87.5, 100], statuses: [null, null, null, 'Behind', 'Near', 'On track']);
final _fifo = _obj('fifo', 'FIFO Compliance', [12, 9]);

Future<void> _pump(WidgetTester tester, Size size, {Brightness brightness = Brightness.light, List<KpiObjective>? objectives}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MaterialApp(
    theme: ThemeData(brightness: brightness),
    home: Scaffold(body: SingleChildScrollView(child: KpiGraphCard(year: 2026, month: 6, objectives: objectives ?? [_erp, _fifo]))),
  ));
  await tester.pumpAndSettle();
}

Future<void> _openErp(WidgetTester tester) async {
  final mini = find.byKey(const ValueKey('kpi/graph/mini/erp'));
  await tester.ensureVisible(mini);
  await tester.pumpAndSettle();
  await tester.tap(mini);
  await tester.pumpAndSettle();
}

void main() {
  // The test font draws every letter as a wide square: 480 is a phone, 1000 a tablet.
  for (final c in [(const Size(480, 2400), Brightness.light), (const Size(1000, 2400), Brightness.light), (const Size(480, 2400), Brightness.dark)]) {
    final label = '${c.$1.width.toInt()} wide, ${c.$2.name}';

    testWidgets('a tap on a small graph opens it large; Graph | Cards; Previous / Next · $label', (tester) async {
      await _pump(tester, c.$1, brightness: c.$2);
      expect(find.text('Open'), findsNWidgets(2)); // every small graph says it opens
      await _openErp(tester);
      expect(tester.takeException(), isNull); // no overflow
      expect(find.byType(Dialog), findsOneWidget);
      final title = find.byKey(const ValueKey('kpi/detail/title'));
      expect(tester.widget<Text>(title).data, 'ERP Compliance');
      expect(find.text('To improve ERP Compliance'), findsOneWidget);
      // the headline tiles
      final stats = find.byKey(const ValueKey('kpi/detail/stats'));
      for (final t in ['TARGET', 'BASELINE', 'YEAR TOTAL', 'ACHIEVEMENT', 'LATEST MONTH', 'BEST MONTH']) {
        expect(find.descendant(of: stats, matching: find.text(t)), findsOneWidget, reason: t);
      }
      expect(find.descendant(of: stats, matching: find.text('≥ 80.0%')), findsOneWidget);
      expect(find.descendant(of: stats, matching: find.text('50.0%')), findsOneWidget);
      expect(find.descendant(of: stats, matching: find.text('Total of 3 filled months')), findsOneWidget);
      expect(find.descendant(of: stats, matching: find.text('June 2026')), findsNWidgets(2)); // latest and best
      expect(find.byKey(const ValueKey('kpi/detail/chart')), findsOneWidget);

      // Cards: one per month, the figure, its % of target and status
      await tester.tap(find.descendant(of: find.byKey(const ValueKey('kpi/detail/view')), matching: find.text('Cards')));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      for (var m = 1; m <= 12; m++) {
        expect(find.byKey(ValueKey('kpi/detail/month/$m')), findsOneWidget);
      }
      final april = find.byKey(const ValueKey('kpi/detail/month/4'));
      await tester.ensureVisible(april);
      expect(find.descendant(of: april, matching: find.text('April')), findsOneWidget);
      expect(find.descendant(of: april, matching: find.text('60.0%')), findsOneWidget);
      expect(find.descendant(of: april, matching: find.text('75.0% of target')), findsOneWidget);
      expect(find.descendant(of: april, matching: find.text('Behind')), findsOneWidget);
      expect(find.descendant(of: april, matching: find.text('Typed on the sheet')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('kpi/detail/month/1')), matching: find.text('No figure')), findsOneWidget);

      // Next / Previous step through the objectives on the graph
      expect(find.text('1 of 2'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('kpi/detail/next')));
      await tester.pumpAndSettle();
      expect(tester.widget<Text>(title).data, 'FIFO Compliance');
      expect(find.text('2 of 2'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('kpi/detail/prev')));
      await tester.pumpAndSettle();
      expect(tester.widget<Text>(title).data, 'ERP Compliance');

      // the header Close button closes it
      await tester.tap(find.byKey(const ValueKey('kpi/detail/close')));
      await tester.pumpAndSettle();
      expect(find.byType(Dialog), findsNothing);
      expect(tester.takeException(), isNull);
    });

    testWidgets('Esc and the footer Close button close it · $label', (tester) async {
      await _pump(tester, c.$1, brightness: c.$2);
      await _openErp(tester);
      expect(find.byType(Dialog), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();
      expect(find.byType(Dialog), findsNothing);

      await _openErp(tester);
      await tester.tap(find.byKey(const ValueKey('kpi/detail/closeFoot')));
      await tester.pumpAndSettle();
      expect(find.byType(Dialog), findsNothing);
    });
  }

  testWidgets('on a phone it fills the screen; on a tablet it is a dialog', (tester) async {
    await _pump(tester, const Size(480, 2400));
    await _openErp(tester);
    expect(tester.widget<Dialog>(find.byType(Dialog)).insetPadding, EdgeInsets.zero); // Dialog.fullscreen
    await tester.tap(find.byKey(const ValueKey('kpi/detail/close')));
    await tester.pumpAndSettle();

    await _pump(tester, const Size(1000, 2400));
    await _openErp(tester);
    expect(tester.widget<Dialog>(find.byType(Dialog)).insetPadding, const EdgeInsets.all(24));
  });

  testWidgets('a Yes/No objective opens as twelve big month tiles', (tester) async {
    final yn = _obj('yn', 'Audit Done', [1, 0, 1], unit: 'Yes/No');
    await _pump(tester, const Size(1000, 2400), objectives: [yn]);
    final mini = find.byKey(const ValueKey('kpi/graph/mini/yn'));
    await tester.ensureVisible(mini);
    await tester.pumpAndSettle();
    await tester.tap(mini);
    await tester.pumpAndSettle();
    final chart = find.byKey(const ValueKey('kpi/detail/chart'));
    expect(find.descendant(of: chart, matching: find.text('Yes')), findsNWidgets(2));
    expect(find.descendant(of: chart, matching: find.text('No')), findsOneWidget);
    expect(find.descendant(of: chart, matching: find.text('—')), findsNWidgets(9));
    expect(find.descendant(of: find.byKey(const ValueKey('kpi/detail/stats')), matching: find.text('BEST MONTH')), findsNothing);
  });

  testWidgets('a long legend folds to six lines and "+N more"; Show less folds it again', (tester) async {
    final many = [for (var i = 0; i < 25; i++) _obj('o$i', 'Objective $i', [i, null, i * 2])];
    await _pump(tester, const Size(600, 4000), objectives: many);
    final legend = find.byKey(const ValueKey('kpi/graph/legend'));
    expect(find.descendant(of: legend, matching: find.byType(Row)), findsNWidgets(6));
    expect(find.text('+19 more'), findsOneWidget);
    await tester.ensureVisible(find.byKey(const ValueKey('kpi/graph/legendMore')));
    await tester.tap(find.byKey(const ValueKey('kpi/graph/legendMore')));
    await tester.pumpAndSettle();
    expect(find.descendant(of: legend, matching: find.byType(Row)), findsNWidgets(25));
    expect(find.text('Show less'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('kpi/graph/legendMore')));
    await tester.pumpAndSettle();
    expect(find.descendant(of: legend, matching: find.byType(Row)), findsNWidgets(6));
    expect(tester.takeException(), isNull);
  });

  test('the big graph\'s y-axis steps are round numbers', () {
    expect(niceStep(100), 20);
    expect(niceStep(112), 25);
    expect(niceStep(810000), 200000);
    expect(niceStep(9), 2);
    expect(niceStep(0), 20);
  });

  testWidgets('a short legend shows every line with no "+N more"', (tester) async {
    await _pump(tester, const Size(1000, 2400));
    expect(find.byKey(const ValueKey('kpi/graph/legendMore')), findsNothing);
    expect(find.descendant(of: find.byKey(const ValueKey('kpi/graph/legend')), matching: find.byType(Row)), findsNWidgets(2));
  });
}