import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../app/navigation.dart';
import '../../app/page_access.dart';
import '../../core/api/socket_service.dart';
import '../../core/theme/app_colors.dart';
import '../../models/app_user.dart';
import '../../providers/auth_provider.dart';
import '../../providers/menu_provider.dart';
import 'support_models.dart';
import 'support_repository.dart';
import 'support_screen.dart';
import 'ticket_widgets.dart';

/// "New support tickets" pop-up — the app's TicketInboxPopup.jsx. Approvers
/// see new low-level tickets to approve, owners new tickets anywhere, Super
/// Admin the tickets that reached it; High priority first (server getInbox).
///
/// Shows once after sign-in, and again the moment a ticket notification
/// arrives with something not shown yet. "Later" only hides it until the next
/// sign-in; "Mark as seen", "Open Support" or opening a ticket stops it listing
/// those tickets.
///
/// A ticket whose raiser did not accept the fix and reopened it comes back
/// here, marked Reopened with their reason (server verifyTicket "Reject").
class TicketInboxWatcher extends StatefulWidget {
  const TicketInboxWatcher({
    super.key,
    required this.child,
    this.repo = const SupportRepository(),
  });

  final Widget child;
  final SupportRepository repo;

  @override
  State<TicketInboxWatcher> createState() => _TicketInboxWatcherState();
}

class _TicketInboxWatcherState extends State<TicketInboxWatcher> {
  /// Tickets already shown since this sign-in (the widget lives as long as it);
  /// a ticket reopened since counts as new.
  final Set<String> _shown = {};
  VoidCallback? _unsub;
  bool _started = false;
  bool _checking = false;
  bool _open = false;

  /// Starts once the signed-in person's pages are known — only for someone
  /// who can open Support at all.
  void _maybeStart(AppUser? user, MenuProvider menu) {
    if (_started || user == null || !(menu.isAdmin || menu.ready)) return;
    _started = true;
    if (!PageAccess.canOpen(user, menu, '/support')) return;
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
      final type = n is Map ? '${n['type'] ?? ''}'.toLowerCase() : '';
      if (type.contains('ticket')) _check();
    });
  }

  Future<void> _check() async {
    if (_checking || _open || !mounted) return;
    _checking = true;
    TicketInbox? inbox;
    try {
      inbox = await widget.repo.inbox();
    } catch (_) {
      // No pop-up this time.
    } finally {
      _checking = false;
    }
    if (!mounted || inbox == null || inbox.tickets.isEmpty || _open) return;
    if (inbox.tickets.every((t) => _shown.contains(t.inboxShownKey))) return;
    _shown.addAll(inbox.tickets.map((t) => t.inboxShownKey));
    _open = true;
    final pick = await showDialog<InboxPick>(
      context: context,
      builder: (_) => TicketInboxDialog(inbox: inbox!),
    );
    _open = false;
    if (!mounted || pick == null) return; // Later
    final ids = inbox.tickets.map((t) => t.id).toList();
    if (pick.ticketId == null) unawaited(_markSeen(ids));
    if (!pick.open) return;
    // Opening the ticket itself counts as seen on the server.
    if (pick.ticketId != null) SupportScreen.openRequest.value = pick.ticketId;
    AppNav.go(context, '/support');
  }

  Future<void> _markSeen(List<String> ids) async {
    try {
      await widget.repo.markInboxSeen(ids);
    } catch (_) {
      // It simply shows again next time.
    }
  }

  @override
  Widget build(BuildContext context) {
    _maybeStart(context.select<AuthProvider, AppUser?>((a) => a.user), context.watch<MenuProvider>());
    return widget.child;
  }
}

/// What the pop-up was closed with: Mark as seen (open = false), Open
/// Support, or one ticket. Dismissing it ("Later") pops null.
class InboxPick {
  const InboxPick.seen() : open = false, ticketId = null;
  const InboxPick.support() : open = true, ticketId = null;
  const InboxPick.ticket(String this.ticketId) : open = true;
  final bool open;
  final String? ticketId;
}

const _intro = {
  'superadmin': 'These tickets reached you and need an answer.',
  'approver':
      "Low-level tickets waiting for you. Close them when they're solved here, or send them to Super Admin.",
  'owner': "New tickets from your team. You're watching them.",
};

class TicketInboxDialog extends StatelessWidget {
  const TicketInboxDialog({super.key, required this.inbox});

  final TicketInbox inbox;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final size = MediaQuery.sizeOf(context);
    final phone = size.width < 600;
    final high = inbox.tickets.where((t) => t.priority == 'High').length;
    final reopened = inbox.tickets.where((t) => t.isReopened).length;
    final more = inbox.count - inbox.tickets.length;
    final tone = high > 0 || reopened > 0 ? AppColors.critical : AppColors.brand600;

    final later = OutlinedButton(
      key: const ValueKey('ticketInbox/later'),
      onPressed: () => Navigator.pop(context),
      child: const Text('Later'),
    );
    final seen = OutlinedButton(
      key: const ValueKey('ticketInbox/seen'),
      onPressed: () => Navigator.pop(context, const InboxPick.seen()),
      child: const Text('Mark as seen'),
    );
    final open = FilledButton(
      key: const ValueKey('ticketInbox/open'),
      onPressed: () => Navigator.pop(context, const InboxPick.support()),
      child: const Text('Open Support'),
    );

    return Dialog(
      key: const ValueKey('ticketInbox'),
      insetPadding: EdgeInsets.symmetric(horizontal: phone ? 16 : 40, vertical: 24),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: 560, maxHeight: size.height * 0.86),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 4, 4),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 17,
                    backgroundColor: Color.alphaBlend(tone.withValues(alpha: 0.14), s.surface),
                    child: Icon(Icons.notifications_active_outlined, size: 19, color: AppColors.readable(context, tone)),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          ticketInboxTitle(inbox.tickets, inbox.count),
                          key: const ValueKey('ticketInbox/title'),
                          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                        ),
                        if (reopened > 0)
                          _RedPill('$reopened reopened', key: const ValueKey('ticketInbox/reopened'), fontSize: 11),
                        if (high > 0)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(
                              color: Color.alphaBlend(AppColors.critical.withValues(alpha: 0.14), s.surface),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              '$high High priority',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                color: AppColors.readable(context, AppColors.critical),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: 'Later',
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.close_rounded),
                  ),
                ],
              ),
            ),
            if (_intro[inbox.level] != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: Text(_intro[inbox.level]!, style: TextStyle(fontSize: 13, color: s.onSurfaceVariant)),
              ),
            Flexible(
              child: ListView.separated(
                shrinkWrap: true,
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
                itemCount: inbox.tickets.length,
                separatorBuilder: (_, _) => const SizedBox(height: 8),
                itemBuilder: (context, i) => _InboxRow(
                  ticket: inbox.tickets[i],
                  onTap: () => Navigator.pop(context, InboxPick.ticket(inbox.tickets[i].id)),
                ),
              ),
            ),
            if (more > 0)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
                child: Text('+$more more on the Support page', style: TextStyle(fontSize: 12, color: s.onSurfaceVariant)),
              ),
            const Divider(height: 20),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
              child: phone
                  // Phone: Later + Mark as seen share a row, Open Support fills the next.
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          children: [
                            Expanded(child: later),
                            const SizedBox(width: 8),
                            Expanded(child: seen),
                          ],
                        ),
                        const SizedBox(height: 8),
                        open,
                      ],
                    )
                  // Wider: Later on the left, the other two on the right (wrapping
                  // under each other rather than overflowing at a huge text size).
                  : Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        later,
                        const SizedBox(width: 8),
                        Expanded(
                          child: Wrap(
                            alignment: WrapAlignment.end,
                            spacing: 8,
                            runSpacing: 8,
                            children: [seen, open],
                          ),
                        ),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

class _InboxRow extends StatelessWidget {
  const _InboxRow({required this.ticket, required this.onTap});

  final Ticket ticket;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final t = ticket;
    final tone = priorityTone(t.priority);
    final meta = [
      if (t.raisedByName.isNotEmpty) 'by ${t.raisedByName}',
      if (t.forwardedByName != null) 'sent on by ${t.forwardedByName}',
      if (t.createdAt != null) stamp(t.createdAt),
    ].join(' · ');
    return Material(
      color: s.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: s.outlineVariant),
      ),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        key: ValueKey('ticketInbox/row/${t.id}'),
        onTap: onTap,
        child: Container(
          decoration: BoxDecoration(border: Border(left: BorderSide(color: tone, width: 4))),
          padding: const EdgeInsets.fromLTRB(12, 8, 6, 8),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(t.ticketId, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                        PriorityPill(t.priority),
                        if (t.isReopened)
                          _RedPill(
                            'Reopened${t.reopenCount > 1 ? ' ×${t.reopenCount}' : ''}',
                            key: ValueKey('ticketInbox/reopened/${t.id}'),
                            icon: Icons.replay_rounded,
                          ),
                        if (t.status != 'Pending')
                          Text(t.status, style: TextStyle(fontSize: 11.5, color: s.onSurfaceVariant)),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      t.subject,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, height: 1.25),
                    ),
                    if (meta.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(meta, style: TextStyle(fontSize: 12, color: s.onSurfaceVariant)),
                    ],
                    if (t.isReopened) ...[
                      const SizedBox(height: 2),
                      Text(
                        [t.reopenedLine, if (t.reopenedAt != null) 'reopened ${stamp(t.reopenedAt)}'].join(' · '),
                        key: ValueKey('ticketInbox/reopenedLine/${t.id}'),
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.readable(context, AppColors.critical)),
                      ),
                    ],
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: s.onSurfaceVariant),
            ],
          ),
        ),
      ),
    );
  }
}

/// A small red pill: "N reopened" in the title, "Reopened" on a row.
class _RedPill extends StatelessWidget {
  const _RedPill(this.text, {super.key, this.icon, this.fontSize = 10.5});

  final String text;
  final IconData? icon;
  final double fontSize;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final fg = AppColors.readable(context, AppColors.critical);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: Color.alphaBlend(AppColors.critical.withValues(alpha: 0.14), s.surface),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[Icon(icon, size: fontSize + 2, color: fg), const SizedBox(width: 3)],
          Flexible(child: Text(text, style: TextStyle(fontSize: fontSize, fontWeight: FontWeight.w700, color: fg))),
        ],
      ),
    );
  }
}
