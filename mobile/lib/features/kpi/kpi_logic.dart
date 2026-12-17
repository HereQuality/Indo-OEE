/// The KPI screen's pure helpers (client/src/utils/kpi.js and kpiDashboard.js):
/// figures in their unit, the target the right way round, the sheet grid's
/// typed cells and the dashboard's filters — no widgets, so they test alone.
library;

import 'package:intl/intl.dart';

import 'kpi_models.dart';

final _qty = NumberFormat('#,##,##0.##', 'en_IN');

String _pct(num n) => '${n.toStringAsFixed(1)}%';

/// A figure in its unit: "85.0%", "₹ 60,000", "1.25", "Yes", "12" (Nos. / Days / Qty).
String fmtValue(num? n, String unit) {
  if (n == null) return '—';
  switch (unit) {
    case '%':
      return _pct(n);
    case 'Rs':
      return '₹ ${_qty.format(n)}';
    case 'Ratio':
      return n.toStringAsFixed(2);
    case 'Yes/No':
      return n >= 1 ? 'Yes' : 'No';
    default:
      return _qty.format(n);
  }
}

/// The objective's unit: a typed one has `unit`, an entries one is in Qty (or Quality %).
String unitOf(KpiObjective o) => o.figureUnit;

/// Which mini graph an objective gets, by its MOU (client utils/kpi.js chartKindOf):
/// bars for counts and money, a filled area for %, a line for ratio and days, month tiles for Yes/No.
String chartKindOf(String unit) => unit == 'Yes/No' ? 'tiles' : unit == '%' ? 'area' : (unit == 'Ratio' || unit == 'Days') ? 'line' : 'bar';

/// The short unit shown inside a figure box: Rs → "₹", else the unit itself ("%", "Nos.", "Days").
String unitSuffix(String unit) => unit == 'Rs' ? '₹' : unit;

/// Whether a department starts folded to one line: only when more than one is listed and nothing is being searched / filtered.
bool foldable({required int groups, required String status, required String q}) => groups > 1 && status == 'All' && q.trim().isEmpty;

/// "Target ≥ 95.0%" / "Target ≤ 2" / "No target" — the target, the objective's way round.
String targetText(KpiObjective o) {
  final t = o.target.value;
  if (t == null) return 'No target';
  final sign = o.lowerIsBetter ? '≤' : '≥';
  return 'Target $sign ${fmtValue(t, o.target.uom)}${o.yearly ? ' / year' : ''}';
}

/// The last month that has a figure, or null.
KpiMonth? latestMonth(KpiObjective o) {
  for (var i = o.months.length - 1; i >= 0; i--) {
    if (o.months[i].has) return o.months[i];
  }
  return null;
}

/// "Oct · 85.0%" for the dashboard's Latest column.
String latestText(KpiObjective o) {
  final m = latestMonth(o);
  return m == null ? '—' : '${kpiMonths[m.month - 1]} · ${fmtValue(m.value, unitOf(o))}';
}

/// The year's figure in the objective's unit.
/// How the Year figure is counted, in plain words (client kpiDashboard.js yearHow).
String yearHow(KpiObjective o) => !o.manual ? 'Total from the entries' : o.rollup == 'avg' ? 'Average of filled months' : 'Total of filled months';

/// An optional row under the 12 months (client kpiDashboard.js SHEET_EXTRA_ROWS):
/// shown only when some objective of the sheet has that field filled.
class SheetExtraRow {
  const SheetExtraRow(this.key, this.label, this.shows, this.text);
  final String key;
  final String label;
  final bool Function(KpiObjective) shows;
  final String Function(KpiObjective) text;
}

String _baselineText(KpiObjective o) {
  final v = o.baseline.value;
  if (v == null) return '';
  return fmtValue(v, o.manual ? unitOf(o) : (o.baseline.uom == '%' ? '%' : 'Qty'));
}

final sheetExtraRowsAll = <SheetExtraRow>[
  SheetExtraRow('period', 'TARGET IS', (o) => o.yearly, (o) => o.yearly ? 'For the whole year' : 'For each month'),
  SheetExtraRow('baseline', 'BASELINE', (o) => o.baseline.value != null, _baselineText),
  SheetExtraRow('owner', 'OWNER', (o) => o.owner.trim().isNotEmpty, (o) => o.owner.trim()),
  SheetExtraRow('remarks', 'REMARKS', (o) => o.remarks.trim().isNotEmpty, (o) => o.remarks.trim()),
];

List<SheetExtraRow> sheetExtraRows(List<KpiObjective> objectives) => [for (final r in sheetExtraRowsAll) if (objectives.any(r.shows)) r];

// ── A range of months (the Date filter's Range: "Apr – Sep 2026") ──
/// "Apr – Sep" / "Apr" (client utils/kpiDashboard.js rangeLabel).
String rangeLabel(int from, int to) => from == to ? kpiMonths[from - 1] : '${kpiMonths[from - 1]} – ${kpiMonths[to - 1]}';

String? _statusFor(double? pct) => pct == null ? null : pct >= 100 ? 'On track' : pct >= 80 ? 'Near' : 'Behind';
double? _avg(Iterable<double> l) => l.isEmpty ? null : l.reduce((a, b) => a + b) / l.length;

/// The objective's figure and achievement over months [from]..[to] only, the way
/// the server works out the year (client rangeSummary): a typed objective sums /
/// averages its filled months, an entries one adds its OK Qty; a Monthly target
/// averages the months' achievement, a Yearly one compares the range's figure.
({double? value, double? pct, String? status}) rangeSummary(KpiObjective o, int from, int to) {
  final rows = [for (final m in o.months) if (m.month >= from && m.month <= to) m];
  final filled = [for (final m in rows) if (m.value != null) m];
  final t = o.target.value;
  final monthsPct = _avg([for (final m in rows) if (m.pctOfTarget != null) m.pctOfTarget!]);
  double? value;
  double? pct;
  if (o.manual) {
    final vals = [for (final m in filled) m.value!];
    value = vals.isEmpty ? null : (o.rollup == 'avg' ? _avg(vals) : vals.reduce((a, b) => a + b));
    if (o.yearly) {
      if (value != null && t != null) pct = o.direction == 'down' ? (value <= t ? 100 : t > 0 ? t / value * 100 : 0) : (t > 0 ? value / t * 100 : null);
    } else {
      pct = monthsPct;
    }
  } else {
    final ok = filled.fold<double>(0, (a, m) => a + m.okQty);
    final rejected = filled.fold<double>(0, (a, m) => a + m.rejectedQty);
    value = filled.isEmpty ? null : ok;
    if (o.yearly) {
      if (o.target.uom == '%') {
        pct = t != null && t > 0 && ok + rejected > 0 ? (ok / (ok + rejected) * 100) / t * 100 : null;
      } else {
        pct = o.target.uom == 'Qty' && t != null && t > 0 && filled.isNotEmpty ? ok / t * 100 : null;
      }
    } else {
      pct = monthsPct;
    }
  }
  return (value: value, pct: pct, status: _statusFor(pct));
}

String rangeText(KpiObjective o, int from, int to) {
  final v = rangeSummary(o, from, to).value;
  return v == null ? '—' : fmtValue(v, unitOf(o));
}

/// The KPI graphs page's one Year button (client kpiDashboard.js yearBy):
/// every objective's year figure as the Total or the Average of its filled
/// months (the months' figures as shown). [from] / [to] narrow it to those
/// months (the sheet's Average row under a range).
const kpiYearBy = {'total': 'Total', 'avg': 'Avg'};
double? yearBy(KpiObjective o, String how, [int from = 1, int to = 12]) {
  final vals = [for (final m in o.months) if (m.month >= from && m.month <= to && o.figure(m) != null) o.figure(m)!];
  if (vals.isEmpty) return null;
  final total = vals.fold<double>(0, (a, b) => a + b);
  return how == 'avg' ? total / vals.length : total;
}

/// Its text: Yes/No reads as a count of Yes (Total) or the share of Yes (Avg).
String yearByText(KpiObjective o, String how, [int from = 1, int to = 12]) {
  final v = yearBy(o, how, from, to);
  if (v == null) return '—';
  if (unitOf(o) == 'Yes/No') return how == 'avg' ? '${fmtValue(v * 100, '%')} Yes' : '${v.round()} Yes';
  return fmtValue(v, unitOf(o));
}

String yearText(KpiObjective o) => o.yearValue == null ? '—' : fmtValue(o.yearValue, unitOf(o));

const kpiStatusFilters = ['All', 'On track', 'Near', 'Behind', 'No data'];

/// The dashboard's status chips and search box.
List<KpiObjective> filterObjectives(Iterable<KpiObjective> objectives, {String status = 'All', String q = ''}) {
  final needle = q.trim().toLowerCase();
  return [
    for (final o in objectives)
      if (!(status == 'No data' && o.monthsWithData > 0) &&
          !(const ['On track', 'Near', 'Behind'].contains(status) && o.yearStatus != status) &&
          (needle.isEmpty || '${o.kpi} ${o.objective} ${o.owner} ${o.departmentName}'.toLowerCase().contains(needle)))
        o,
  ];
}

/// Counts for the chips.
Map<String, int> statusCounts(Iterable<KpiObjective> objectives) {
  final list = objectives.toList();
  return {
    'All': list.length,
    'On track': list.where((o) => o.yearStatus == 'On track').length,
    'Near': list.where((o) => o.yearStatus == 'Near').length,
    'Behind': list.where((o) => o.yearStatus == 'Behind').length,
    'No data': list.where((o) => o.monthsWithData == 0).length,
  };
}

// ── the graph ─────────────────────────────────────────────────────────────

/// The lines drawn by default: every objective of the department (client
/// defaultGraphPick). Given a [max], only that many — "the ones with a figure,
/// then the others", each in list order.
List<String> defaultGraphPick(List<KpiObjective> objectives, {int? max}) {
  if (max == null || objectives.length <= max) return [for (final o in objectives) o.id];
  return [
    for (final o in objectives) if (o.monthsWithData > 0) o.id,
    for (final o in objectives) if (o.monthsWithData == 0) o.id,
  ].take(max).toList();
}

/// "Department · Objective (unit)" — the department only when the objective carries one.
String graphLineName(KpiObjective o) => '${o.departmentName.isEmpty ? '' : '${o.departmentName} · '}${kpiTitle(o)} (${unitSuffix(unitOf(o))})';

// ── the sheet grid's typed cells ──────────────────────────────────────────

String cellKey(String id, int month) => '$id:$month';

/// The number as it stands on the server — a typed figure as text, else "".
/// An Excel-loaded month shows its figure but isn't a typed one.
String serverCellText(KpiObjective o, int month) {
  if (month < 1 || month > o.months.length) return '';
  final m = o.months[month - 1];
  return m.has && m.source == 'manual' ? _plain(m.value!) : '';
}

String _plain(double v) => v == v.roundToDouble() ? v.toInt().toString() : v.toString();

/// A month nobody typed that the software filled (server utils/kpiAuto.js): its
/// figure as plain text, shown in the box until someone types over it; else "".
String autoCellText(KpiObjective o, int month) {
  if (month < 1 || month > o.months.length) return '';
  final m = o.months[month - 1];
  return m.has && m.auto ? _plain(m.value!) : '';
}

class CellChange {
  const CellChange(this.id, this.month, this.text);
  final String id;
  final int month;
  /// null = clear the month.
  final String? text;
}

/// The edits that differ from what the server has (`{ "id:month": text }`).
List<CellChange> dirtyCells(Map<String, String> edits, Iterable<KpiObjective> objectives) {
  final byId = {for (final o in objectives) o.id: o};
  final out = <CellChange>[];
  for (final e in edits.entries) {
    final i = e.key.lastIndexOf(':');
    if (i < 0) continue;
    final o = byId[e.key.substring(0, i)];
    final month = int.tryParse(e.key.substring(i + 1));
    if (o == null || month == null) continue;
    final text = e.value.trim();
    if (text == serverCellText(o, month)) continue;
    out.add(CellChange(o.id, month, text.isEmpty ? null : text));
  }
  return out;
}

/// What's wrong with a typed cell, or null: a number of 0 or more; Yes/No takes 1 / 0 / yes / no.
/// The rule for each MOU (client utils/kpi.js MOU_RULES, server utils/kpiStandard.js):
/// the most decimals it takes and its top value. Every figure is 0 or more.
const mouRules = <String, ({int dp, double? max})>{
  'Qty': (dp: 0, max: null),
  'Nos.': (dp: 0, max: null),
  '%': (dp: 2, max: 100),
  'Ratio': (dp: 2, max: null),
  'Rs': (dp: 2, max: null),
  'Days': (dp: 1, max: 366),
};

int _decimals(double n) {
  final t = n.toString();
  if (t.contains('e')) return 0;
  final parts = t.split('.');
  return parts.length < 2 || parts[1] == '0' ? 0 : parts[1].length;
}

/// What's wrong with figure [n] in this MOU, or null. Yes/No is 1 or 0.
String? mouProblem(double n, String unit) {
  if (!n.isFinite || n < 0) return 'Type a number of 0 or more';
  if (unit == 'Yes/No') return n == 0 || n == 1 ? null : 'Pick Yes or No';
  final rule = mouRules[unit];
  if (rule == null) return null;
  if (rule.max != null && n > rule.max!) return unit == '%' ? "A % can't be over 100" : "$unit can't be over ${rule.max!.toStringAsFixed(0)}";
  if (_decimals(n) > rule.dp) return rule.dp == 0 ? '$unit is a whole number — no decimals' : '$unit takes up to ${rule.dp} decimal${rule.dp == 1 ? '' : 's'}';
  return null;
}

/// May the box hold this text while typing? Digits (and commas), one point when the
/// MOU takes decimals, no more decimals than it takes, never over its top value.
bool typedOk(String text, String unit) {
  final t = text.replaceAll(',', '');
  if (t.isEmpty) return true;
  final rule = mouRules[unit];
  if (rule == null) return RegExp(r'^\d*\.?\d*$').hasMatch(t);
  final shape = rule.dp > 0 ? RegExp('^\\d*(\\.\\d{0,${rule.dp}})?\$') : RegExp(r'^\d*$');
  if (!shape.hasMatch(t)) return false;
  final n = double.tryParse(t);
  return !(rule.max != null && n != null && n > rule.max!);
}

String? cellProblem(String? text, String unit) {
  final t = (text ?? '').trim();
  if (t.isEmpty) return null;
  if (unit == 'Yes/No') return const ['1', '0', 'yes', 'no', 'y', 'n'].contains(t.toLowerCase()) ? null : 'Type Yes or No';
  if (!RegExp(r'^[\d,]*\.?\d*$').hasMatch(t)) return 'Type a number of 0 or more';
  final n = double.tryParse(t.replaceAll(',', ''));
  if (n == null) return 'Type a number of 0 or more';
  return mouProblem(n, unit);
}

/// The text as the number the server stores (Yes → 1, No → 0); null when blank.
double? cellValue(String? text, String unit) {
  final t = (text ?? '').trim();
  if (t.isEmpty) return null;
  if (unit == 'Yes/No') return const ['1', 'yes', 'y'].contains(t.toLowerCase()) ? 1 : 0;
  return double.tryParse(t.replaceAll(',', ''));
}

/// The body of one cell for PUT /kpi/objectives/monthly.
Map<String, dynamic> cellBody(String id, int month, String? text, String unit) => {'id': id, 'month': month, 'value': text == null ? null : cellValue(text, unit)};

// ── KPI over its objectives ──

/// The KPI first ("Attendance Accuracy"); an older objective with no KPI shows its objective.
String kpiTitle(KpiObjective o) => o.kpi.trim().isNotEmpty ? o.kpi.trim() : o.objective;

/// Objectives under their KPI, like the company's sheet (one KPI over several
/// objectives), in the order each KPI first appears; an objective with no KPI
/// is a group of its own with kpi ''. (client utils/kpi.js kpiGroups)
List<({String kpi, List<KpiObjective> objectives})> kpiGroups(List<KpiObjective> objectives) {
  final order = <String>[];
  final byKey = <String, ({String kpi, List<KpiObjective> objectives})>{};
  for (final o in objectives) {
    final kpi = o.kpi.trim();
    final key = kpi.isEmpty ? 'o:${o.id}:${order.length}' : 'k:${kpi.toLowerCase()}';
    if (!byKey.containsKey(key)) {
      byKey[key] = (kpi: kpi, objectives: <KpiObjective>[]);
      order.add(key);
    }
    byKey[key]!.objectives.add(o);
  }
  return [for (final k in order) byKey[k]!];
}

// ── the Add Objectives form rows ──────────────────────────────────────────

/// The MOU list: the standard units, then "Custom" to type one ("Kg", "Hours") —
/// up to 20 characters (server utils/kpiStandard.js cleanUnit).
final stdMous = [for (final u in kpiUoms) if (u != 'Qty') u];
const customMouMax = 20;

/// One row of the Add Objectives form (client AddObjectivesModal.jsx blankRow / rowToBody).
class ObjectiveDraft {
  ObjectiveDraft({
    this.gid = 0,
    this.kpi = '',
    this.objective = '',
    this.source = 'manual',
    this.unit = '',
    this.direction = 'up',
    String? rollup,
    Set<String>? processes,
    this.okQtyUom = 'Qty',
    this.target = '',
    this.targetUom = 'Qty',
    this.baseline = '',
    this.baselineUom = 'Qty',
    this.targetPeriod = 'Monthly',
    this.owner = '',
    this.remarks = '',
    this.customMou = false,
  })  : rollup = rollup ?? defaultRollup(unit),
        processes = processes ?? <String>{};

  /// "Custom" was picked: the MOU is typed, not chosen from the list.
  bool customMou;
  bool get isCustomMou => customMou || (manual && unit.isNotEmpty && !stdMous.contains(unit));

  /// Pick a standard MOU, or null for "Custom" (then [typeMou]).
  void pickMou(String? u) {
    customMou = u == null;
    unit = u ?? '';
    rollup = u == null ? 'sum' : defaultRollup(u);
  }

  void typeMou(String text) {
    customMou = true;
    unit = text.length > customMouMax ? text.substring(0, customMouMax) : text;
    rollup = defaultRollup(unit.trim());
  }

  /// Add form: the KPI block the row sits in, and that block's KPI.
  int gid;
  String kpi;
  String objective;
  String source;
  String unit;
  String direction;
  String rollup;
  Set<String> processes;
  String okQtyUom;
  String target;
  String targetUom;
  String baseline;
  String baselineUom;
  String targetPeriod;
  String owner;
  String remarks;

  bool get manual => source == 'manual';

  factory ObjectiveDraft.from(KpiObjective o) => ObjectiveDraft(
        kpi: o.kpi,
        objective: o.objective,
        source: o.manual ? 'manual' : 'entries',
        unit: o.manual ? o.unit : 'Nos.',
        direction: o.direction,
        rollup: o.rollup,
        processes: {for (final p in o.processes) p.id},
        okQtyUom: o.okQtyUom,
        target: o.target.value == null ? '' : _plain(o.target.value!),
        targetUom: o.target.uom,
        baseline: o.baseline.value == null ? '' : _plain(o.baseline.value!),
        baselineUom: o.baseline.uom,
        targetPeriod: o.targetPeriod,
        owner: o.owner,
        remarks: o.remarks,
      );

  ObjectiveDraft copy({bool blankName = false}) => ObjectiveDraft(
        gid: gid,
        kpi: kpi,
        objective: blankName ? '' : objective,
        source: source,
        unit: unit,
        direction: direction,
        rollup: rollup,
        processes: {...processes},
        okQtyUom: okQtyUom,
        target: target,
        targetUom: targetUom,
        baseline: baseline,
        baselineUom: baselineUom,
        targetPeriod: targetPeriod,
        owner: owner,
        remarks: remarks,
        customMou: customMou,
      );

  /// What's wrong with the row before it's sent, or null.
  String? get problem {
    if (objective.trim().isEmpty) return 'Type the objective';
    if (!manual && processes.isEmpty) return 'Tick at least one process — its OK Qty is what the objective counts';
    if (manual && unit.trim().isEmpty) return customMou ? 'Type the MOU — e.g. Kg, Hours' : 'Pick the MOU — %, Nos., Ratio, Rs, Days, Yes/No or Custom';
    if (target.trim().isEmpty) return 'Type the Target — Achievement is measured against it';
    for (final (label, v) in [('Target', target), ('Baseline', baseline)]) {
      if (v.trim().isEmpty) continue;
      final n = double.tryParse(v.trim());
      if (n == null || n < 0) return '$label must be a number of 0 or more';
      if (manual && unit == 'Yes/No' && n != 0 && n != 1) return '$label: a Yes/No figure is 1 (Yes) or 0 (No)';
      final bad = mouProblem(n, manual ? unit : (label == 'Target' ? targetUom : baselineUom));
      if (bad != null) return '$label: $bad';
    }
    return null;
  }

  /// The body the server's pickObjective reads.
  Map<String, dynamic> toBody() {
    final unit = manual ? this.unit.trim() : 'Qty';
    return {
        'kpi': kpi.trim(),
        'objective': objective.trim(),
        'source': source,
        'unit': unit,
        'direction': manual ? direction : 'up',
        'rollup': manual ? rollup : 'sum',
        'processes': manual ? <String>[] : processes.toList(),
        'okQtyUom': manual ? unit : okQtyUom,
        'target': {'value': target.trim(), 'uom': manual ? unit : targetUom},
        'baseline': {'value': baseline.trim(), 'uom': manual ? unit : baselineUom},
        'targetPeriod': targetPeriod,
        'owner': owner.trim(),
        'remarks': remarks.trim(),
      };
  }
}

/// The first row that's wrong, with its message — or null when all pass (a name typed twice counts).
(int, String)? draftsProblem(List<ObjectiveDraft> rows, {bool needKpi = false}) {
  for (var i = 0; i < rows.length; i++) {
    if (needKpi && rows[i].kpi.trim().isEmpty) return (i, 'Type the KPI');
    final p = rows[i].problem;
    if (p != null) return (i, p);
  }
  final names = [for (final r in rows) r.objective.trim().toLowerCase()];
  for (var i = 0; i < names.length; i++) {
    if (names.indexOf(names[i]) != i) return (i, '"${rows[i].objective.trim()}" is typed twice');
  }
  return null;
}

/// A department card's small facts: months filled of N×12, and how many objectives are on track / near / behind.
({int filled, int onTrack, int near, int behind, int total}) departmentFacts(Iterable<KpiObjective> objectives) {
  final list = objectives.toList();
  return (
    filled: list.fold<int>(0, (a, o) => a + o.monthsWithData),
    onTrack: list.where((o) => o.yearStatus == 'On track').length,
    near: list.where((o) => o.yearStatus == 'Near').length,
    behind: list.where((o) => o.yearStatus == 'Behind').length,
    total: list.length * 12,
  );
}

/// How many department cards fit side by side.
int departmentColumns(double width) => width < 360 ? 1 : width < 600 ? 2 : width < 900 ? 3 : 4;

// ── the dashboard's groups ────────────────────────────────────────────────

/// A department with its objectives for the year (and its summary line, when the server sent one).
class KpiGroup {
  const KpiGroup({required this.department, required this.objectives, this.summary});
  final KpiDepartment department;
  final List<KpiObjective> objectives;
  final DepartmentSummary? summary;
}

/// Objectives under their department, in the departments' order; a department with none still gets a group.
List<KpiGroup> groupByDepartment(Iterable<KpiObjective> objectives, Iterable<KpiDepartment> departments, Iterable<DepartmentSummary> byDepartment) {
  final summary = {for (final d in byDepartment) d.id: d};
  return [
    for (final d in departments)
      KpiGroup(department: d, summary: summary[d.id], objectives: [for (final o in objectives) if (o.departmentId == d.id) o]),
  ];
}

/// KPI › Who can see / Who can edit: the logins picked for one department.
/// An editor sees it too — picking an editor adds them to "see", and taking
/// someone off "see" takes them off "edit". Fixed logins (Super Admin / Full
/// access, the Employee record) are never stored here.
class KpiAccessDraft {
  KpiAccessDraft({Set<String>? viewers, Set<String>? editors})
      : editors = {...?editors},
        viewers = {...?viewers, ...?editors};
  final Set<String> viewers;
  final Set<String> editors;

  void setViewers(Iterable<String> ids) {
    viewers
      ..clear()
      ..addAll(ids);
    editors.removeWhere((id) => !viewers.contains(id));
  }

  void setEditors(Iterable<String> ids) {
    editors
      ..clear()
      ..addAll(ids);
    viewers.addAll(editors);
  }
}
