// KPI models read what controllers/kpi.controller.js sends (the Company Level
// Objective sheet: company_figures_test.dart).
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/kpi/kpi_models.dart';
import 'package:indo/features/kpi/kpi_widgets.dart';

void main() {
  test('an objective with its months, a deleted process and Excel-loaded months', () {
    final o = KpiObjective.from({
      '_id': 'o1',
      'objective': 'Increase OK output',
      'department': {'_id': 'd1', 'departmentName': 'Production'},
      'year': 2026,
      'processes': [
        {'_id': 'p1', 'processName': 'CNC'},
        'p9',
      ],
      'baseline': {'value': 1000, 'uom': 'Qty'},
      'target': {'value': 1500, 'uom': 'Qty'},
      'targetPeriod': 'Yearly',
      'okQtyUom': '%',
      'owner': 'Plant Head',
      'months': [
        {'month': 1, 'okQty': 1200, 'cumulative': 1200, 'pctOfTarget': 80, 'status': 'Near', 'source': 'excel'},
        {'month': 2, 'okQty': 900, 'rejectedQty': 100, 'qualityPct': 90, 'cumulative': 2100, 'pctOfTarget': null, 'status': null, 'source': 'entries'},
      ],
      'yearOkQty': 2100,
      'yearRejectedQty': 100,
      'yearQualityPct': 95.45,
      'yearPct': 80,
      'yearStatus': 'Near',
    });
    expect(o.departmentName, 'Production');
    expect(o.processes.map((p) => p.name), ['CNC', '']);
    expect(o.yearly, isTrue);
    expect(o.pctTarget, isFalse);
    expect(o.okQtyUom, '%');
    expect(o.months.first.source, 'excel');
    expect(o.months.first.qualityPct, isNull);
    expect(o.months[1].rejectedQty, 100);
    expect(o.months[1].qualityPct, 90);
    expect(o.months[1].status, isNull);
    expect(o.yearQualityPct, 95.45);
    expect(o.yearStatus, 'Near');
  });

  test('the department lines of the KPI page', () {
    final d = DepartmentSummary.from({'_id': 'd1', 'departmentName': 'Quality', 'objectives': 3, 'onTrack': 1, 'near': 1, 'behind': 1, 'okQty': 4200, 'avgPct': 86.5});
    expect(d.name, 'Quality');
    expect(d.status, 'Near');
    expect(DepartmentSummary.from({'_id': 'd2', 'departmentName': 'Sales', 'objectives': 0}).status, isNull);
  });

  test('figure formats the KPI screens share', () {
    expect(fmtQty(233902), '2,33,902');
    expect(fmtPct(116.95), '117.0%');
    expect(measureText(const Measure(value: 5, uom: '%')), '5.0%');
    expect(measureText(const Measure()), '—');
  });
}
