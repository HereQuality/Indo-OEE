// The "Figures by month" band on the KPI graph (client KpiGraphPanel.jsx
// .kpi-figs__header): a bold title, how many objectives are on the graph, and
// the Year figure switch (Total / Avg) that sets the Year column of the table.
// It fits a phone and a tablet, in light and dark.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/kpi/kpi_graph.dart';
import 'package:indo/features/kpi/kpi_models.dart';

KpiObjective _obj(String id, String name, List<num?> values) => KpiObjective.from({
      '_id': id,
      'kpi': name,
      'objective': name,
      'department': {'_id': 'd1', 'departmentName': 'Store'},
      'year': 2026,
      'source': 'manual',
      'unit': 'Nos.',
      'direction': 'up',
      'rollup': 'sum',
      'months': [
        for (var i = 0; i < values.length; i++) {'month': i + 1, 'value': values[i], 'okQty': values[i] ?? 0, 'cumulative': 0, 'source': values[i] == null ? null : 'manual'},
      ],
    });

Future<void> _pump(WidgetTester tester, {required Size size, required Brightness brightness}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MaterialApp(
    theme: ThemeData(brightness: brightness),
    home: Scaffold(
      body: SingleChildScrollView(
        child: KpiGraphCard(year: 2026, month: 3, objectives: [_obj('a', 'Stock Accuracy', [10, 20, null]), _obj('b', 'Issued on time', [4, null, 8])]),
      ),
    ),
  ));
  await tester.pumpAndSettle();
}

void main() {
  // The test font draws every letter as a wide square, so 480 here is a phone:
  // the switch drops under the title. 1000 is a tablet: both sit on one line.
  for (final c in [(const Size(480, 1600), Brightness.light), (const Size(1000, 1600), Brightness.light), (const Size(480, 1600), Brightness.dark)]) {
    testWidgets('the band reads clearly and the switch sets the Year row · ${c.$1.width.toInt()} wide, ${c.$2.name}', (tester) async {
      await _pump(tester, size: c.$1, brightness: c.$2);
      expect(tester.takeException(), isNull); // no overflow
      expect(find.text('Figures by month'), findsOneWidget);
      expect(find.text('2 objectives on the graph · 2026'), findsOneWidget);
      expect(find.text('YEAR FIGURE'), findsOneWidget);
      final toggle = find.byKey(const ValueKey('kpi/graph/yearBy'));
      expect(toggle, findsOneWidget);
      final title = tester.getTopLeft(find.text('Figures by month'));
      final sw = tester.getTopLeft(find.text('YEAR FIGURE'));
      expect(sw.dy > title.dy + 20, c.$1.width < 600, reason: 'on a phone the switch sits under the title; on a tablet beside it');

      await tester.ensureVisible(toggle);
      await tester.tap(find.descendant(of: toggle, matching: find.text('Total')));
      await tester.pumpAndSettle();
      expect(find.text('YEAR TOTAL'), findsOneWidget); // the table's last column
      expect(tester.widget<Text>(find.descendant(of: find.byKey(const ValueKey('kpi/figs/year/a')), matching: find.byType(Text))).data, '30');
      await tester.tap(find.descendant(of: toggle, matching: find.text('Avg')));
      await tester.pumpAndSettle();
      expect(find.text('YEAR AVERAGE'), findsOneWidget);
      expect(tester.widget<Text>(find.descendant(of: find.byKey(const ValueKey('kpi/figs/year/a')), matching: find.byType(Text))).data, '15');
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('Figures by month: a row per objective, the months across the top, the Year figure last', (tester) async {
    await _pump(tester, size: const Size(1000, 1600), brightness: Brightness.light);
    final rowA = find.byKey(const ValueKey('kpi/figs/row/a'));
    final rowB = find.byKey(const ValueKey('kpi/figs/row/b'));
    expect(rowA, findsOneWidget);
    expect(tester.getTopLeft(rowB).dy, greaterThan(tester.getTopLeft(rowA).dy)); // objectives go down
    final jan = tester.getTopLeft(find.text('Jan 2026'));
    final feb = tester.getTopLeft(find.text('Feb 2026'));
    expect(feb.dy, jan.dy); // months go across
    expect(feb.dx, greaterThan(jan.dx));
    expect(find.text('OBJECTIVE'), findsOneWidget);
    expect(find.text('Month'), findsNothing);
    // The scrollbar shows over the table too.
    expect(tester.widget<Scrollbar>(find.byKey(const ValueKey('kpi/frozen/topbar'))).scrollbarOrientation, ScrollbarOrientation.top);
  });

  testWidgets('every objective of the department is on the graph; many of them scroll the chart sideways', (tester) async {
    tester.view.physicalSize = const Size(600, 2400); // 25 objectives need ~1340 px of chart, so it still scrolls
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final many = [for (var i = 0; i < 25; i++) _obj('o$i', 'Objective $i', [i, null, i * 2])];
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: SingleChildScrollView(child: KpiGraphCard(year: 2026, month: 3, objectives: many)))));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('25 objectives on the graph · 2026'), findsOneWidget);
    expect(find.text('Lines on the graph · 25 of 25'), findsOneWidget);
    expect(find.byKey(const ValueKey('kpi/graph/scroll')), findsOneWidget);
    expect(find.text('Every objective of the department is on the graph — remove any here to compare fewer.'), findsOneWidget);
  });
}
