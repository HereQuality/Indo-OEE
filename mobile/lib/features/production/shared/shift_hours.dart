// Planned Operator Shift, typed as hours:minutes.
//
// "7:45" is 7 h 45 min, "8" is 8 h, and the box shows it back the same way
// ("7:45"). The minutes run 0–59: a 60th minute is the next hour, so the box
// refuses it ([typedShift]). A phone keypad has no ":", so a "." or "," types
// it (the user's rule, 2026-12-23). A decimal still reads as before (7.5 is
// 7 h 30 min) — for a value from before this change, like a saved draft. The
// server and the reports keep a shift as decimal hours; these helpers are the
// only place the two meet. Keep in step with client/src/utils/shiftHours.js.

import 'production_sheet_calc.dart' show isNum, jsNumber, jsRound, jsString;

/// Decimal hours -> "H:MM" (3.5 -> "3:30", 8 -> "8:00"). '' when not a number.
String hoursToHm(Object? hours) {
  final h = hours is num ? hours.toDouble() : jsNumber(hours);
  if (h == null || !isNum(h)) return '';
  final total = jsRound(h * 60).toInt();
  final sign = total < 0 ? '-' : '';
  final abs = total.abs();
  return '$sign${abs ~/ 60}:${(abs % 60).toString().padLeft(2, '0')}';
}

/// Decimal hours -> what the box shows: hours:minutes, to the whole minute
/// (7 h 45 min -> "7:45", 12 -> "12:00").
String hoursToShiftInput(Object? hours) {
  final h = hours is num ? hours.toDouble() : jsNumber(hours);
  if (h == null || !isNum(h)) return '';
  return hoursToHm(h.abs());
}

/// What the box holds: [hours] as decimal hours (to the whole minute) when it is
/// a usable number, else null.
typedef ShiftParse = ({double? hours});

final RegExp _clock = RegExp(r'^(\d{1,2}):(\d{0,2})$');

/// "7:45" -> 7 h 45 min, "7:5" -> 7 h 05 min, "8" / "8:" -> 8; a decimal from
/// before ("5.33" -> 5 h 20 min, "0.5" -> 30 min); minutes past 59, "" or
/// anything else unusable -> null.
ShiftParse parseShiftHours(Object? text) {
  final raw = (text == null ? '' : jsString(text)).trim();
  final clock = _clock.firstMatch(raw);
  if (clock != null) {
    final minutes = clock.group(2)!.isEmpty ? 0 : int.parse(clock.group(2)!);
    if (minutes > 59) return (hours: null);
    return (hours: (int.parse(clock.group(1)!) * 60 + minutes) / 60);
  }
  final t = raw.replaceAll(',', '.');
  if (!RegExp(r'^\d{0,3}(?:\.\d*)?$').hasMatch(t) || !RegExp(r'\d').hasMatch(t)) {
    return (hours: null);
  }
  return (hours: jsRound(double.parse(t.startsWith('.') ? '0$t' : t) * 60) / 60);
}

/// The box's text after a keystroke (web `typedShift`): `text` to take, or a
/// null `text` and the `reason` ("minutes" past 59, else "format"). "." and ","
/// type the ":"; only digits and one ":" — two hour digits, two minute digits.
typedef ShiftTyping = ({String? text, String? reason});

ShiftTyping typedShift(String next) {
  final text = next.replaceAll(RegExp('[.,]'), ':');
  if (!RegExp(r'^\d{0,2}(?::\d{0,2})?$').hasMatch(text)) return (text: null, reason: 'format');
  final parts = text.split(':');
  if (parts.length > 1 && parts[1].isNotEmpty && int.parse(parts[1]) > 59) return (text: null, reason: 'minutes');
  return (text: text, reason: null);
}

const String minutesOverMessage = "Minutes can't be more than 59 — 60 minutes is the next hour. Type it as hours:minutes, like 7:45.";

/// Decimal hours for the server, without float noise (5 h 20 min = 5.333333).
double hmToWireHours(double hours) => double.parse(hours.toStringAsFixed(6));
