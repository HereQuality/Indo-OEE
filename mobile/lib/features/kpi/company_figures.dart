/// The Company Level Objective sheet's 12 figures — mirrors
/// client/src/utils/companyMetrics.js and server/utils/companyMetrics.js (keys,
/// labels, units, how the Year adds up, the worked-out four). Money is stored in
/// rupees and typed / shown in Lakhs, like the company's own sheet.
///
/// Each figure has the sheet's MOU ([CompanyFigure.mou]); the row's pencil can
/// change it to one from the KPI sheet's list or a typed one (PUT
/// /kpi/company/figures/:key). The heading and the boxes' typing rule follow
/// it; the figures stay as typed.
library;

import 'package:intl/intl.dart';

import 'kpi_logic.dart' show fmtValue, mouProblem, typedOk;

/// unit: "₹" money (Lakhs on screen) · "%" · "ratio" · "count"; agg: how the Year adds up; mou: the sheet's MOU.
class CompanyFigure {
  const CompanyFigure(this.key, this.name, this.label, this.unit, this.agg, this.dp, {required this.mou, this.derived = false, this.how = '', this.minDp});
  final String key;
  final String name;
  final String label;
  final String unit;
  final String agg;
  final String mou;
  /// Decimals shown (at most); [minDp] at least (defaults to [dp]).
  final int dp;
  final int? minDp;
  /// Worked out from the typed figures (an "Auto" row), never typed.
  final bool derived;
  final String how;
}

const _lakhs = 'Rs. (Lakhs)';
const companyFigures = [
  CompanyFigure('rmValue', 'RM', 'RM Rs. (Lakhs)', '₹', 'avg', 0, mou: _lakhs),
  CompanyFigure('fgValue', 'FG', 'FG Rs. (Lakhs)', '₹', 'avg', 0, mou: _lakhs),
  CompanyFigure('wipValue', 'WIP (semi finished)', 'WIP (semi finished) Rs. (Lakhs)', '₹', 'avg', 0, mou: _lakhs),
  CompanyFigure('totalInventory', 'Total Inventory', 'Total Inventory Rs. (Lakhs)', '₹', 'avg', 0, mou: _lakhs, derived: true, how: 'RM + FG + WIP'),
  CompanyFigure('sales', 'Total Sales', 'Total Sales Rs. (Lakhs)', '₹', 'sum', 2, mou: _lakhs, minDp: 0),
  CompanyFigure('inventoryTurnover', 'Inventory Turnover', 'Inventory Turnover (Ratio)', 'ratio', 'avg', 1, mou: 'Ratio', derived: true, how: 'Total Sales × 12 ÷ Total Inventory'),
  CompanyFigure('salary', 'Total Salary', 'Total Salary Rs. (Lakhs)', '₹', 'sum', 1, mou: _lakhs),
  CompanyFigure('labourProductivity', 'Labour Productivity', 'Labour Productivity (Total Salary) Ratio', 'ratio', 'avg', 2, mou: 'Ratio', derived: true, how: 'Total Sales ÷ Total Salary'),
  CompanyFigure('electricityBill', 'Electricity Bill', 'Electricity Bill Rs. (Lakhs)', '₹', 'sum', 1, mou: _lakhs),
  CompanyFigure('electricityPerformance', 'Electricity Performance', 'Electricity Performance Ratio', 'ratio', 'avg', 1, mou: 'Ratio', derived: true, how: 'Total Sales ÷ Electricity Bill'),
  CompanyFigure('onTimeDelivery', 'On Time Delivery', 'On Time Delivery (%)', '%', 'avg', 1, mou: '%'),
  CompanyFigure('customerComplaints', 'Customer Complaints', 'Customer Complaints (Nos.)', 'count', 'sum', 0, mou: 'Nos.'),
];

/// The typed eight.
final companyMetrics = [for (final f in companyFigures) if (!f.derived) f];
CompanyFigure? companyFigure(String key) => companyFigures.where((f) => f.key == key).firstOrNull;

/// 1 Lakh = ₹1,00,000.
const lakh = 100000.0;

double? _num(dynamic v) {
  if (v == null || v == '') return null;
  final n = v is num ? v.toDouble() : double.tryParse('$v');
  return n != null && n.isFinite ? n : null;
}

double _round(double v, int dp) {
  final p = List.filled(dp, 10).fold<double>(1, (a, b) => a * b);
  return (v * p).round() / p;
}

/// Rounded half up on the figure as written — 279.025 → 279.03, like the
/// website's toLocaleString — not on its binary value (279.02499…).
double _halfUp(double v, int dp) {
  final p = List.filled(dp, 10).fold<double>(1, (a, b) => a * b);
  final x = v * p;
  return (x + x.abs() * 1e-12).round() / p;
}

/// Sum or average of the figures that are there; null when none are.
double? aggregate(String agg, Iterable<double?> values) {
  final have = [for (final v in values) if (v != null && v.isFinite) v];
  if (have.isEmpty) return null;
  final sum = have.fold<double>(0, (a, b) => a + b);
  return agg == 'avg' ? sum / have.length : sum;
}

/// The worked-out four of a month, from its typed values (rupees): a blank stock
/// value counts as 0 in the total; each ratio needs Sales and a divisor above 0.
Map<String, double?> derivedFor(Map<String, double?> v) {
  final rm = v['rmValue'], fg = v['fgValue'], wip = v['wipValue'];
  final sales = v['sales'], salary = v['salary'], electricity = v['electricityBill'];
  final total = rm == null && fg == null && wip == null ? null : (rm ?? 0) + (fg ?? 0) + (wip ?? 0);
  return {
    'totalInventory': total,
    'inventoryTurnover': sales != null && total != null && total > 0 ? sales * 12 / total : null,
    'labourProductivity': sales != null && salary != null && salary > 0 ? sales / salary : null,
    'electricityPerformance': sales != null && electricity != null && electricity > 0 ? sales / electricity : null,
  };
}

/// A month's figure (stored units: rupees for money).
double? figureOf(CompanyFigure f, Map<String, double?> values) => f.derived ? derivedFor(values)[f.key] : values[f.key];

/// Stored → shown: money in Lakhs, the rest as is.
double? shownOf(CompanyFigure f, double? v) => v == null ? null : (f.unit == '₹' ? v / lakh : v);

/// A figure's MOU now — the pencil's, else the sheet's.
String unitOfFigure(CompanyFigure f, [Map<String, String> units = const {}]) {
  final u = units[f.key] ?? '';
  return u.isEmpty ? f.mou : u;
}

/// The row heading: the sheet's own while the MOU is the sheet's, else "Name (MOU)".
String labelOf(CompanyFigure f, [String? unit]) => unit == null || unit == f.mou ? f.label : '${f.name} ($unit)';

/// A figure as the sheet shows it: "221.93", "18.8", "90.0%", "5.9", "1,25,000"
/// in the sheet's MOU; the KPI sheet's way in another ("₹ 1,250", "Yes").
String fmtFigure(CompanyFigure f, double? shown, [String? unit]) {
  if (shown == null || !shown.isFinite) return '—';
  if (unit != null && unit != f.mou) return fmtValue(shown, unit);
  final min = f.minDp ?? f.dp;
  final pattern = f.dp == 0 ? '#,##,##0' : '#,##,##0.${'0' * min}${'#' * (f.dp - min)}';
  final t = NumberFormat(pattern, 'en_IN').format(_halfUp(shown, f.dp));
  return f.unit == '%' ? '$t%' : t;
}

String _plain(double n) => n == n.roundToDouble() ? n.toInt().toString() : n.toString();

/// The text a typed cell's box starts with: the stored figure in shown units,
/// plain (no grouping) and exact to the rupee.
String cellTextOf(CompanyFigure f, double? stored) {
  if (stored == null || !stored.isFinite) return '';
  return _plain(f.unit == '₹' ? _round(stored / lakh, 5) : _round(stored, 4));
}

/// A keystroke the box takes, by the MOU's rule (the KPI sheet's): digits, a
/// point if it takes decimals, never over its top (a % over 100).
bool typedFigureOk(String text, String unit) => typedOk(text, unit);

const _yesNo = ['1', '0', 'yes', 'no', 'y', 'n'];

/// What's wrong with a typed cell in its MOU, or null (blank is fine — it clears the figure).
String? figureProblem(CompanyFigure f, String? text, [String? unit]) {
  final u = unit ?? f.mou;
  final t = (text ?? '').trim();
  if (t.isEmpty) return null;
  if (u == 'Yes/No') return _yesNo.contains(t.toLowerCase()) ? null : 'Pick Yes or No';
  final n = double.tryParse(t);
  if (n == null || !RegExp(r'^\d*\.?\d*$').hasMatch(t)) return 'Type a number';
  return mouProblem(n, u);
}

/// A typed cell → the stored value (rupees for money; Yes → 1), or null for blank.
double? storedOf(CompanyFigure f, String text, [String? unit]) {
  final t = text.trim();
  if (t.isEmpty) return null;
  final n = (unit ?? f.mou) == 'Yes/No' ? (const ['1', 'yes', 'y'].contains(t.toLowerCase()) ? 1.0 : 0.0) : double.parse(t);
  return f.unit == '₹' ? (n * lakh * 100).round() / 100 : n;
}

String figureCellKey(String key, int month) => '$key:$month';

/// A box typed and not saved yet.
class CompanyDirtyCell {
  const CompanyDirtyCell(this.key, this.month, this.text);
  final String key;
  final int month;
  final String text;
}

class CompanyGridRow {
  CompanyGridRow(this.figure, this.months, this.year, [String? unit]) : unit = unit ?? figure.mou;
  final CompanyFigure figure;
  /// Its MOU now (the pencil's, else the sheet's).
  final String unit;
  /// 12 shown figures (Lakhs for money), null = none.
  final List<double?> months;
  final double? year;
}

class CompanyGrid {
  const CompanyGrid(this.rows, this.dirty, this.bad);
  final List<CompanyGridRow> rows;
  final List<CompanyDirtyCell> dirty;
  /// Typed boxes with a problem (Save waits for them).
  final int bad;
}

/// The sheet's grid for a year from the stored months and the boxes typed but
/// not saved (`edits`: `{ "key:month": text }`); `units`: each figure's MOU
/// (the summary's figureUnits). A typed box with a problem keeps the stored
/// figure in the worked-out rows.
CompanyGrid companyGrid(List<CompanyMonthRow> monthly, [Map<String, String> edits = const {}, Map<String, String> units = const {}]) {
  final stored = [for (var m = 1; m <= 12; m++) Map<String, double?>.of(monthly.where((r) => r.month == m).firstOrNull?.values ?? const {})];
  final merged = [for (final v in stored) Map<String, double?>.of(v)];
  final dirty = <CompanyDirtyCell>[];
  var bad = 0;
  for (final e in edits.entries) {
    final parts = e.key.split(':');
    if (parts.length != 2) continue;
    final f = companyFigure(parts[0]);
    final month = int.tryParse(parts[1]) ?? 0;
    if (f == null || f.derived || month < 1 || month > 12) continue;
    final text = e.value.trim();
    if (text == cellTextOf(f, stored[month - 1][f.key])) continue;
    final unit = unitOfFigure(f, units);
    dirty.add(CompanyDirtyCell(f.key, month, text));
    if (figureProblem(f, text, unit) != null) {
      bad++;
      continue;
    }
    merged[month - 1][f.key] = storedOf(f, text, unit);
  }
  final rows = [
    for (final f in companyFigures)
      () {
        final months = [for (final v in merged) figureOf(f, v)];
        return CompanyGridRow(f, [for (final v in months) shownOf(f, v)], shownOf(f, aggregate(f.agg, months)), unitOfFigure(f, units));
      }(),
  ];
  return CompanyGrid(rows, dirty, bad);
}

/// A row's figure over months [from]..[to] (1–12): a total or an average, its own way.
double? rangeFigure(CompanyGridRow row, [int from = 1, int to = 12]) => aggregate(row.figure.agg, row.months.sublist(from - 1, to));

/// The dirty boxes as the server's Save wants them: [{ month, values: { key: stored|null } }].
List<Map<String, dynamic>> saveBody(Iterable<CompanyDirtyCell> dirty, [Map<String, String> units = const {}]) {
  final byMonth = <int, Map<String, double?>>{};
  for (final c in dirty) {
    final f = companyFigure(c.key)!;
    (byMonth[c.month] ??= {})[c.key] = storedOf(f, c.text, unitOfFigure(f, units));
  }
  final months = byMonth.keys.toList()..sort();
  return [for (final m in months) {'month': m, 'values': byMonth[m]}];
}

/// The stored figures of one month, as typed or uploaded (rupees).
class CompanyMonthRow {
  const CompanyMonthRow({required this.month, required this.values, this.updatedByName = ''});
  final int month;
  final Map<String, double?> values;
  final String updatedByName;

  factory CompanyMonthRow.from(Map j) => CompanyMonthRow(
        month: (_num(j['month']) ?? 0).toInt(),
        values: {for (final m in companyMetrics) m.key: _num((j['values'] as Map?)?[m.key])},
        updatedByName: j['updatedByName'] == null ? '' : '${j['updatedByName']}',
      );
}

String _yy(int y) => '${y % 100}'.padLeft(2, '0');

/// A row of the Yearly table — the company sheet's Yearly tab (summary.yearly):
/// an April–March year ([fy] 2022 = Apr 2022 – Mar 2023, [label] "Avg 22-23")
/// and each figure that year's average over its months that have it (stored
/// units: rupees for money). [months] counts the months with a typed figure.
class CompanyYear {
  const CompanyYear({required this.fy, required this.label, required this.months, required this.values});
  final int fy;
  final String label;
  final int months;
  final Map<String, double?> values;

  String get span => 'Apr $fy – Mar ${fy + 1}';

  /// A figure in shown units (money in Lakhs).
  double? shown(CompanyFigure f) => shownOf(f, values[f.key]);

  static CompanyYear? from(Map j) {
    final fy = _num(j['fy']);
    if (fy == null || fy != fy.roundToDouble()) return null;
    final y = fy.toInt();
    final label = j['label'] == null ? '' : '${j['label']}'.trim();
    return CompanyYear(
      fy: y,
      label: label.isEmpty ? 'Avg ${_yy(y)}-${_yy(y + 1)}' : label,
      months: (_num(j['months']) ?? 0).toInt(),
      values: {for (final f in companyFigures) f.key: _num((j['values'] as Map?)?[f.key])},
    );
  }
}

/// A Yearly figure: money in Lakhs to 2 decimals (the tab shows 255.75), the
/// rest as the sheet shows them; in a changed MOU, the KPI sheet's way.
String fmtYearly(CompanyFigure f, double? shown, [String? unit]) {
  if ((unit != null && unit != f.mou) || f.unit != '₹' || shown == null || !shown.isFinite) return fmtFigure(f, shown, unit);
  return NumberFormat('#,##,##0.##', 'en_IN').format(_halfUp(shown, 2));
}

/// GET /kpi/company?year= — the year's stored months, every year with figures,
/// each figure's MOU (the pencil's, else the sheet's) and the Yearly table.
class CompanySummary {
  const CompanySummary({required this.year, this.monthly = const [], this.figureYears = const [], this.figureUnits = const {}, this.yearly = const []});
  final int year;
  final List<CompanyMonthRow> monthly;
  final List<int> figureYears;
  final Map<String, String> figureUnits;
  /// The Yearly table, oldest April–March year first.
  final List<CompanyYear> yearly;

  factory CompanySummary.from(Map j) => CompanySummary(
        year: (_num(j['year']) ?? 0).toInt(),
        monthly: [for (final m in (j['monthly'] as List? ?? const [])) if (m is Map) CompanyMonthRow.from(m)],
        figureYears: [for (final y in (j['figureYears'] as List? ?? const [])) if (_num(y) != null) _num(y)!.toInt()],
        figureUnits: {
          for (final e in ((j['figureUnits'] as Map?) ?? const {}).entries)
            if (e.value != null && '${e.value}'.trim().isNotEmpty) '${e.key}': '${e.value}'.trim(),
        },
        yearly: [
          for (final y in (j['yearly'] as List? ?? const []))
            if (y is Map && CompanyYear.from(y) != null) CompanyYear.from(y)!,
        ]..sort((a, b) => a.fy.compareTo(b.fy)),
      );
}
