// KPI figures the software already has (server utils/kpiAuto.js): an untyped
// month filled from the Company Level Objective / the entries shows its figure
// marked "Auto"; a typed month keeps the typed one; custom MOUs stay as sent.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/kpi/kpi_logic.dart';
import 'package:indo/features/kpi/kpi_models.dart';
import 'package:indo/features/kpi/kpi_sheet.dart';

KpiObjective _sales() => KpiObjective.from({
      '_id': 'o1',
      'kpi': 'Sales Figure',
      'objective': 'Total Sales of the Last Month',
      'department': {'_id': 'd1', 'departmentName': 'Accounts'},
      'year': 2026,
      'source': 'manual',
      'unit': 'Rs',
      'direction': 'up',
      'rollup': 'sum',
      'auto': {'kind': 'clo', 'key': 'sales', 'label': 'Company Level Objective › Sales'},
      'months': [
        {'month': 1, 'value': 4500000.5, 'okQty': 4500000.5, 'cumulative': 4500000.5, 'source': 'auto'},
        {'month': 2, 'value': 777, 'okQty': 777, 'cumulative': 4500777.5, 'source': 'manual'},
        {'month': 3, 'value': null, 'okQty': 0, 'cumulative': 4500777.5, 'source': null},
      ],
    });

void main() {
  test('the objective reads where its figures come from; an auto month is not a typed one', () {
    final o = _sales();
    expect(o.autoLabel, 'Company Level Objective › Sales');
    expect(o.months.first.auto, isTrue);
    expect(o.months[1].auto, isFalse);
    expect(serverCellText(o, 1), ''); // nothing typed — the box stays free to type in
    expect(autoCellText(o, 1), '4500000.5');
    expect(serverCellText(o, 2), '777');
    expect(autoCellText(o, 2), '');
    expect(autoCellText(o, 3), '');
    expect(autoCellText(o, 13), '');
    // An objective with no software figure has no label.
    expect(KpiObjective.from({'_id': 'x', 'objective': 'Leadership score', 'source': 'manual', 'unit': 'Nos.'}).autoLabel, isNull);
  });

  test('a custom MOU stays as the server sent it (not turned into Qty)', () {
    final o = KpiObjective.from({'_id': 'k', 'objective': 'Scrap', 'source': 'manual', 'unit': 'Kg', 'target': {'value': 5, 'uom': 'Kg'}, 'baseline': {'value': 8, 'uom': 'Kg'}});
    expect(o.unit, 'Kg');
    expect(o.target.uom, 'Kg');
    expect(o.baseline.uom, 'Kg');
    expect(KpiObjective.from({'_id': 'q', 'objective': 'x', 'unit': ''}).unit, 'Qty');
  });

  testWidgets('the sheet marks the column and the auto month "Auto", shows its figure, and typing over it is a typed figure', (tester) async {
    final o = _sales();
    final typed = <String>[];
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: SingleChildScrollView(
          child: KpiSheetCard(
            year: 2026,
            month: 1,
            toMonth: 3,
            department: const KpiDepartment('d1', 'Accounts'),
            objectives: [o],
            edits: const {},
            onCell: (_, m, t) => typed.add('$m:$t'),
            canEdit: true,
            onEdit: (_) {},
          ),
        ),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('kpi/sheet/auto/o1')), findsOneWidget);
    expect(find.byType(KpiAutoChip), findsNWidgets(2)); // the column + January
    expect(find.text('4500000.5'), findsOneWidget); // January's figure, in its box
    final jan = find.byWidgetPredicate((w) => w is CellField && w.fieldKey == cellKey('o1', 1));
    expect(tester.widget<CellField>(jan).auto, isTrue);
    expect(tester.widget<CellField>(find.byWidgetPredicate((w) => w is CellField && w.fieldKey == cellKey('o1', 2))).auto, isFalse);
    await tester.enterText(find.descendant(of: jan, matching: find.byType(TextField)), '4600000');
    expect(typed, ['1:4600000']);
  });
}
