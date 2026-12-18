// company_figures.dart: the Company Level Objective sheet in the app — the 12
// figures, Lakhs in the boxes / rupees saved, the Auto rows, the Year column and
// what Save sends (the website's client/src/utils/companyMetrics.test.mjs).
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/kpi/company_figures.dart';

double l(double lakhs) => lakhs * lakh;
CompanyFigure f(String key) => companyFigure(key)!;

// Apr-22 of the company's sheet, saved in rupees, as January.
final monthly = [
  CompanyMonthRow.from({'month': 1, 'values': {'rmValue': l(200), 'fgValue': l(77), 'wipValue': l(175), 'sales': l(221.93), 'salary': l(18.75), 'electricityBill': l(1.47), 'onTimeDelivery': 90, 'customerComplaints': 3}}),
  CompanyMonthRow.from({'month': 2, 'values': {'sales': l(300), 'salary': l(20), 'onTimeDelivery': 80, 'customerComplaints': 1, 'targetSales': 5}}),
];
CompanyGridRow row(CompanyGrid g, String key) => g.rows.firstWhere((r) => r.figure.key == key);

void main() {
  test("the sheet's 12 rows in the company sheet's order; 8 typed, 4 Auto", () {
    expect(companyFigures.map((x) => x.label), [
      'RM Rs. (Lakhs)', 'FG Rs. (Lakhs)', 'WIP (semi finished) Rs. (Lakhs)', 'Total Inventory Rs. (Lakhs)', 'Total Sales Rs. (Lakhs)', 'Inventory Turnover (Ratio)',
      'Total Salary Rs. (Lakhs)', 'Labour Productivity (Total Salary) Ratio', 'Electricity Bill Rs. (Lakhs)', 'Electricity Performance Ratio', 'On Time Delivery (%)', 'Customer Complaints (Nos.)',
    ]);
    expect(companyMetrics.map((m) => m.key), ['rmValue', 'fgValue', 'wipValue', 'sales', 'salary', 'electricityBill', 'onTimeDelivery', 'customerComplaints']);
    // An old figure the server still sends is not part of the sheet.
    expect(monthly[1].values.containsKey('targetSales'), isFalse);
  });

  test('Apr-22 shows like the company sheet: 452, 221.93, 5.9, 11.84, 151.0, 90.0%', () {
    final g = companyGrid(monthly);
    String shown(String key, [int i = 0]) => fmtFigure(f(key), row(g, key).months[i]);
    expect(shown('rmValue'), '200');
    expect(shown('totalInventory'), '452');
    expect(shown('sales'), '221.93');
    expect(shown('inventoryTurnover'), '5.9');
    expect(shown('labourProductivity'), '11.84');
    expect(shown('electricityPerformance'), '151.0');
    expect(shown('onTimeDelivery'), '90.0%');
    expect(shown('customerComplaints'), '3');
    expect(fmtFigure(f('sales'), 300), '300');
    expect(fmtFigure(f('sales'), 125000.5), '1,25,000.5');
    expect(fmtFigure(f('rmValue'), null), '—');
    expect(shown('totalInventory', 1), '—');
  });

  test('the Year column: money and complaints are totals; stock, % and ratios average the filled months', () {
    final g = companyGrid(monthly);
    expect(row(g, 'sales').year, closeTo(521.93, 1e-9));
    expect(row(g, 'customerComplaints').year, 4);
    expect(row(g, 'onTimeDelivery').year, 85);
    expect(row(g, 'rmValue').year, 200);
    expect(row(g, 'labourProductivity').year!.toStringAsFixed(2), ((221.93 / 18.75 + 15) / 2).toStringAsFixed(2));
    expect(row(g, 'electricityBill').year, closeTo(1.47, 1e-9));
    expect(row(g, 'wipValue').months[11], isNull);
  });

  test('a box starts with the saved figure in Lakhs; typed Lakhs save as rupees', () {
    expect(cellTextOf(f('sales'), l(221.93)), '221.93');
    expect(cellTextOf(f('rmValue'), 1234567), '12.34567');
    expect(cellTextOf(f('onTimeDelivery'), 90), '90');
    expect(cellTextOf(f('sales'), null), '');
    expect(storedOf(f('sales'), '221.93'), 22193000);
    expect(storedOf(f('onTimeDelivery'), '87.5'), 87.5);
    expect(storedOf(f('salary'), ' '), isNull);
  });

  test("what a box takes and what is wrong with it — by its MOU, like the KPI sheet", () {
    // Money in Lakhs (the sheet's own MOU): any number.
    for (final ok in ['', '12', '12.', '.5', '221.93', '12.34567']) {
      expect(typedFigureOk(ok, f('sales').mou), isTrue, reason: ok);
    }
    for (final no in ['1.2.3', 'abc', '-1']) {
      expect(typedFigureOk(no, f('sales').mou), isFalse, reason: no);
    }
    // %: up to 100, 2 decimals; Nos.: whole numbers.
    expect(typedFigureOk('99.75', '%'), isTrue);
    expect(typedFigureOk('101', '%'), isFalse);
    expect(typedFigureOk('9.755', '%'), isFalse);
    expect(typedFigureOk('3.5', 'Nos.'), isFalse);
    expect(figureProblem(f('sales'), ''), isNull);
    expect(figureProblem(f('sales'), '.'), 'Type a number');
    expect(figureProblem(f('sales'), '12.34567'), isNull);
    expect(figureProblem(f('onTimeDelivery'), '101'), "A % can't be over 100");
    expect(figureProblem(f('onTimeDelivery'), '100'), isNull);
    expect(figureProblem(f('customerComplaints'), '1.5'), 'Nos. is a whole number — no decimals');
    // The pencil's MOU decides.
    expect(figureProblem(f('sales'), '12.345', 'Rs'), 'Rs takes up to 2 decimals');
    expect(figureProblem(f('customerComplaints'), 'Yes', 'Yes/No'), isNull);
    expect(figureProblem(f('customerComplaints'), '2', 'Yes/No'), 'Pick Yes or No');
    expect(figureProblem(f('onTimeDelivery'), '120', 'Points'), isNull);
    expect(storedOf(f('customerComplaints'), 'Yes', 'Yes/No'), 1);
    expect(storedOf(f('customerComplaints'), '0', 'Yes/No'), 0);
  });

  test("the pencil's MOU: the heading and how a figure shows follow it; the sheet's MOU keeps the sheet's heading", () {
    expect(companyFigures.map((x) => x.mou), [
      'Rs. (Lakhs)', 'Rs. (Lakhs)', 'Rs. (Lakhs)', 'Rs. (Lakhs)', 'Rs. (Lakhs)', 'Ratio',
      'Rs. (Lakhs)', 'Ratio', 'Rs. (Lakhs)', 'Ratio', '%', 'Nos.',
    ]);
    expect(unitOfFigure(f('sales')), 'Rs. (Lakhs)');
    expect(unitOfFigure(f('sales'), {'sales': 'Rs'}), 'Rs');
    expect(labelOf(f('sales')), 'Total Sales Rs. (Lakhs)');
    expect(labelOf(f('sales'), 'Rs. (Lakhs)'), 'Total Sales Rs. (Lakhs)');
    expect(labelOf(f('sales'), 'Rs'), 'Total Sales (Rs)');
    expect(labelOf(f('customerComplaints'), 'Yes/No'), 'Customer Complaints (Yes/No)');
    expect(fmtFigure(f('onTimeDelivery'), 90, '%'), '90.0%');
    expect(fmtFigure(f('customerComplaints'), 1, 'Yes/No'), 'Yes');
    expect(fmtFigure(f('customerComplaints'), 0, 'Yes/No'), 'No');
    final g = companyGrid(monthly, const {}, {'sales': 'Rs', 'customerComplaints': 'Yes/No'});
    expect(row(g, 'sales').unit, 'Rs');
    expect(row(g, 'rmValue').unit, 'Rs. (Lakhs)');
    // Figures stay as typed: Sales is still 221.93 (Lakhs) in its new MOU.
    expect(row(g, 'sales').months[0], closeTo(221.93, 1e-9));
    // A Yes/No figure saves 1 / 0.
    final units = {'customerComplaints': 'Yes/No'};
    final yn = companyGrid(monthly, {'customerComplaints:2': 'No', 'customerComplaints:3': 'Yes'}, units);
    expect(yn.bad, 0);
    expect(saveBody(yn.dirty, units), [
      {'month': 2, 'values': {'customerComplaints': 0.0}},
      {'month': 3, 'values': {'customerComplaints': 1.0}},
    ]);
  });

  test('the Date: one month or a range — a total or an average its own way', () {
    final g = companyGrid(monthly);
    expect(rangeFigure(row(g, 'sales'), 1, 2), closeTo(521.93, 1e-9));
    expect(rangeFigure(row(g, 'sales'), 2, 2), 300);
    expect(rangeFigure(row(g, 'onTimeDelivery'), 1, 2), 85);
    expect(rangeFigure(row(g, 'onTimeDelivery'), 3, 12), isNull);
    expect(rangeFigure(row(g, 'customerComplaints')), 4);
  });

  test('typed boxes change the Auto rows and the Year at once; Save sends only what changed, in rupees', () {
    final edits = {
      'sales:1': '221.93', // same as saved → not a change
      'rmValue:2': '100',
      'sales:3': '50',
      'salary:1': '', // clears a saved figure
      'salary:3': '', // already blank → not a change
      'onTimeDelivery:3': '120', // wrong → counted, not used
      'totalInventory:3': '9', // an Auto row is never typed
    };
    final g = companyGrid(monthly, edits);
    expect((g.dirty.map((c) => '${c.key}:${c.month}').toList()..sort()), ['onTimeDelivery:3', 'rmValue:2', 'salary:1', 'sales:3']);
    expect(g.bad, 1);
    expect(row(g, 'totalInventory').months[1], 100);
    expect(row(g, 'inventoryTurnover').months[1], 36);
    expect(row(g, 'sales').year, closeTo(571.93, 1e-9));
    expect(row(g, 'onTimeDelivery').months[2], isNull);
    expect(row(g, 'labourProductivity').months[0], isNull);
    final good = g.dirty.where((c) => figureProblem(f(c.key), c.text) == null);
    expect(saveBody(good), [
      {'month': 1, 'values': {'salary': null}},
      {'month': 2, 'values': {'rmValue': l(100)}},
      {'month': 3, 'values': {'sales': l(50)}},
    ]);
  });

  test('the summary: the stored months and every year with figures', () {
    final s = CompanySummary.from({'year': 2026, 'monthly': [{'month': 2, 'values': {'sales': 300}, 'updatedByName': 'Mann'}], 'figureYears': [2022, 2023, 2026], 'objectives': []});
    expect(s.monthly.single.values['sales'], 300);
    expect(s.monthly.single.values['electricityBill'], isNull);
    expect(s.monthly.single.updatedByName, 'Mann');
    expect(s.figureYears, [2022, 2023, 2026]);
    expect(CompanySummary.from({}).figureYears, isEmpty);
    // Each figure's MOU (an app on the old server gets none — the sheet's own then).
    expect(CompanySummary.from({'figureUnits': {'sales': 'Rs', 'onTimeDelivery': ' ', 'x': null}}).figureUnits, {'sales': 'Rs'});
    expect(CompanySummary.from({}).figureUnits, isEmpty);
  });

  test('the Yearly table: a row per April–March year from summary.yearly, oldest first, money in Lakhs', () {
    final s = CompanySummary.from({
      'yearly': [
        {'fy': 2026, 'months': 8, 'values': {}},
        {'fy': 2022, 'label': 'Avg 22-23', 'months': 12, 'values': {'rmValue': l(255.75), 'sales': l(279.025), 'labourProductivity': 11.9712, 'onTimeDelivery': 93.3, 'customerComplaints': 4.2}},
        {'label': 'no year'},
        'x',
      ],
    });
    expect([for (final y in s.yearly) [y.fy, y.label, y.months, y.span]], [
      [2022, 'Avg 22-23', 12, 'Apr 2022 – Mar 2023'],
      [2026, 'Avg 26-27', 8, 'Apr 2026 – Mar 2027'],
    ]);
    final y = s.yearly.first;
    expect(y.shown(f('rmValue'))!.toStringAsFixed(2), '255.75');
    expect(y.shown(f('totalInventory')), isNull);
    expect(y.values.keys, [for (final x in companyFigures) x.key]);
    expect(CompanySummary.from({}).yearly, isEmpty);
    // Shown like the sheet's Yearly tab: money to 2 decimals, ratios / % / Nos. as the sheet shows them.
    expect(fmtYearly(f('rmValue'), 255.75), '255.75');
    expect(fmtYearly(f('fgValue'), 75.0833333), '75.08');
    expect(fmtYearly(f('totalInventory'), 556.75), '556.75');
    expect(fmtYearly(f('sales'), 1279.025), '1,279.03');
    expect(fmtYearly(f('salary'), 23.9), '23.9');
    expect(fmtYearly(f('labourProductivity'), 11.9712), '11.97');
    expect(fmtYearly(f('inventoryTurnover'), 6.014), '6.0');
    expect(fmtYearly(f('onTimeDelivery'), 93.3), '93.3%');
    expect(fmtYearly(f('customerComplaints'), 4.2), '4');
    expect(fmtYearly(f('rmValue'), null), '—');
    // A half rounds up as written, like the website (279.025 is 279.02499… inside).
    expect(fmtYearly(f('sales'), 27902500 / lakh), '279.03');
    expect(fmtFigure(f('sales'), 27902500 / lakh), '279.03');
    expect(fmtFigure(f('onTimeDelivery'), 92.25), '92.3%');
    // A changed MOU shows the KPI sheet's way.
    expect(fmtYearly(f('rmValue'), 255.75, '%'), fmtFigure(f('rmValue'), 255.75, '%'));
  });
}
