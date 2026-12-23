import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';
import '../../core/utils/formatters.dart';
import '../production/shared/limit_notice.dart' show manualShiftText;

/// One row of `GET /api/v1/notifications`
/// (server/models/Notification.js: title, message, type, referenceId, isRead, createdAt).
class AppNotification {
  const AppNotification({
    required this.id,
    required this.title,
    required this.message,
    required this.type,
    required this.createdAt,
    required this.isRead,
    this.referenceId,
    this.link,
  });

  final String id;
  final String title;
  final String message;

  /// Free text set by whoever raised it ("general" by default; the support
  /// flow uses ticket-ish names). Only used to pick an icon / a target page.
  final String type;
  final DateTime? createdAt;
  final bool isRead;
  final dynamic referenceId;

  /// Explicit target the server put on the row (not in today's schema, but
  /// tolerated so the app keeps working if it is added).
  final String? link;

  factory AppNotification.fromJson(Map<String, dynamic> j) {
    String str(dynamic v) => v == null ? '' : v.toString().trim();
    // A Mongo id can arrive as a string, a populated object or {"$oid": ...}.
    String id(dynamic v) => v is Map ? str(v['_id'] ?? v['id'] ?? v[r'$oid']) : str(v);
    String? link;
    for (final k in const ['link', 'url', 'path', 'route']) {
      final v = j[k];
      if (v is String && v.trim().isNotEmpty) {
        link = v.trim();
        break;
      }
    }
    final read = j['isRead'];
    return AppNotification(
      id: id(j['_id'] ?? j['id']),
      title: str(j['title']).isEmpty ? 'Notification' : str(j['title']),
      message: str(j['message']),
      type: str(j['type']).isEmpty ? 'general' : str(j['type']),
      createdAt: Fmt.parse(j['createdAt']),
      isRead: read == true || read == 1 || read.toString().toLowerCase() == 'true',
      referenceId: j['referenceId'],
      link: link,
    );
  }

  AppNotification copyWith({bool? isRead}) => AppNotification(
        id: id,
        title: title,
        message: message,
        type: type,
        createdAt: createdAt,
        isRead: isRead ?? this.isRead,
        referenceId: referenceId,
        link: link,
      );

  /// The "OEE review needed" card's details, as the server puts them in
  /// referenceId.details (server/utils/entryAudit.js reviewDetails): which
  /// machine / worker and entry, who ran it, the part, and each flagged figure.
  /// Null for every other notification.
  ReviewDetails? get reviewDetails {
    final ref = referenceId;
    if (type != 'oeeReview' || ref is! Map) return null;
    final d = ref['details'];
    if (d is! Map) return null;
    String str(dynamic v) => v == null ? '' : v.toString().trim();
    final flagged = <FlaggedFigure>[
      for (final f in (d['flagged'] as List? ?? const []))
        if (f is Map && (f['value'] is num || f['value'] is String))
          FlaggedFigure(
            metric: str(f['metric']),
            label: str(f['label']).isEmpty ? str(f['metric']) : str(f['label']),
            value: f['value'] is num ? (f['value'] as num).toDouble() : double.tryParse(str(f['value'])) ?? 0,
            kind: str(f['kind']) == 'over' ? 'over' : 'low',
          ),
    ];
    final slot = d['slot'];
    final t = d['times'];
    final manual = d['manualShift'];
    return ReviewDetails(
      machineName: str(d['machineName']),
      slot: slot is num ? slot.toInt() : int.tryParse(str(slot)),
      operator: str(d['operator']),
      part: str(d['part']),
      flagged: flagged,
      // Held for a manual Planned Operator Shift: the server's own words, else built here.
      manualShift: manual is Map ? (str(manual['text']).isNotEmpty ? str(manual['text']) : manualShiftText(manual)) : '',
      // Notifications sent before the times were added have none.
      times: t is Map ? ReviewTimes(title: str(t['title']), on: str(t['on']), off: str(t['off'])) : null,
    );
  }

  /// Menu URL this notification opens, or null when it has no page.
  /// Today every notification comes from the support-ticket flow.
  String? get menuUrl {
    if (link != null) return link;
    final ref = referenceId;
    if (ref is String && ref.startsWith('/')) return ref;
    final t = type.toLowerCase();
    if (t.contains('ticket') || t.contains('support')) return '/support';
    return null;
  }

  /// Icon + tone for the leading tile, chosen from [type].
  ({IconData icon, Color tone}) get look {
    final t = type.toLowerCase();
    bool has(List<String> words) => words.any(t.contains);
    if (has(['resolv', 'closed', 'complete', 'approved'])) {
      return (icon: Icons.check_circle_outline_rounded, tone: AppColors.ok);
    }
    if (has(['reject', 'error', 'critical', 'fail'])) {
      return (icon: Icons.error_outline_rounded, tone: AppColors.critical);
    }
    if (has(['alert', 'warn', 'breakdown', 'overdue', 'remind'])) {
      return (icon: Icons.warning_amber_rounded, tone: AppColors.warn);
    }
    if (has(['forward'])) return (icon: Icons.forward_to_inbox_rounded, tone: AppColors.brand600);
    if (has(['reply', 'message', 'chat', 'comment'])) {
      return (icon: Icons.chat_bubble_outline_rounded, tone: AppColors.brand600);
    }
    if (has(['ticket', 'support'])) return (icon: Icons.support_agent_rounded, tone: AppColors.brand600);
    if (has(['production', 'entry', 'sheet', 'machine', 'oee'])) {
      return (icon: Icons.factory_outlined, tone: AppColors.brand600);
    }
    if (has(['holiday', 'leave', 'calendar'])) return (icon: Icons.event_outlined, tone: AppColors.brand600);
    return (icon: Icons.notifications_none_rounded, tone: AppColors.brand600);
  }
}

/// One flagged figure on an "OEE review needed" card: [kind] is 'over' (above
/// 100%) or 'low' (50% or under); [value] is a fraction (1 = 100%).
class FlaggedFigure {
  const FlaggedFigure({required this.metric, required this.label, required this.value, required this.kind});
  final String metric;
  final String label;
  final double value;
  final String kind;

  String get percent => '${(value * 100).toStringAsFixed(1)}%';
  String get why => kind == 'over' ? 'above 100%' : '50% or under';
}

/// What an "OEE review needed" notification says about its entry.
class ReviewDetails {
  const ReviewDetails({required this.machineName, this.slot, required this.operator, required this.part, required this.flagged, this.manualShift = '', this.times});
  final String machineName;
  final int? slot;
  final String operator;
  final String part;
  final List<FlaggedFigure> flagged;

  /// "Manual Operator Shift: 10:00 hr (locked at 12:00 hr)" — '' unless the
  /// entry is held for a manual Planned Operator Shift.
  final String manualShift;
  final ReviewTimes? times;

  /// "14B · Entry 2 · Operator: firoz · Part: …" — the parts that are known.
  String get who => [
        if (machineName.isNotEmpty) '$machineName${slot != null ? ' · Entry $slot' : ''}',
        if (operator.isNotEmpty) 'Operator: $operator',
        if (part.isNotEmpty) 'Part: $part',
      ].join(' · ');
}

/// The flagged entry's Machine ON / OFF (Start / End) times, under the sheet's
/// own name for them (server entryAudit.js entryTimes) — so a low
/// Availability can be read against how long it ran. The web's reviewNotice.js
/// timesText.
class ReviewTimes {
  const ReviewTimes({required this.title, required this.on, required this.off});
  final String title;
  final String on;
  final String off;

  static int? _minutes(String hhmm) {
    final m = RegExp(r'^(\d{2}):(\d{2})$').firstMatch(hhmm);
    return m == null ? null : int.parse(m.group(1)!) * 60 + int.parse(m.group(2)!);
  }

  /// "1 h", "8 h 30 m", "45 m" between ON and OFF (past midnight runs on into
  /// the next day); '' when either is missing or they're the same.
  String get run {
    final a = _minutes(on);
    final b = _minutes(off);
    if (a == null || b == null) return '';
    final mins = (b - a + 1440) % 1440;
    final h = mins ~/ 60;
    final m = mins % 60;
    return mins == 0 ? '' : h > 0 && m > 0 ? '$h h $m m' : h > 0 ? '$h h' : '$m m';
  }

  /// "08:00 → 09:00 · 1 h" — '—' for a time not typed; '' when neither was.
  String get text {
    if (on.isEmpty && off.isEmpty) return '';
    final r = run;
    return '${on.isEmpty ? '—' : on} → ${off.isEmpty ? '—' : off}${r.isEmpty ? '' : ' · $r'}';
  }

  /// "Machine ON / OFF Time: 08:00 → 09:00 · 1 h", or '' when neither was typed.
  String get line => text.isEmpty ? '' : '${title.isEmpty ? 'Machine ON / OFF Time' : title}: $text';
}
