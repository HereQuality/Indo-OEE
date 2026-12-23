import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/core/api/endpoints.dart';
import 'package:indo/features/notifications/review_reminders.dart';

import 'fake_api.dart';

/// The OEE Review "approval pending" reminders shown full screen after sign-in
/// (web Components/Common/ReviewReminderPopup.jsx), not only on the bell.
Map<String, dynamic> _reminder(
  String id, {
  int reminder = 1,
  String sheet = 'CNC',
  String machine = 'CNC-01',
  Map<String, dynamic>? manual,
}) =>
    {
      '_id': id,
      'sheet': sheet.toLowerCase(),
      'sheetLabel': sheet,
      'entry': 'e-$id',
      'reminder': reminder,
      'of': 3,
      'title': 'Reminder $reminder of 3 — OEE Review approval pending',
      'message': 'An entry is waiting for your approval.',
      'date': '2026-12-22',
      'details': {
        'machineName': machine,
        'slot': 1,
        'operator': 'Ravi',
        'part': 'Bush 12',
        'flagged': [
          {'metric': 'performance', 'label': 'Performance', 'value': 1.24, 'kind': 'over'},
        ],
        'manualShift': ?manual,
      },
      'waitingSince': '2026-12-22T04:30:00.000Z',
      'remindedAt': '2026-12-23T04:30:00.000Z',
    };

void main() {
  group('reminder wording (same as web reviewNotice.js)', () {
    test('headline counts the entries', () {
      expect(remindersHeadline(1), '1 entry is waiting for your OEE Review approval');
      expect(remindersHeadline(3), '3 entries are waiting for your OEE Review approval');
    });

    test('last-reminder line only when one had its 3rd reminder', () {
      final rows = [
        ReviewReminder.fromJson(_reminder('a', reminder: 3)),
        ReviewReminder.fromJson(_reminder('b', reminder: 2)),
      ];
      expect(lastRemindersText(rows), '1 has had its last reminder.');
      expect(lastRemindersText([rows[1]]), '');
      expect(
        lastRemindersText([rows[0], ReviewReminder.fromJson(_reminder('c', reminder: 3))]),
        '2 have had their last reminder.',
      );
    });

    test('reads the server row, details included', () {
      final r = ReviewReminder.fromJson(_reminder('a', reminder: 2, manual: {'hours': 7.75, 'lockedHours': 12}));
      expect(r.id, 'a');
      expect(r.sheetLabel, 'CNC');
      expect(r.reminder, 2);
      expect(r.of, 3);
      expect(r.isLast, isFalse);
      expect(r.details!.machineName, 'CNC-01');
      expect(r.details!.flagged.single.label, 'Performance');
      expect(r.details!.manualShift, contains('7:45'));
      expect(r.waitingSince, isNotNull);
      expect(r.remindedAt, isNotNull);
      // A row with odd counts still reads.
      final odd = ReviewReminder.fromJson({'_id': 'x', 'sheet': 'press', 'reminder': '3', 'details': null});
      expect(odd.sheetLabel, 'press');
      expect(odd.reminder, 3);
      expect(odd.of, 3);
      expect(odd.isLast, isTrue);
      expect(odd.details, isNull);
    });
  });

  group('full-screen pop-up after sign-in', () {
    const home = ReviewReminderWatcher(child: Scaffold(body: Center(child: Text('Home page'))));

    testWidgets('shows every waiting entry full screen; Later hides it', (tester) async {
      final api = FakeApi.install();
      api.list(Endpoints.oeeReviewReminders, [
        _reminder('a', reminder: 3, machine: 'CNC-01'),
        _reminder('b', reminder: 1, sheet: 'PRESS', machine: 'PR-07', manual: {'hours': 7.75, 'lockedHours': 12}),
      ]);
      await pumpScreen(tester, home);

      expect(api.called('GET', Endpoints.oeeReviewReminders), hasLength(1));
      expect(find.byKey(const ValueKey('reviewReminders')), findsOneWidget);
      expect(find.text('2 entries are waiting for your OEE Review approval'), findsOneWidget);
      expect(find.text(remindersIntro), findsOneWidget);
      expect(find.text('1 has had its last reminder.'), findsOneWidget);
      expect(find.byKey(const ValueKey('reviewReminders/row/a')), findsOneWidget);
      expect(find.byKey(const ValueKey('reviewReminders/row/b')), findsOneWidget);
      expect(find.text('Reminder 3 of 3'), findsOneWidget);
      expect(find.text('Reminder 1 of 3'), findsOneWidget);
      expect(find.textContaining('CNC-01', findRichText: true), findsWidgets);
      expect(find.textContaining('7:45', findRichText: true), findsWidgets);
      expect(find.textContaining('Waiting since'), findsNWidgets(2));
      // It covers the whole screen: the page under it can't be seen.
      expect(find.text('Home page'), findsNothing);

      await tester.tap(find.byKey(const ValueKey('reviewReminders/later')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('reviewReminders')), findsNothing);
      expect(find.text('Home page'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('the close button in the bar works like Later', (tester) async {
      final api = FakeApi.install();
      api.list(Endpoints.oeeReviewReminders, [_reminder('a')]);
      await pumpScreen(tester, home);

      expect(find.text('1 entry is waiting for your OEE Review approval'), findsOneWidget);
      expect(find.text('1 has had its last reminder.'), findsNothing);
      await tester.tap(find.byTooltip('Later'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('reviewReminders')), findsNothing);
    });

    testWidgets('nothing waiting, or the server fails: no pop-up', (tester) async {
      final api = FakeApi.install();
      api.list(Endpoints.oeeReviewReminders, []);
      await pumpScreen(tester, home);
      expect(api.called('GET', Endpoints.oeeReviewReminders), hasLength(1));
      expect(find.byKey(const ValueKey('reviewReminders')), findsNothing);
      expect(find.text('Home page'), findsOneWidget);

      final failing = FakeApi.install();
      failing.on('GET', Endpoints.oeeReviewReminders, (_) => FakeResponse({'isOk': false}, status: 500));
      await pumpScreen(tester, const ReviewReminderWatcher(child: Scaffold(body: Text('Again'))));
      expect(find.byKey(const ValueKey('reviewReminders')), findsNothing);
      expect(find.text('Again'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    for (final (label, size) in [('phone', const Size(360, 740)), ('tablet', const Size(1024, 1366))]) {
      for (final dark in [false, true]) {
        testWidgets('fits a $label${dark ? ' in dark mode' : ''} with large text', (tester) async {
          final api = FakeApi.install();
          api.list(Endpoints.oeeReviewReminders, [
            for (var i = 0; i < 6; i++)
              _reminder('r$i', reminder: 1 + i % 3, manual: i.isEven ? {'hours': 7.75, 'lockedHours': 12} : null),
          ]);
          await pumpScreen(tester, home, size: size, dark: dark, textScale: 1.4);

          expect(find.byKey(const ValueKey('reviewReminders')), findsOneWidget);
          expect(tester.takeException(), isNull, reason: 'no overflow');
          // Both buttons stay in view at the bottom, with their words.
          final later = tester.getRect(find.byKey(const ValueKey('reviewReminders/later')));
          final open = tester.getRect(find.byKey(const ValueKey('reviewReminders/open')));
          expect(later.bottom, lessThanOrEqualTo(size.height));
          expect(open.right, lessThanOrEqualTo(size.width));
          expect(find.text('Later'), findsOneWidget);
          expect(find.text('Open notifications'), findsOneWidget);
          // The list scrolls to its last entry.
          await tester.scrollUntilVisible(find.byKey(const ValueKey('reviewReminders/row/r5')), 200,
              scrollable: find.descendant(of: find.byKey(const ValueKey('reviewReminders')), matching: find.byType(Scrollable)).first);
          expect(tester.takeException(), isNull);
        });
      }
    }
  });

  testWidgets('the screen on its own: Later pops nothing, Open pops true', (tester) async {
    FakeApi.install();
    final results = <bool?>[];
    final rows = [ReviewReminder.fromJson(_reminder('a', reminder: 2))];
    await pumpScreen(
      tester,
      Builder(
        builder: (context) => Scaffold(
          body: Column(children: [
            TextButton(
              onPressed: () async => results.add(await Navigator.of(context)
                  .push<bool>(MaterialPageRoute(fullscreenDialog: true, builder: (_) => ReviewRemindersScreen(reminders: rows)))),
              child: const Text('show'),
            ),
          ]),
        ),
      ),
    );

    await tester.tap(find.text('show'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('reviewReminders/later')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('show'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('reviewReminders/open')));
    await tester.pumpAndSettle();
    expect(results, [null, true]);
  });
}
