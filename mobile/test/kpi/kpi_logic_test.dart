// The KPI screen's helpers: figures in their unit, the target the right way round,
// the sheet grid's typed cells and the Add Objectives rows (lib/features/kpi/kpi_logic.dart).
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/kpi/kpi_logic.dart';
import 'package:indo/features/kpi/kpi_models.dart';

KpiObjective _manual({String id = 'a', String unit = '%', String direction = 'up', double? target = 80, List<Map<String, dynamic>> months = const []}) => KpiObjective.from({
      '_id': id,
      'objective': '5S',
      'department': {'_id': 'd1', 'departmentName': 'HR'},
      'year': 2026,
      'source': 'manual',
      'unit': unit,
      'direction': direction,
      'rollup': 'avg',
      'target': {'value': target, 'uom': unit},
      'months': months,
      'yearValue': 77.5,
      'yearPct': 96.9,
      'yearStatus': 'Near',
      'monthsWithData': months.where((m) => m['value'] != null).length,
    });

void main() {
  test('figures read in their unit, and the target the right way round', () {
    expect(fmtValue(85, '%'), '85.0%');
    expect(fmtValue(60000, 'Rs'), '₹ 60,000');
    expect(fmtValue(1.2345, 'Ratio'), '1.23');
    expect(fmtValue(1, 'Yes/No'), 'Yes');
    expect(fmtValue(0, 'Yes/No'), 'No');
    expect(fmtValue(7, 'Nos.'), '7');
    expect(fmtValue(null, '%'), '—');
    expect(unitSuffix('Rs'), '₹');
    expect(unitSuffix('Nos.'), 'Nos.');
    expect(foldable(groups: 3, status: 'All', q: ''), isTrue);
    expect(foldable(groups: 1, status: 'All', q: ''), isFalse);
    expect(foldable(groups: 3, status: 'Behind', q: ''), isFalse);
    expect(foldable(groups: 3, status: 'All', q: '5s'), isFalse);
    expect(defaultRollup('%'), 'avg');
    expect(defaultRollup('Nos.'), 'sum');
    final up = _manual();
    expect(unitOf(up), '%');
    expect(targetText(up), 'Target ≥ 80.0%');
    expect(targetText(_manual(unit: 'Nos.', direction: 'down', target: 2)), 'Target ≤ 2');
    expect(targetText(_manual(target: null)), 'No target');
    final entries = KpiObjective.from({'_id': 'c', 'objective': 'CNC', 'department': 'd2', 'year': 2026, 'target': {'value': 1000, 'uom': 'Qty'}, 'targetPeriod': 'Yearly', 'months': []});
    expect(entries.manual, isFalse);
    expect(unitOf(entries), 'Qty');
    expect(targetText(entries), 'Target ≥ 1,000 / year');
    expect(unitOf(KpiObjective.from({'_id': 'q', 'objective': 'x', 'department': 'd', 'year': 2026, 'okQtyUom': '%', 'months': []})), '%');
  });

  test('a month with a value, an old month with only okQty, and the latest / year texts', () {
    final o = _manual(months: [
      {'month': 1, 'value': 70, 'okQty': 70, 'cumulative': 70, 'status': 'Near', 'pctOfTarget': 87.5, 'source': 'manual'},
      {'month': 2, 'value': 85, 'okQty': 85, 'cumulative': 77.5, 'status': 'On track', 'pctOfTarget': 106.25, 'source': 'manual'},
      {'month': 3, 'value': null, 'okQty': 0, 'cumulative': 77.5},
    ]);
    expect(o.months[0].has, isTrue);
    expect(o.months[2].has, isFalse);
    expect(latestMonth(o)!.month, 2);
    expect(latestText(o), 'Feb · 85.0%');
    expect(yearText(o), '77.5%');
    // An older server (no `value`) still reads a month with OK Qty as having a figure.
    expect(KpiMonth.from({'month': 1, 'okQty': 12, 'cumulative': 12}).value, 12);
    expect(KpiMonth.from({'month': 1, 'okQty': 0, 'cumulative': 0}).value, isNull);
    expect(latestText(_manual()), '—');
    expect(statusCounts([o, _manual(id: 'b')]), {'All': 2, 'On track': 0, 'Near': 2, 'Behind': 0, 'No data': 1});
    expect(filterObjectives([o, _manual(id: 'b')], status: 'No data').map((x) => x.id), ['b']);
    expect(filterObjectives([o], q: 'hr').length, 1);
    expect(filterObjectives([o], q: 'zzz'), isEmpty);
  });

  test('sheet cells: what the server has, what changed, and what may be typed', () {
    final o = _manual(months: [
      {'month': 1, 'value': 70, 'okQty': 70, 'cumulative': 70, 'source': 'manual'},
      {'month': 2, 'value': 5, 'okQty': 5, 'cumulative': 75, 'source': 'excel'},
    ]);
    expect(serverCellText(o, 1), '70');
    expect(serverCellText(o, 2), ''); // an Excel-loaded month is shown but isn't a typed figure
    expect(serverCellText(o, 3), '');
    final dirty = dirtyCells({'a:1': '70', 'a:2': '90', 'a:3': '', 'a:4': '12', 'zzz:1': '4'}, [o]);
    expect(dirty.map((c) => '${c.month}=${c.text}'), ['2=90', '4=12']);
    expect(dirtyCells({'a:1': ''}, [o]).single.text, isNull);
    expect(cellProblem('', '%'), isNull);
    expect(cellProblem('12.5', '%'), isNull);
    expect(cellProblem('120', '%'), "A % can't be over 100");
    expect(cellProblem('-1', 'Nos.'), 'Type a number of 0 or more');
    expect(cellProblem('abc', 'Rs'), 'Type a number of 0 or more');
    expect(cellProblem('1,20,000', 'Rs'), isNull);
    expect(cellProblem('maybe', 'Yes/No'), 'Type Yes or No');
    expect(cellProblem('yes', 'Yes/No'), isNull);
    expect(cellValue('yes', 'Yes/No'), 1);
    expect(cellValue('0', 'Yes/No'), 0);
    expect(cellValue('1,20,000', 'Rs'), 120000);
    expect(cellValue('', '%'), isNull);
    expect(cellBody('a', 3, null, '%'), {'id': 'a', 'month': 3, 'value': null});
    expect(cellBody('a', 3, 'yes', 'Yes/No'), {'id': 'a', 'month': 3, 'value': 1});
  });

  test('the Add Objectives rows: what is wrong, and the body each one sends', () {
    final r = ObjectiveDraft();
    expect(r.problem, 'Type the objective');
    r.objective = '5S';
    expect(r.problem, startsWith('Pick the MOU')); // MOU starts empty and must be picked
    r.unit = '%';
    r.rollup = defaultRollup(r.unit); // what tapping a MOU chip does in the form
    expect(r.problem, startsWith('Type the Target')); // Target is compulsory too
    r.target = '120';
    expect(r.problem, "Target: A % can't be over 100");
    r.unit = 'Yes/No';
    r.target = '2';
    expect(r.problem, 'Target: a Yes/No figure is 1 (Yes) or 0 (No)');
    r.target = '1';
    expect(r.toBody(), {
      'objective': '5S', 'source': 'manual', 'unit': 'Yes/No', 'direction': 'up', 'rollup': 'avg', 'processes': <String>[], 'okQtyUom': 'Yes/No',
      'target': {'value': '1', 'uom': 'Yes/No'}, 'baseline': {'value': '', 'uom': 'Yes/No'}, 'targetPeriod': 'Monthly', 'owner': '', 'remarks': '',
    });
    final e = ObjectiveDraft(objective: 'CNC output', source: 'entries');
    expect(e.problem, startsWith('Tick at least one process'));
    e.processes.add('p1');
    expect(e.problem, startsWith('Type the Target'));
    e.target = '1000';
    expect(e.problem, isNull);
    expect(e.toBody()['processes'], ['p1']);
    expect(e.toBody()['unit'], 'Qty');
    expect(draftsProblem([r, r.copy()]), (1, '"5S" is typed twice'));
    expect(draftsProblem([r, r.copy(blankName: true)]), (1, 'Type the objective'));
    expect(draftsProblem([r, e]), isNull);
    final from = ObjectiveDraft.from(_manual(unit: 'Nos.', direction: 'down', target: 2));
    expect(from.manual, isTrue);
    expect(from.direction, 'down');
    expect(from.target, '2');
  });

  test('the graph draws the first six objectives with figures by default', () {
    KpiObjective g(int i, {bool data = false}) => KpiObjective.from({'_id': 'g$i', 'objective': 'O$i', 'department': {'_id': 'd', 'departmentName': 'HR'}, 'year': 2026, 'unit': 'Rs', 'source': 'manual', 'months': [], 'monthsWithData': data ? 2 : 0});
    expect(defaultGraphPick([g(0), g(1), g(2)]), ['g0', 'g1', 'g2']);
    final twenty = [for (var i = 0; i < 20; i++) g(i, data: i % 3 == 0)];
    expect(defaultGraphPick(twenty), ['g0', 'g3', 'g6', 'g9', 'g12', 'g15']);
    expect(defaultGraphPick(twenty, max: 2), ['g0', 'g3']);
    expect(defaultGraphPick([for (var i = 0; i < 5; i++) g(i)], max: 3), ['g0', 'g1', 'g2']);
    expect(defaultGraphPick([for (var i = 0; i < 8; i++) g(i, data: i == 2)]), ['g2', 'g0', 'g1', 'g3', 'g4', 'g5']);
    expect(graphLineName(g(1)), 'HR · O1 (₹)');
    expect(graphLineName(KpiObjective.from({'_id': 'x', 'objective': 'CNC', 'department': 'd9', 'year': 2026, 'months': []})), 'CNC (Qty)');
  });

  test('a department card: months filled and the status counts', () {
    final a = _manual(id: 'a', months: [
      {'month': 1, 'value': 70, 'okQty': 70, 'cumulative': 70, 'source': 'manual'},
      {'month': 2, 'value': 85, 'okQty': 85, 'cumulative': 77.5, 'source': 'manual'},
    ]);
    final f = departmentFacts([a, _manual(id: 'b')]);
    expect(f.filled, 2);
    expect(f.total, 24);
    expect(f.near, 2);
    expect(f.onTrack, 0);
    expect(f.behind, 0);
    expect(departmentFacts(const []).total, 0);
    expect(departmentColumns(320), 1);
    expect(departmentColumns(400), 2);
    expect(departmentColumns(800), 3);
    expect(departmentColumns(1200), 4);
  });

  test('the page groups objectives by department with their summary', () {
    expect(DepartmentSummary.from({'_id': 'd', 'departmentName': 'HR', 'noData': 3}).noData, 3);
    final groups = groupByDepartment([_manual()], [const KpiDepartment('d1', 'HR'), const KpiDepartment('d2', 'QC')], [DepartmentSummary.from({'_id': 'd1', 'departmentName': 'HR', 'avgPct': 96.9})]);
    expect(groups.map((g) => g.objectives.length), [1, 0]);
    expect(groups.first.summary!.avgPct, 96.9);
    expect(groups.last.summary, isNull);
  });

  test('Who can see / Who can edit: an editor sees it too, and view-only departments', () {
    final d = KpiAccessDraft(viewers: {'a'}, editors: {'b'});
    expect(d.viewers, {'a', 'b'}); // an editor sees it
    d.setEditors({'b', 'c'});
    expect(d.viewers, {'a', 'b', 'c'});
    d.setViewers({'a', 'c'}); // taking b off "see" takes b off "edit"
    expect(d.editors, {'c'});
    d.setViewers(<String>{});
    expect(d.editors, isEmpty);
    const all = KpiPage(objectives: [], departments: [KpiDepartment('d1', 'HR'), KpiDepartment('d2', 'QC')], canAddAnyDepartment: true);
    expect(all.mayChange('d2'), isTrue); // null = may change every department it sees
    const some = KpiPage(objectives: [], departments: [KpiDepartment('d1', 'HR'), KpiDepartment('d2', 'QC')], canAddAnyDepartment: false, editableDepartmentIds: ['d1']);
    expect(some.mayChange('d2'), isFalse);
    expect(some.editableDepartments.map((x) => x.name), ['HR']);
  });

  test('each MOU has its rule, and a refused keystroke is not taken', () {
    expect(mouProblem(100, '%'), isNull);
    expect(mouProblem(100.5, '%'), contains('over 100'));
    expect(mouProblem(2.5, 'Nos.'), contains('whole number'));
    expect(mouProblem(12.75, 'Rs'), isNull);
    expect(mouProblem(12.755, 'Rs'), contains('2 decimals'));
    expect(mouProblem(400, 'Days'), contains('366'));
    expect(mouProblem(2, 'Yes/No'), contains('Yes or No'));
    expect(cellProblem('150', '%'), contains('over 100'));
    expect(cellProblem('abc', 'Rs'), isNotNull);
    expect(typedOk('99.5', '%'), isTrue);
    expect(typedOk('150', '%'), isFalse);
    expect(typedOk('99.567', '%'), isFalse);
    expect(typedOk('2.', 'Nos.'), isFalse);
    expect(typedOk('12a', 'Rs'), isFalse);
    expect(typedOk('1,20,000.50', 'Rs'), isTrue);
    final r = ObjectiveDraft()..objective = 'X'..unit = '%'..target = '120';
    expect(r.problem, contains('over 100'));
  });

  test('Counted as: the Year row says how the year is worked out', () {
    expect(yearHow(_manual(unit: '%')), 'Average of filled months');
    expect(yearHow(KpiObjective.from({'_id': 's', 'objective': 'Sales', 'source': 'manual', 'unit': 'Rs', 'rollup': 'sum', 'months': const []})), 'Total of filled months');
    expect(yearHow(KpiObjective.from({'_id': 'e', 'objective': 'OK Qty', 'source': 'entries', 'months': const []})), 'Total from the entries');
  });

  test('the 12-month table adds Target is / Baseline / Owner / Remarks rows only when filled', () {
    expect(sheetExtraRows([_manual()]), isEmpty);
    final yearly = KpiObjective.from({'_id': 'y', 'objective': 'Sales', 'source': 'manual', 'unit': 'Rs', 'targetPeriod': 'Yearly', 'owner': 'Ravi', 'months': const []});
    expect(sheetExtraRows([_manual(), yearly]).map((r) => r.key), ['period', 'owner']);
    expect(sheetExtraRowsAll.first.text(_manual()), 'For each month');
  });
}
