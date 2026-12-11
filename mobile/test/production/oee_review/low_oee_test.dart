// The "50% or under" half of the Admin-review rule on the phone / tablet (the
// over-100% half is in oee_review_test.dart), the banner's words for both,
// the popup after Save, and the "OEE review needed" notification's details —
// kept in step with the web (client/src/utils/reviewNotice.test.mjs) and the
// server (controllers/oeeReview.test.js).
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/notifications/notification_model.dart';
import 'package:indo/features/production/process/process_registry.dart';
import 'package:indo/features/production/shared/limit_notice.dart';
import 'package:indo/features/production/shared/production_sheet_calc.dart';

Map<String, dynamic> _calc([Map<String, dynamic> o = const {}]) => {
      'availability': 0.9,
      'performance': 0.8,
      'quality': 1,
      'effectiveHours': 4.0,
      'oeeLosses': 0.7,
      'oeeLunch': 0.72,
      'oeeLunchCot': 0.75,
      ...o,
    };

void main() {
  group('metricsAtOrUnder50', () {
    test('a figure at or under 50% is named; just above is not; exactly 50% counts', () {
      expect(metricsAtOrUnder50(_calc()), isEmpty);
      expect(metricsAtOrUnder50(_calc({'performance': 0.5})), ['performance']);
      expect(metricsAtOrUnder50(_calc({'performance': 0.5000001})), isEmpty);
      expect(metricsAtOrUnder50(_calc({'availability': 0.3478, 'oeeLosses': 0.2})), ['availability', 'oeeLosses']);
      expect(metricsAtOrUnder50(_calc({'quality': 0.5})), ['quality']);
    });

    test('not on a Non Working entry; OEE figures skipped without a cycle time, Availability not', () {
      expect(metricsAtOrUnder50(_calc({'performance': 0.1}), nonWorking: true), isEmpty);
      expect(metricsAtOrUnder50(_calc({'effectiveHours': null, 'performance': null, 'oeeLosses': 0, 'oeeLunch': 0, 'oeeLunchCot': 0})), isEmpty);
      expect(metricsAtOrUnder50(_calc({'effectiveHours': null, 'performance': null, 'availability': 0.4, 'oeeLosses': 0})), ['availability']);
      expect(metricsAtOrUnder50({'availability': 1, 'performance': null, 'quality': 1, 'productivity': 0}), isEmpty);
      expect(metricsAtOrUnder50({'availability': 1, 'performance': 0.9, 'quality': 1, 'productivity': 0.5}), ['productivity']);
      expect(metricsAtOrUnder50(null), isEmpty);
    });

    test('a figure is never both over and low', () {
      final c = _calc({'performance': 1.2, 'availability': 0.5});
      expect(metricsOver100(c), ['performance']);
      expect(metricsAtOrUnder50(c), ['availability']);
    });

    test('every process offers oeeLow50, and it is empty on a Non Working entry', () {
      for (final spec in ProcessRegistry.all) {
        expect(spec.oeeLow50({'workingMode': 'Non Working', 'date': '2026-12-11', 'machine': 'm1'}), isEmpty, reason: spec.key);
      }
    });
  });

  group('words', () {
    test('the banner names both reasons, and reads as before with only over-100% figures', () {
      expect(
        adminReviewText(['Performance']),
        'Performance above 100% — this entry will still save, but goes to Admin review. Check the cycle time, quantities and stoppage.',
      );
      expect(adminReviewText([], lowLabels: ['Availability']), startsWith('Availability 50% or under — this entry will still save'));
      expect(adminReviewText(['Performance'], lowLabels: ['Availability', 'OEE considering losses']),
          startsWith('Performance above 100%; Availability, OEE considering losses 50% or under — '));
    });

    test('flagKind reads the value', () {
      expect(flagKind(1.125), 'over');
      expect(flagKind(0.5), 'low');
      expect(flagKind('1.01'), 'over');
    });

    test('the Save popup lists each flagged figure with why, per entry when more than one was sent', () {
      final one = reviewSavedNotice([
        {'slot': 2, 'review': {'flagged': [{'metric': 'performance', 'value': 1.125}]}},
      ]);
      expect(one.title, 'Sent to OEE Review');
      expect(one.message, startsWith('The entry was saved and sent to OEE Review'));
      expect(one.details, [const NoticeDetail('Performance', '112.50% — above 100%', highlight: true)]);
      expect(one.returnFocus, isFalse);
      final two = reviewSavedNotice([
        {'slot': 1, 'review': {'flagged': [{'metric': 'availability', 'value': 0.3478}]}},
        {'slot': 3, 'review': {'flagged': [{'metric': 'oeeLosses', 'value': 0.5}]}},
      ]);
      expect(two.message, startsWith('2 of the entries were saved'));
      expect([for (final d in two.details) '${d.label} = ${d.value}'],
          ['Entry 1 · Availability = 34.78% — 50% or under', 'Entry 3 · OEE considering losses = 50.00% — 50% or under']);
    });
  });

  group('notification details', () {
    test('an OEE review notification carries its card details; others have none', () {
      final n = AppNotification.fromJson({
        '_id': 'n1',
        'title': 'OEE 50% or under — review needed',
        'message': 'VMC · 14B · 20/11/2026 · Entry 2 · Operator: firoz — 50% or under: Availability 34.8%',
        'type': 'oeeReview',
        'referenceId': {
          'sheet': 'vmc',
          'entry': 'e1',
          'date': '2026-11-20',
          'details': {
            'machineName': '14B',
            'slot': 2,
            'operator': 'firoz',
            'part': 'Raw 24 Pin Housing',
            'flagged': [
              {'metric': 'availability', 'label': 'Availability', 'value': 0.3478, 'kind': 'low'},
              {'metric': 'performance', 'label': 'Performance', 'value': 1.125, 'kind': 'over'},
            ],
          },
        },
      });
      final d = n.reviewDetails!;
      expect(d.who, '14B · Entry 2 · Operator: firoz · Part: Raw 24 Pin Housing');
      expect(d.flagged.map((f) => '${f.label} ${f.percent} · ${f.why}'), ['Availability 34.8% · 50% or under', 'Performance 112.5% · above 100%']);
      expect(AppNotification.fromJson({'_id': 'a', 'type': 'ticket_resolved', 'referenceId': 't1'}).reviewDetails, isNull);
      expect(AppNotification.fromJson({'_id': 'b', 'type': 'oeeReview', 'referenceId': {'sheet': 'cnc', 'entry': 'x'}}).reviewDetails, isNull);
    });
  });
}
