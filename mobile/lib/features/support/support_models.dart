import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';
import '../../core/utils/formatters.dart';

/// Values the server enforces (models/Ticket.js). There is no "category" or
/// "assignee" on a ticket: work is routed by `tier` (agent queue vs SuperAdmin).
const kTicketStatuses = [
  'Pending',
  'In Progress',
  'Confirmation',
  'Resolved',
  'Closed',
];
const kTicketPriorities = ['Low', 'Medium', 'High'];
const kTicketPlatforms = ['Web', 'App'];

/// upload.middleware.js: 5 files per message, 5 MB each.
const kMaxAttachments = 5;
const kMaxAttachmentBytes = 5 * 1024 * 1024;

const _violet = Color(0xFF6D28D9);
const _pink = Color(0xFFBE185D);

Color statusTone(String s) => switch (s) {
  'In Progress' => AppColors.warn,
  'Confirmation' => _pink,
  'Resolved' => _violet,
  'Closed' => AppColors.ok,
  _ => AppColors.brand600,
};

Color priorityTone(String p) => switch (p) {
  'High' => AppColors.critical,
  'Medium' => AppColors.warn,
  _ => AppColors.slate500,
};

Color platformTone(String p) => p == 'App' ? _violet : AppColors.brand600;

String _s(dynamic v, [String fallback = '']) {
  if (v == null) return fallback;
  final t = v.toString();
  return t.isEmpty ? fallback : t;
}

/// A Mongo ref arrives as an id string, a populated object, or null.
String _ref(dynamic v) {
  if (v is Map) return _s(v['_id'] ?? v['id'] ?? v[r'$oid']);
  return _s(v);
}

/// A name that may be a plain string or a populated person object.
String _name(dynamic v) {
  if (v is Map) return _s(v['name'] ?? v['employeeName'] ?? v['username']);
  return _s(v);
}

List<String> _urls(dynamic v) => v is List
    ? v.map((e) => (e is Map ? (e['url'] ?? e['path']) : e)?.toString() ?? '').where((e) => e.isNotEmpty).toList()
    : const [];

final _imageExt = RegExp(r'\.(jpe?g|png|gif|webp)', caseSensitive: false);
bool isImageUrl(String url) => _imageExt.hasMatch(url);

/// One chat message. System messages ("Started working on this ticket.") are
/// centred notes, not bubbles.
class TicketMessage {
  const TicketMessage({
    required this.id,
    required this.senderId,
    required this.senderName,
    required this.message,
    this.attachments = const [],
    this.isRead = false,
    this.isSystem = false,
    this.createdAt,
  });

  final String id;
  final String senderId;
  final String senderName;
  final String message;
  final List<String> attachments;
  final bool isRead;
  final bool isSystem;
  final DateTime? createdAt;

  factory TicketMessage.fromJson(dynamic j) {
    final m = j is Map ? j : const {};
    return TicketMessage(
      id: _ref(m['_id']),
      senderId: _ref(m['senderId']),
      senderName: _name(m['senderName']),
      message: _s(m['message']),
      attachments: _urls(m['attachments']),
      isRead: m['isRead'] == true,
      isSystem: m['isSystem'] == true,
      createdAt: Fmt.parse(m['createdAt']),
    );
  }

  TicketMessage copyWith({bool? isRead}) => TicketMessage(
    id: id,
    senderId: senderId,
    senderName: senderName,
    message: message,
    attachments: attachments,
    isRead: isRead ?? this.isRead,
    isSystem: isSystem,
    createdAt: createdAt,
  );
}

class Ticket {
  const Ticket({
    required this.id,
    required this.ticketId,
    required this.subject,
    required this.description,
    required this.status,
    required this.priority,
    required this.platform,
    required this.tier,
    required this.raisedById,
    required this.raisedByName,
    this.forwardedByName,
    this.attachments = const [],
    this.messages = const [],
    this.hasUnread = false,
    this.createdAt,
    this.updatedAt,
    this.reopenedAt,
    this.reopenedByName,
    this.reopenReason = '',
    this.reopenCount = 0,
  });

  final String id; // Mongo _id (used in URLs)
  final String ticketId; // "TKT-1001"
  final String subject;
  final String description;
  final String status;
  final String priority;
  final String platform;
  final String tier; // agent | admin
  final String raisedById;
  final String raisedByName;
  final String? forwardedByName;
  final List<String> attachments;
  final List<TicketMessage> messages;
  final bool hasUnread;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  /// The raiser did not accept the fix and reopened it (server verifyTicket
  /// "Reject"): when, who, why and how many times. The people handling it see
  /// it again in their pop-up, marked Reopened.
  final DateTime? reopenedAt;
  final String? reopenedByName;
  final String reopenReason;
  final int reopenCount;

  bool get isReopened => reopenedAt != null;

  /// Web ticketAccess.js reopenedLine.
  String get reopenedLine {
    if (!isReopened) return '';
    final who = (reopenedByName ?? '').isNotEmpty ? reopenedByName! : (raisedByName.isNotEmpty ? raisedByName : 'The raiser');
    return '$who did not accept the fix${reopenReason.isNotEmpty ? ': "$reopenReason"' : ''}';
  }

  /// The pop-up's "already shown" key: reopened again counts as new, so it
  /// shows again in the same sign-in (web ticketAccess.js inboxShownKey).
  String get inboxShownKey => reopenedAt == null ? id : '$id@${reopenedAt!.toUtc().toIso8601String()}';

  /// Never throws: a malformed row still renders.
  factory Ticket.fromJson(dynamic j) {
    final m = j is Map ? j : const {};
    final msgs = m['messages'];
    return Ticket(
      id: _ref(m['_id'] ?? m['id']),
      ticketId: _s(m['ticketId'], '—'),
      subject: _s(m['subject'], '(no subject)'),
      description: _s(m['description']),
      status: _s(m['status'], 'Pending'),
      priority: _s(m['priority'], 'Medium'),
      platform: _s(m['platform'], 'Web'),
      tier: _s(m['tier'], 'agent'),
      raisedById: _ref(m['raisedById']),
      raisedByName: _name(m['raisedByName']),
      forwardedByName: m['forwardedByName'] == null
          ? null
          : _name(m['forwardedByName']),
      attachments: _urls(m['attachments']),
      messages: msgs is List ? msgs.map(TicketMessage.fromJson).toList() : const [],
      hasUnread: m['hasUnread'] == true || m['hasUnread'] == 'true',
      createdAt: Fmt.parse(m['createdAt']),
      updatedAt: Fmt.parse(m['updatedAt']) ?? Fmt.parse(m['createdAt']),
      reopenedAt: Fmt.parse(m['reopenedAt']),
      reopenedByName: m['reopenedByName'] == null ? null : _name(m['reopenedByName']),
      reopenReason: _s(m['reopenReason']),
      reopenCount: m['reopenCount'] is num ? (m['reopenCount'] as num).toInt() : int.tryParse('${m['reopenCount'] ?? ''}') ?? 0,
    );
  }

  Ticket copyWith({List<TicketMessage>? messages}) => Ticket(
    id: id,
    ticketId: ticketId,
    subject: subject,
    description: description,
    status: status,
    priority: priority,
    platform: platform,
    tier: tier,
    raisedById: raisedById,
    raisedByName: raisedByName,
    forwardedByName: forwardedByName,
    attachments: attachments,
    messages: messages ?? this.messages,
    hasUnread: hasUnread,
    createdAt: createdAt,
    updatedAt: updatedAt,
    reopenedAt: reopenedAt,
    reopenedByName: reopenedByName,
    reopenReason: reopenReason,
    reopenCount: reopenCount,
  );

  /// Same search fields as the web page.
  bool matches(String q) {
    if (q.isEmpty) return true;
    return [
      ticketId,
      subject,
      raisedByName,
      priority,
      status,
      platform,
      forwardedByName,
    ].whereType<String>().any((v) => v.toLowerCase().contains(q));
  }
}

/// The "tickets for you" pop-up's title — web ticketAccess.js inboxTitle:
/// "reopened" only when every ticket (all of them listed) was reopened.
String ticketInboxTitle(List<Ticket> rows, int count) {
  final n = count > rows.length ? count : rows.length;
  final reopened = rows.where((t) => t.isReopened).length;
  if (reopened > 0 && reopened == rows.length && n == rows.length) {
    return n == 1 ? '1 support ticket reopened' : '$n support tickets reopened';
  }
  return n == 1 ? '1 new support ticket' : '$n new support tickets';
}

/// Ticket levels, picked per role in Manage Role › "Ticket level" (server
/// utils/supportLevel.js). The level comes back with the ticket list.
const kTicketLevelLabels = {
  'low': 'Low level',
  'approver': 'High level (approver)',
  'owner': 'Owner',
  'superadmin': 'Super Admin',
};

/// Who may do what on a ticket — the same rules as Support.jsx
/// (utils/ticketAccess.js) and the server, so the UI never offers an action
/// the server refuses.
///
///  * low: raises tickets; they wait for the approvers.
///  * approver ("high level"): handles `tier == agent` (low-level) tickets —
///    starts, closes when solved internally, or sends them to Super Admin.
///  * owner: watches every ticket; acts only on their own.
///  * superadmin: handles `tier == admin` tickets (everything that reached it).
///  * Only the person who raised a ticket can accept / reject the fix, and can
///    delete it (only while it is still Pending).
class TicketAccess {
  const TicketAccess({required this.myId, required this.level});

  final String myId;
  final String level;

  bool get isAdmin => level == 'superadmin';
  bool get isApprover => level == 'approver';
  bool get isOwner => level == 'owner';

  /// Everyone but a low-level person sees other people's tickets.
  bool get seesOthers => isAdmin || isApprover || isOwner;
  String get label => kTicketLevelLabels[level] ?? kTicketLevelLabels['low']!;

  bool isCreator(Ticket t) => t.raisedById == myId;

  bool canHandle(Ticket t) =>
      (isAdmin && t.tier == 'admin') || (isApprover && t.tier == 'agent');

  /// An owner looking at someone else's ticket: reads, never replies or acts.
  bool watching(Ticket t) => isOwner && !isCreator(t);
  bool canStart(Ticket t) => canHandle(t) && t.status == 'Pending';
  bool canAskConfirmation(Ticket t) =>
      canHandle(t) && t.status == 'In Progress';
  bool canClose(Ticket t) => canHandle(t) && t.status != 'Closed';
  bool canForward(Ticket t) =>
      isApprover && t.tier == 'agent' && t.status != 'Closed';
  bool canDelete(Ticket t) => t.status == 'Pending' && isCreator(t);
  bool needsMyVerification(Ticket t) =>
      t.status == 'Confirmation' && isCreator(t);
  bool canReply(Ticket t) =>
      t.status != 'Closed' && !needsMyVerification(t) && !watching(t);

  /// Waiting on me: a ticket I handle that isn't solved yet, or my own ticket
  /// asking me to confirm the fix.
  bool needsMe(Ticket t) =>
      (canHandle(t) && (t.status == 'Pending' || t.status == 'In Progress')) ||
      needsMyVerification(t);

  /// SuperAdmin has nobody above to raise a ticket to (server answers 400).
  bool get canCreate => !isAdmin;
}

/// Where a ticket stands, in words.
String ticketPlace(Ticket t) => t.status == 'Closed'
    ? 'Closed'
    : (t.tier == 'admin' ? 'With Super Admin' : 'With approvers');

int _priorityRank(String p) => switch (p) {
  'High' => 0,
  'Low' => 2,
  _ => 1,
};

/// Waiting on me first (High priority on top), then the most recently updated.
List<Ticket> sortTickets(Iterable<Ticket> list, TicketAccess acc) {
  final out = list.toList();
  out.sort((a, b) {
    final na = acc.needsMe(a), nb = acc.needsMe(b);
    if (na != nb) return na ? -1 : 1;
    if (na && nb) {
      final p = _priorityRank(a.priority) - _priorityRank(b.priority);
      if (p != 0) return p;
    }
    return (b.updatedAt ?? DateTime(0)).compareTo(a.updatedAt ?? DateTime(0));
  });
  return out;
}
