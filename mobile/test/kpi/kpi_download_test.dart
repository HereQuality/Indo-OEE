// The KPI downloads in the app (2026-12-17): the website's same files, made by
// the server (GET /kpi/objectives/export) — the Sheet's "Download Excel", and
// Figures by month's "Download Excel · lines shown" / "Download PDF" — handed
// to the share sheet. Also the web's column widths: KPI 160 / Objective 320 on
// a tablet (phone 124 / 150), Figures by month's label 280 (phone 150).
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/core/utils/alerts.dart';
import 'package:indo/features/kpi/kpi_download.dart';
import 'package:indo/features/kpi/kpi_graph.dart';
import 'package:indo/features/kpi/kpi_models.dart';
import 'package:indo/features/kpi/kpi_sheet.dart';

import '../support/fake_api.dart';

const _export = '/api/v1/kpi/objectives/export';

KpiObjective _obj(String id, String kpi, String objective, {String unit = '%'}) => KpiObjective.from({
      '_id': id,
      'kpi': kpi,
      'objective': objective,
      'department': {'_id': 'd1', 'departmentName': 'Store'},
      'year': 2026,
      'source': 'manual',
      'unit': unit,
      'rollup': 'avg',
      'months': [
        for (var m = 1; m <= 12; m++) {'month': m, 'value': m == 4 ? 60 : null, 'okQty': 0, 'cumulative': 0},
      ],
    });

final _objectives = [_obj('a1', 'ERP Compliance', 'To increase ERP use'), _obj('a2', 'ERP Compliance', 'To train the team'), _obj('b1', '', 'FIFO Compliance')];

Future<void> _pump(WidgetTester tester, Widget child, {Size size = const Size(1024, 900), Brightness brightness = Brightness.light}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MaterialApp(
    scaffoldMessengerKey: rootMessengerKey,
    theme: ThemeData(brightness: brightness),
    home: Scaffold(body: SingleChildScrollView(child: child)),
  ));
  await tester.pumpAndSettle();
}

Widget _sheet({List<KpiObjective>? objectives}) => KpiSheetCard(
      year: 2026,
      month: 4,
      department: const KpiDepartment('d1', 'Store'),
      objectives: objectives ?? _objectives,
      edits: const {},
      onCell: (_, _, _) {},
      canEdit: true,
      onEdit: (_) {},
    );

void main() {
  final shared = <(String, int)>[];
  final xlsx = Uint8List.fromList('PK fake xlsx'.codeUnits);
  final pdf = Uint8List.fromList('%PDF-1.4 fake'.codeUnits);

  setUp(() {
    shared.clear();
    shareKpiFile = (bytes, filename, {origin}) async => shared.add((filename, bytes.length));
  });
  tearDown(() => shareKpiFile = shareKpiFileWithSystem);

  test('the query says which file: the sheet, or the lines on the graph as Excel / PDF', () {
    expect(KpiDownload.sheetParams(year: 2026, departmentId: 'd1'), {'year': '2026', 'department': 'd1', 'kind': 'sheet'});
    expect(KpiDownload.figuresParams(year: 2026, ids: ['b', 'a'], format: 'pdf', how: 'avg'), {'year': '2026', 'kind': 'figures', 'format': 'pdf', 'ids': 'b,a', 'how': 'avg'});
    expect(KpiDownload.figuresParams(year: 2026, ids: ['a'], format: 'xlsx', how: 'anything')['how'], 'total');
  });

  for (final (name, size) in [('tablet', Size(1024, 900)), ('phone', Size(390, 844))]) {
    testWidgets('$name: the sheet\'s Download Excel gets the department\'s Excel and opens the share sheet', (tester) async {
      final api = FakeApi.install();
      api.on('GET', _export, (_) => FakeBytes(xlsx, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename: 'KPI-2026-Store.xlsx'));
      await _pump(tester, _sheet(), size: size);
      final button = find.byKey(const ValueKey('kpi/sheet/excel'));
      expect(button, findsOneWidget);
      expect(find.text('Download Excel · Store'), findsOneWidget);
      await tester.tap(button);
      await tester.pumpAndSettle();
      expect(api.called('GET', _export).single.query, {'year': '2026', 'department': 'd1', 'kind': 'sheet'});
      expect(shared, [('KPI-2026-Store.xlsx', xlsx.length)]);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('a sheet with no objective has nothing to download', (tester) async {
    FakeApi.install();
    await _pump(tester, _sheet(objectives: const []));
    expect(find.byKey(const ValueKey('kpi/sheet/excel')), findsNothing);
  });

  testWidgets('Figures by month: Excel and PDF of the lines shown, the Year figure as the switch says', (tester) async {
    final api = FakeApi.install();
    api.on('GET', _export, (r) => r.query['format'] == 'pdf' ? FakeBytes(pdf, filename: 'KPI-Graph-2026-Store.pdf') : FakeBytes(xlsx, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename: 'KPI-Graph-2026-Store.xlsx'));
    await _pump(tester, KpiGraphCard(year: 2026, month: 4, objectives: _objectives));
    expect(find.text('Download Excel · lines shown'), findsOneWidget);
    expect(find.text('Download PDF'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('kpi/graph/excel')));
    await tester.pumpAndSettle();
    expect(api.called('GET', _export).last.query, {'year': '2026', 'kind': 'figures', 'format': 'xlsx', 'ids': 'a1,a2,b1', 'how': 'total'});

    // Year switch → Avg: the PDF's last column follows.
    await tester.tap(find.text('Avg').first);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('kpi/graph/pdf')));
    await tester.pumpAndSettle();
    expect(api.called('GET', _export).last.query, {'year': '2026', 'kind': 'figures', 'format': 'pdf', 'ids': 'a1,a2,b1', 'how': 'avg'});
    expect(shared, [('KPI-Graph-2026-Store.xlsx', xlsx.length), ('KPI-Graph-2026-Store.pdf', pdf.length)]);
    expect(tester.takeException(), isNull);
  });

  testWidgets('a refused download shows the server\'s message and nothing is shared', (tester) async {
    final api = FakeApi.install();
    api.on('GET', _export, (_) => FakeResponse({'isOk': false, 'message': "You don't have access to this department"}, status: 403));
    await _pump(tester, _sheet(), brightness: Brightness.dark);
    await tester.tap(find.byKey(const ValueKey('kpi/sheet/excel')));
    await tester.pumpAndSettle();
    expect(find.text("You don't have access to this department"), findsOneWidget);
    expect(shared, isEmpty);
    expect(find.text('Download Excel · Store'), findsOneWidget); // ready again
  });

  testWidgets("the frozen columns are the web's widths", (tester) async {
    FakeApi.install();
    await _pump(tester, _sheet());
    expect(tester.getSize(find.byKey(const ValueKey('kpi/sheet/kpis'))).width, 160);
    expect(tester.getSize(find.byKey(const ValueKey('kpi/sheet/objectives'))).width, 320);
    await _pump(tester, _sheet(), size: const Size(390, 844));
    expect(tester.getSize(find.byKey(const ValueKey('kpi/sheet/kpis'))).width, 124);
    expect(tester.getSize(find.byKey(const ValueKey('kpi/sheet/objectives'))).width, 150);
    await _pump(tester, KpiGraphCard(year: 2026, month: 4, objectives: _objectives));
    expect(tester.getSize(find.byKey(const ValueKey('kpi/figs/row/a1'))).width, 280);
  });
}
