import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../app/navigation.dart';
import '../../core/api/api_client.dart';
import '../../core/api/endpoints.dart';
import '../../core/api/socket_service.dart';
import '../../core/theme/app_colors.dart';
import '../../core/utils/formatters.dart';
import '../../models/app_user.dart';
import '../../providers/auth_provider.dart';
import 'notification_model.dart';
import 'notification_widgets.dart';

/// The OEE Review "approval pending" reminders (server jobs/reviewReminders.js —
/// 4 h after an entry goes to review, then 8 h and 12 h later) shown FULL
/// SCREEN after sign-in, not only on the bell (the user's rule, 2026-12-23) —
/// the app's Components/Common/ReviewReminderPopup.jsx. Lists every entry this
/// approver was reminded about that is still waiting, at its newest reminder
/// (server GET /oee-review/reminders).
///
/// Shows once after sign-in, and again the moment a new reminder arrives.
/// "Later" hides it until the next sign-in; approving, rejecting or editing the
/// entry on OEE Review takes it off.

/// One listed reminder.
class ReviewReminder {
  const ReviewReminder({
    required this.id,
    required this.sheetLabel,
    required this.reminder,
    required this.of,
    required this.date,
    this.details,
    this.waitingSince,
    this.remindedAt,
  });

  final String id;
  final String sheetLabel;
  final int reminder;
  final int of;
  final String date;
  final ReviewDetails? details;
  final DateTime? waitingSince;
  final DateTime? remindedAt;

  bool get isLast => reminder >= of;

  factory ReviewReminder.fromJson(Map<String, dynamic> j) {
    int count(Object? v, int fallback) => v is num ? v.toInt() : int.tryParse('${v ?? ''}') ?? fallback;
    // The same details card as the bell's "review needed" notification.
    final details = AppNotification.fromJson({
      '_id': '${j['_id'] ?? ''}',
      'type': 'oeeReview',
      'referenceId': {'details': j['details']},
    }).reviewDetails;
    return ReviewReminder(
      id: '${j['_id'] ?? ''}',
      sheetLabel: '${j['sheetLabel'] ?? j['sheet'] ?? ''}',
      reminder: count(j['reminder'], 1),
      of: count(j['of'], 3),
      date: '${j['date'] ?? ''}',
      details: details,
      waitingSince: Fmt.parse(j['waitingSince']),
      remindedAt: Fmt.parse(j['remindedAt']),
    );
  }
}

/// Web reviewNotice.js remindersHeadline.
String remindersHeadline(int count) =>
    count == 1 ? '1 entry is waiting for your OEE Review approval' : '$count entries are waiting for your OEE Review approval';

/// Web reviewNotice.js REMINDERS_INTRO.
const String remindersIntro =
    'Approve, reject or edit them on OEE Review. Until then they are not counted in the daily and weekly totals, or in the summary mails.';

/// Web reviewNotice.js lastRemindersText: how many had their last reminder.
String lastRemindersText(List<ReviewReminder> rows) {
  final last = rows.where((r) => r.isLast).length;
  if (last == 0) return '';
  return last == 1 ? '1 has had its last reminder.' : '$last have had their last reminder.';
}

class ReviewRemindersRepository {
  const ReviewRemindersRepository();

  Future<List<ReviewReminder>> mine() async {
    final res = await Api.get(Endpoints.oeeReviewReminders);
    return asList(res).map(ReviewReminder.fromJson).toList();
  }
}

/// Wraps the signed-in app and raises [ReviewRemindersScreen] when a reminder
/// not shown since this sign-in is listed.
class ReviewReminderWatcher extends StatefulWidget {
  const ReviewReminderWatcher({super.key, required this.child, this.repo = const ReviewRemindersRepository()});

  final Widget child;
  final ReviewRemindersRepository repo;

  @override
  State<ReviewReminderWatcher> createState() => _ReviewReminderWatcherState();
}

class _ReviewReminderWatcherState extends State<ReviewReminderWatcher> {
  /// Reminders already shown since this sign-in (the widget lives as long as it).
  final Set<String> _shown = {};
  VoidCallback? _unsub;
  bool _started = false;
  bool _checking = false;
  bool _open = false;

  void _maybeStart(AppUser? user) {
    if (_started || user == null) return;
    _started = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      SocketService.instance.connected.addListener(_bind);
      _bind();
      _check();
    });
  }

  @override
  void dispose() {
    SocketService.instance.connected.removeListener(_bind);
    _unsub?.call();
    super.dispose();
  }

  void _bind() {
    _unsub?.call();
    _unsub = SocketService.instance.on('new_notification', (n) {
      if (n is! Map) return;
      if ('${n['type'] ?? ''}' == 'oeeReview' && RegExp(r'^Reminder \d').hasMatch('${n['title'] ?? ''}')) _check();
    });
  }

  Future<void> _check() async {
    if (_checking || _open || !mounted) return;
    _checking = true;
    List<ReviewReminder>? list;
    try {
      list = await widget.repo.mine();
    } catch (_) {
      // No pop-up this time.
    } finally {
      _checking = false;
    }
    if (!mounted || list == null || list.isEmpty || _open) return;
    if (list.every((r) => _shown.contains(r.id))) return;
    _shown.addAll(list.map((r) => r.id));
    _open = true;
    final openNotifications = await Navigator.of(context, rootNavigator: true).push<bool>(
      MaterialPageRoute(fullscreenDialog: true, builder: (_) => ReviewRemindersScreen(reminders: list!)),
    );
    _open = false;
    if (!mounted || openNotifications != true) return;
    AppNav.go(context, '/notifications');
  }

  @override
  Widget build(BuildContext context) {
    _maybeStart(context.select<AuthProvider, AppUser?>((a) => a.user));
    return widget.child;
  }
}

/// The full-screen list. Pops true for "Open notifications", null for "Later".
class ReviewRemindersScreen extends StatelessWidget {
  const ReviewRemindersScreen({super.key, required this.reminders});

  final List<ReviewReminder> reminders;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final dark = s.brightness == Brightness.dark;
    final phone = MediaQuery.sizeOf(context).width < 600;
    final last = lastRemindersText(reminders);
    final amber = AppColors.readable(context, AppColors.warn);
    final later = OutlinedButton(
      key: const ValueKey('reviewReminders/later'),
      onPressed: () => Navigator.pop(context),
      child: const Text('Later'),
    );
    final open = FilledButton(
      key: const ValueKey('reviewReminders/open'),
      onPressed: () => Navigator.pop(context, true),
      child: const Text('Open notifications'),
    );
    return Scaffold(
      key: const ValueKey('reviewReminders'),
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: const Text('OEE Review approval pending'),
        actions: [
          IconButton(tooltip: 'Later', onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close_rounded)),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 820),
                  child: ListView(
                    padding: EdgeInsets.fromLTRB(phone ? 14 : 24, 16, phone ? 14 : 24, 16),
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          CircleAvatar(
                            radius: 22,
                            backgroundColor: AppColors.warn.withValues(alpha: dark ? 0.2 : 0.14),
                            child: Icon(Icons.notifications_active_outlined, color: amber),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  remindersHeadline(reminders.length),
                                  key: const ValueKey('reviewReminders/title'),
                                  style: TextStyle(fontSize: phone ? 17 : 20, fontWeight: FontWeight.w700, height: 1.3),
                                ),
                                const SizedBox(height: 4),
                                Text(remindersIntro, style: TextStyle(fontSize: 13.5, height: 1.4, color: s.onSurfaceVariant)),
                                if (last.isNotEmpty)
                                  Padding(
                                    padding: const EdgeInsets.only(top: 4),
                                    child: Text(
                                      last,
                                      style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: AppColors.readable(context, AppColors.critical)),
                                    ),
                                  ),
                                Padding(
                                  padding: const EdgeInsets.only(top: 4),
                                  child: Text(
                                    'OEE Review is on the website; these reminders are also in Notifications.',
                                    style: TextStyle(fontSize: 12.5, color: s.onSurfaceVariant),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 14),
                      for (final r in reminders) ...[
                        _ReminderRow(reminder: r),
                        const SizedBox(height: 8),
                      ],
                    ],
                  ),
                ),
              ),
            ),
            const Divider(height: 1),
            Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 820),
                child: Padding(
                  padding: EdgeInsets.fromLTRB(phone ? 14 : 24, 10, phone ? 14 : 24, 12),
                  child: Row(
                    children: phone
                        ? [Expanded(child: later), const SizedBox(width: 8), Expanded(child: open)]
                        : [later, const Spacer(), open],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ReminderRow extends StatelessWidget {
  const _ReminderRow({required this.reminder});

  final ReviewReminder reminder;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final dark = s.brightness == Brightness.dark;
    final r = reminder;
    final tone = r.isLast ? AppColors.critical : AppColors.warn;
    final day = Fmt.date(r.date, empty: '');
    return Container(
      key: ValueKey('reviewReminders/row/${r.id}'),
      decoration: BoxDecoration(
        color: s.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: s.outlineVariant),
      ),
      clipBehavior: Clip.antiAlias,
      child: Container(
        decoration: BoxDecoration(border: Border(left: BorderSide(color: tone, width: 4))),
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 8,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(
                    color: tone.withValues(alpha: dark ? 0.22 : 0.14),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    'Reminder ${r.reminder} of ${r.of}',
                    style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.readable(context, tone)),
                  ),
                ),
                Text(r.sheetLabel, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                if (day.isNotEmpty) Text(day, style: TextStyle(fontSize: 12.5, color: s.onSurfaceVariant)),
              ],
            ),
            if (r.details != null) ReviewDetailsCard(details: r.details!),
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                [
                  if (r.waitingSince != null) 'Waiting since ${Fmt.dateTime(r.waitingSince)}',
                  if (r.remindedAt != null) 'reminded ${Fmt.dateTime(r.remindedAt)}',
                ].join(' · '),
                style: TextStyle(fontSize: 12, color: s.onSurfaceVariant),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
