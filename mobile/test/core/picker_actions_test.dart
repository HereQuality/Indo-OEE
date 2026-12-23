import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/core/widgets/form_widgets.dart';

// The buttons at the foot of a picker's list — PRESS Setup No.'s "Add new" /
// "Remove existing" (press_setup_numbers.dart; the web's SetupNoSelect.jsx).
void main() {
  Widget host(void Function(PickResult<String>?) onResult, {List<String> options = const ['1', '2', '3'], bool canRemove = true, Size size = const Size(390, 844), double scale = 1}) {
    return MediaQuery(
      data: MediaQueryData(size: size, textScaler: TextScaler.linear(scale)),
      child: MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: Center(
              child: TextButton(
                onPressed: () async => onResult(await showPicker<String>(
                  context,
                  title: 'Setup No.',
                  options: [for (final o in options) PickOption<String>(o, o)],
                  allowClear: true,
                  actions: [
                    const PickAction('add', 'Add new', Icons.add_rounded),
                    PickAction('remove', 'Remove existing', Icons.delete_outline_rounded, destructive: true, enabled: canRemove),
                  ],
                )),
                child: const Text('open'),
              ),
            ),
          ),
        ),
      ),
    );
  }

  testWidgets('every number shows, with Add new and Remove existing at the foot', (tester) async {
    PickResult<String>? got;
    await tester.pumpWidget(host((r) => got = r));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    for (final n in ['1', '2', '3']) {
      expect(find.text(n), findsOneWidget);
    }
    expect(find.text('Add new'), findsOneWidget);
    expect(find.text('Remove existing'), findsOneWidget);
    // Below the list.
    expect(tester.getTopLeft(find.text('Add new')).dy, greaterThan(tester.getTopLeft(find.text('3')).dy));

    await tester.tap(find.text('Add new'));
    await tester.pumpAndSettle();
    expect(got?.action, 'add');
    expect(got?.value, isNull);

    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Remove existing'));
    await tester.pumpAndSettle();
    expect(got?.action, 'remove');

    // Picking a number is still a plain pick (no action).
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('2'));
    await tester.pumpAndSettle();
    expect(got?.value, '2');
    expect(got?.action, isNull);
  });

  testWidgets('an empty list still offers Add new; Remove existing is off', (tester) async {
    PickResult<String>? got;
    var calls = 0;
    await tester.pumpWidget(host((r) {
      calls++;
      got = r;
    }, options: const [], canRemove: false));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.text('Nothing to choose from yet'), findsOneWidget);
    await tester.tap(find.text('Remove existing'));
    await tester.pumpAndSettle();
    expect(calls, 0, reason: 'a disabled button does not close the list');
    await tester.tap(find.text('Add new'));
    await tester.pumpAndSettle();
    expect(got?.action, 'add');
  });

  testWidgets('fits a small phone with large text and a long list (no overflow)', (tester) async {
    for (final (size, scale) in [(const Size(320, 568), 1.3), (const Size(844, 390), 1.0), (const Size(1024, 1366), 1.0)]) {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      await tester.pumpWidget(host((_) {}, options: [for (var i = 1; i <= 40; i++) '$i'], size: size, scale: scale));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull, reason: '$size x$scale');
      expect(find.text('Add new'), findsOneWidget, reason: 'foot buttons stay in view @ $size');
      await tester.tap(find.byTooltip('Close'));
      await tester.pumpAndSettle();
    }
    tester.view.resetPhysicalSize();
    tester.view.resetDevicePixelRatio();
  });
}
