// Support tickets by Ticket level (Manage Role): low-level tickets wait for
// the approvers (high level), who close them or send them to Super Admin;
// owners watch every ticket; Super Admin sees what's waiting for it first; a
// pop-up lists new tickets after sign-in. Same rules as the web and server.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/support/support_models.dart';
import 'package:indo/features/support/support_repository.dart';
import 'package:indo/features/support/support_screen.dart';
import 'package:indo/features/support/ticket_inbox.dart';
import 'package:indo/features/support/ticket_widgets.dart';
import 'package:indo/models/menu_models.dart';

import 'fake_api.dart';

const _list = '/api/v1/tickets';
const _perms = PagePerms(view: true, create: true);

String _ago(int minutes) => DateTime.now().subtract(Duration(minutes: minutes)).toUtc().toIso8601String();

Map<String, dynamic> _ticket(
  String id, {
  String subject = 'Printer jammed',
  String status = 'Pending',
  String tier = 'agent',
  String by = 'u7',
  String byName = 'Anil',
  String priority = 'Medium',
  int updated = 10,
  String? forwardedBy,
}) =>
    {
      '_id': id,
      'ticketId': 'TKT-${2000 + id.codeUnitAt(0)}',
      'subject': subject,
      'description': '$subject — details',
      'status': status,
      'priority': priority,
      'platform': 'Web',
      'tier': tier,
      'raisedById': by,
      'raisedByName': byName,
      'forwardedByName': ?forwardedBy,
      'attachments': <String>[],
      'createdAt': _ago(60),
      'updatedAt': _ago(updated),
      'messages': [
        {'_id': 'm1', 'senderId': by, 'senderName': byName, 'message': '$subject — details', 'isRead': false, 'createdAt': _ago(60)},
      ],
    };

final _operator = testUser(superAdmin: false, extra: {'_id': 'u1'});

/// A ticket server that answers with a Ticket level and remembers changes.
void _serve(FakeApi api, List<Map<String, dynamic>> tickets, {String? level}) {
  api.on('GET', _list, (_) => {
        'isOk': true,
        'level': ?level,
        'data': tickets.map((t) => {...t}..remove('messages')).toList(),
      });
  for (final t in tickets) {
    final id = t['_id'] as String;
    api.on('GET', '$_list/$id', (_) => {'isOk': true, 'data': t});
    api.on('PATCH', '$_list/$id/read', (_) => {'isOk': true, 'updated': false});
    api.on('POST', '$_list/$id/close', (_) {
      t['status'] = 'Closed';
      return {'isOk': true, 'data': t};
    });
  }
}

void main() {
  group('rules', () {
    Ticket t(Map<String, dynamic> j) => Ticket.fromJson(j);
    const approver = TicketAccess(myId: 'u1', level: 'approver');
    const owner = TicketAccess(myId: 'u1', level: 'owner');
    const admin = TicketAccess(myId: 'root', level: 'superadmin');
    const low = TicketAccess(myId: 'u1', level: 'low');

    test('approvers handle low-level tickets; Super Admin what reached it; owners only watch', () {
      final lowTicket = t(_ticket('a'));
      final withAdmin = t(_ticket('a', tier: 'admin'));
      expect(approver.canClose(lowTicket), isTrue);
      expect(approver.canForward(lowTicket), isTrue);
      expect(approver.canClose(withAdmin), isFalse);
      expect(admin.canClose(withAdmin), isTrue);
      expect(admin.canForward(withAdmin), isFalse);
      expect(low.canClose(t(_ticket('a', by: 'u1'))), isFalse);

      expect(owner.watching(lowTicket), isTrue);
      expect(owner.canReply(lowTicket), isFalse);
      expect(owner.canClose(lowTicket), isFalse);
      expect(owner.canForward(lowTicket), isFalse);
      expect(owner.watching(t(_ticket('a', by: 'u1'))), isFalse); // their own ticket
      expect(owner.seesOthers, isTrue);
      expect(low.seesOthers, isFalse);
      expect(admin.canCreate, isFalse);
      expect(owner.label, 'Owner');
      expect(approver.label, 'High level (approver)');
    });

    test("waiting on me first, High on top; where a ticket stands", () {
      final rows = [
        t(_ticket('a', subject: 'newest, not mine', tier: 'admin', updated: 1)),
        t(_ticket('b', subject: 'mine low', priority: 'Low', updated: 5)),
        t(_ticket('c', subject: 'mine high', priority: 'High', updated: 50)),
      ];
      expect(sortTickets(rows, approver).map((x) => x.subject), ['mine high', 'mine low', 'newest, not mine']);
      expect(ticketPlace(rows[0]), 'With Super Admin');
      expect(ticketPlace(rows[1]), 'With approvers');
      expect(ticketPlace(t(_ticket('a', status: 'Closed'))), 'Closed');
    });
  });

  group('screen', () {
    testWidgets('owner: sees everyone, eye on watched tickets, no reply box or actions', (tester) async {
      final api = FakeApi.install();
      _serve(api, [_ticket('a', subject: 'Login fails', status: 'In Progress')], level: 'owner');
      await pumpScreen(tester, const SupportScreen(), user: _operator, perms: _perms);

      expect(find.byKey(const ValueKey('support/level')), findsOneWidget);
      expect(find.text('Owner'), findsOneWidget);
      expect(find.byType(WatchingTag), findsOneWidget);
      expect(find.text('Raised by me'), findsOneWidget);
      expect(find.textContaining('With approvers'), findsOneWidget);

      await tester.tap(find.text('Login fails'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ticket/watching')), findsOneWidget);
      expect(find.textContaining("You're watching this ticket. Anil"), findsOneWidget);
      expect(find.byTooltip('Send'), findsNothing);
      expect(find.text('Close ticket'), findsNothing);
      expect(find.text('Send to Super Admin'), findsNothing);
      expect(find.text('Start progress'), findsNothing);
    });

    testWidgets('approver closes a ticket solved internally, with a note', (tester) async {
      final api = FakeApi.install();
      _serve(api, [_ticket('a', subject: 'Password reset')], level: 'approver');
      await pumpScreen(tester, const SupportScreen(), user: _operator, perms: _perms);
      expect(find.byType(NeedsYouTag), findsOneWidget);
      expect(find.text('1 waiting for you'), findsOneWidget);

      await tester.tap(find.text('Password reset'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ticket/close')));
      await tester.pumpAndSettle();
      expect(find.text('Close this ticket?'), findsOneWidget);
      expect(find.textContaining("It won't go to Super Admin"), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('ticket/closeNote')), 'Reset it from the Employee page');
      await tester.tap(find.byKey(const ValueKey('ticket/closeConfirm')));
      await tester.pumpAndSettle();

      expect(api.called('POST', '$_list/a/close').single.body, {'note': 'Reset it from the Employee page'});
      expect(find.text('This ticket is closed.'), findsOneWidget);
      expect(find.byKey(const ValueKey('ticket/close')), findsNothing);
    });

    testWidgets('Super Admin: waiting chip with High count; waiting tickets listed first', (tester) async {
      final api = FakeApi.install();
      _serve(api, [
        _ticket('a', subject: 'Answered, waiting on raiser', tier: 'admin', status: 'Confirmation', updated: 1),
        _ticket('b', subject: 'Old but urgent', tier: 'admin', priority: 'High', updated: 300),
      ]);
      await pumpScreen(tester, const SupportScreen(), perms: _perms); // SuperAdmin
      expect(find.text('Super Admin'), findsOneWidget);
      expect(find.text('1 waiting for you · 1 High'), findsOneWidget);
      expect(
        tester.getTopLeft(find.text('Old but urgent')).dy,
        lessThan(tester.getTopLeft(find.text('Answered, waiting on raiser')).dy),
      );
    });
  });

  group('new tickets pop-up', () {
    void inbox(FakeApi api, List<Map<String, dynamic>> tickets, {String level = 'superadmin'}) {
      api.on('GET', '$_list/inbox', (_) => {'isOk': true, 'level': level, 'count': tickets.length, 'data': tickets});
      api.on('POST', '$_list/inbox/seen', (_) => {'isOk': true, 'updated': tickets.length});
    }

    const home = TicketInboxWatcher(child: Scaffold(body: Center(child: Text('Home page'))));

    testWidgets('shows after sign-in, High first; Mark as seen tells the server', (tester) async {
      final api = FakeApi.install();
      inbox(api, [
        _ticket('h', subject: 'Printer on fire', priority: 'High', tier: 'admin', forwardedBy: 'Falguna'),
        _ticket('m', subject: 'Password reset', tier: 'admin'),
      ]);
      await pumpScreen(tester, home, perms: _perms);

      expect(find.byKey(const ValueKey('ticketInbox')), findsOneWidget);
      expect(find.text('2 new support tickets'), findsOneWidget);
      expect(find.text('1 High priority'), findsOneWidget);
      expect(find.text('These tickets reached you and need an answer.'), findsOneWidget);
      expect(find.textContaining('sent on by Falguna'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('ticketInbox/seen')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ticketInbox')), findsNothing);
      expect(api.called('POST', '$_list/inbox/seen').single.body, {'ids': ['h', 'm']});
    });

    testWidgets('Later just hides it; nothing is marked seen', (tester) async {
      final api = FakeApi.install();
      inbox(api, [_ticket('m', subject: 'Password reset')], level: 'approver');
      // An operator whose role can open Support (Manage Role › View).
      await pumpScreen(tester, home, user: _operator, perms: _perms, menus: [
        MenuGroup(groupId: 'g2', groupName: 'Support', isLink: true, url: '/hqepl/support'),
      ], roles: const [
        {'menuGroupId': 'g2', 'view': true, 'create': true},
      ]);
      expect(find.text('1 new support ticket'), findsOneWidget);
      expect(find.textContaining('Low-level tickets waiting for you'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('ticketInbox/later')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ticketInbox')), findsNothing);
      expect(api.called('POST', '$_list/inbox/seen'), isEmpty);
    });

    testWidgets('no Support page in Manage Role: never asks', (tester) async {
      final api = FakeApi.install();
      inbox(api, [_ticket('m', subject: 'Password reset')], level: 'approver');
      await pumpScreen(tester, home, user: _operator, perms: _perms);
      expect(find.byKey(const ValueKey('ticketInbox')), findsNothing);
      expect(api.called('GET', '$_list/inbox'), isEmpty);
    });

    testWidgets('nothing new: no pop-up', (tester) async {
      final api = FakeApi.install();
      inbox(api, []);
      await pumpScreen(tester, home, perms: _perms);
      expect(find.byKey(const ValueKey('ticketInbox')), findsNothing);
      expect(find.text('Home page'), findsOneWidget);
    });

    testWidgets('tapping a ticket asks Support to open it', (tester) async {
      final api = FakeApi.install();
      inbox(api, [_ticket('h', subject: 'Printer on fire', priority: 'High', tier: 'admin')]);
      await pumpScreen(tester, home, perms: _perms);
      await tester.tap(find.byKey(const ValueKey('ticketInbox/row/h')));
      await tester.pump();
      expect(SupportScreen.openRequest.value, 'h');
      expect(api.called('POST', '$_list/inbox/seen'), isEmpty); // opening it marks it seen on the server
      SupportScreen.openRequest.value = null;
      await tester.pumpAndSettle();
    });

    Map<String, dynamic> reopened(String id, {String reason = 'Still jams on A3', int count = 1, String at = '2026-12-23T10:00:00.000Z'}) => {
          ..._ticket(id, subject: 'Printer jammed again', status: 'In Progress', tier: 'admin'),
          'reopenedAt': at,
          'reopenedByName': 'Anil',
          'reopenReason': reason,
          'reopenCount': count,
        };

    testWidgets('a ticket the raiser reopened (did not accept the fix) pops up again, marked Reopened', (tester) async {
      final api = FakeApi.install();
      inbox(api, [reopened('r', count: 2)]);
      await pumpScreen(tester, home, perms: _perms);

      expect(find.byKey(const ValueKey('ticketInbox')), findsOneWidget);
      expect(find.text('1 support ticket reopened'), findsOneWidget);
      expect(find.text('1 reopened'), findsOneWidget);
      expect(find.text('Reopened ×2'), findsOneWidget);
      expect(find.textContaining('Anil did not accept the fix: "Still jams on A3" · reopened'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('ticketInbox/later')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ticketInbox')), findsNothing);
    });

    testWidgets('new and reopened together: the title counts both, the chip says how many reopened', (tester) async {
      final api = FakeApi.install();
      inbox(api, [_ticket('n', subject: 'Password reset', tier: 'admin'), reopened('r', reason: '')]);
      await pumpScreen(tester, home, perms: _perms);
      expect(find.text('2 new support tickets'), findsOneWidget);
      expect(find.text('1 reopened'), findsOneWidget);
      expect(find.text('Reopened'), findsOneWidget);
      expect(find.textContaining('Anil did not accept the fix · reopened'), findsOneWidget);
      expect(find.byKey(const ValueKey('ticketInbox/reopenedLine/n')), findsNothing);
    });

    test('reopened again counts as new for the pop-up; the title only says "reopened" when all are', () {
      final first = Ticket.fromJson(reopened('r'));
      final again = Ticket.fromJson(reopened('r', at: '2026-12-24T09:00:00.000Z'));
      final fresh = Ticket.fromJson(_ticket('n'));
      expect(fresh.isReopened, isFalse);
      expect(fresh.inboxShownKey, 'n');
      expect(fresh.reopenedLine, '');
      expect(first.inboxShownKey, 'r@2026-12-23T10:00:00.000Z');
      expect(again.inboxShownKey, isNot(first.inboxShownKey));
      expect(first.reopenCount, 1);
      expect(first.copyWith(messages: const []).reopenReason, 'Still jams on A3');
      expect(ticketInboxTitle([first], 1), '1 support ticket reopened');
      expect(ticketInboxTitle([first, again], 2), '2 support tickets reopened');
      expect(ticketInboxTitle([first], 3), '3 new support tickets');
      expect(ticketInboxTitle([fresh, first], 2), '2 new support tickets');
    });

    for (final (name, size, dark, scale) in [
      ('phone', const Size(360, 640), false, 1.6),
      ('phone dark', const Size(390, 844), true, 1.0),
      ('tablet', const Size(1024, 768), false, 1.0),
    ]) {
      testWidgets('reopened tickets lay out on $name without overflow', (tester) async {
        final api = FakeApi.install();
        inbox(api, [
          for (var i = 0; i < 4; i++)
            reopened('r$i', reason: 'It is still not working after the last fix, the screen goes blank number $i', count: i + 1),
        ]);
        await pumpScreen(tester, home, perms: _perms, size: size, dark: dark, textScale: scale);
        expect(find.byKey(const ValueKey('ticketInbox')), findsOneWidget);
        expect(find.text('4 support tickets reopened'), findsOneWidget);
        expect(tester.takeException(), isNull);
      });
    }

    for (final (name, size, dark, scale) in [
      ('phone', const Size(360, 640), false, 1.6),
      ('phone dark', const Size(390, 844), true, 1.0),
      ('tablet', const Size(1024, 768), false, 1.0),
    ]) {
      testWidgets('lays out on $name without overflow', (tester) async {
        final api = FakeApi.install();
        inbox(api, [
          for (var i = 0; i < 6; i++)
            _ticket('t$i', subject: 'A long support ticket subject number $i that wraps', priority: i == 0 ? 'High' : 'Medium', tier: 'admin'),
        ]);
        await pumpScreen(tester, home, perms: _perms, size: size, dark: dark, textScale: scale);
        expect(find.byKey(const ValueKey('ticketInbox')), findsOneWidget);
        expect(tester.takeException(), isNull);
        final later = tester.getRect(find.byKey(const ValueKey('ticketInbox/later')));
        final seen = tester.getRect(find.byKey(const ValueKey('ticketInbox/seen')));
        final open = tester.getRect(find.byKey(const ValueKey('ticketInbox/open')));
        expect(seen.center.dy, closeTo(later.center.dy, 1)); // Later + Mark as seen share a row
        if (size.width < 600) {
          expect(open.top, greaterThan(later.bottom - 1)); // Open Support on its own row
          expect(open.width, greaterThan(seen.width)); // full width
        } else {
          expect(later.left, lessThan(seen.left)); // Later on the left, the rest on the right
          expect(open.right, greaterThan(seen.left));
        }
      });
    }
  });

  test('the list call carries the Ticket level', () async {
    final api = FakeApi.install();
    _serve(api, [_ticket('a')], level: 'approver');
    final res = await const SupportRepository().list();
    expect(res.level, 'approver');
    expect(res.tickets.single.id, 'a');
  });
}
