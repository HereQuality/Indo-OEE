/// KPI and Company Level Objective — what the server sends (controllers/kpi.controller.js).
library;

const kpiMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The units a figure can be in (server/utils/kpiStandard.js UNITS). An entries
// objective (OK Qty from the data entries) uses Qty / %; a typed one any of them.
const kpiUoms = ['Qty', '%', 'Nos.', 'Ratio', 'Rs', 'Days', 'Yes/No'];
const kpiEntryUoms = ['Qty', '%'];
const kpiSources = ['manual', 'entries'];
const kpiDirections = ['up', 'down'];
const kpiRollups = ['sum', 'avg'];

/// A % / ratio / day-count / yes-no averages over the year; a count or an amount adds up.
String defaultRollup(String unit) => const ['%', 'Ratio', 'Days', 'Yes/No'].contains(unit) ? 'avg' : 'sum';
const kpiTargetPeriods = ['Monthly', 'Yearly'];

double? _num(dynamic v) {
  if (v == null || v == '') return null;
  final n = v is num ? v.toDouble() : double.tryParse('$v');
  return n;
}

String _str(dynamic v) => v == null ? '' : '$v';

/// A unit as the server sends it: a standard one, or a custom one typed on the
/// form ("Kg", "Hours") — up to 20 characters (server utils/kpiStandard.js cleanUnit).
String _unit(dynamic v) {
  final t = v == null ? '' : '$v'.trim();
  return t.isEmpty || t.length > 20 ? 'Qty' : t;
}

/// A value with its own unit: "Qty" (a count) or "%".
class Measure {
  const Measure({this.value, this.uom = 'Qty'});
  final double? value;
  final String uom;

  factory Measure.from(dynamic j) {
    if (j is! Map) return const Measure();
    return Measure(value: _num(j['value']), uom: _unit(j['uom']));
  }
  Map<String, dynamic> toJson() => {'value': value ?? '', 'uom': uom};
}

class KpiMonth {
  const KpiMonth({required this.month, required this.okQty, required this.cumulative, this.value, this.rejectedQty = 0, this.qualityPct, this.pctOfTarget, this.status, this.source});
  final int month;
  /// The month's figure (OK Qty, or the typed figure); null when the month is blank.
  final double? value;
  final double okQty;
  final double rejectedQty;
  /// OK ÷ (OK + Rejected) from the entries; null when nothing was produced or the month came from Excel.
  final double? qualityPct;
  final double cumulative;
  final double? pctOfTarget;
  final String? status;
  /// "entries" | "manual" (typed) | "auto" (the software's own figure, server utils/kpiAuto.js) | "excel" | null
  final String? source;

  bool get has => value != null;
  bool get auto => source == 'auto';

  factory KpiMonth.from(Map j) => KpiMonth(
        month: (_num(j['month']) ?? 0).toInt(),
        value: j.containsKey('value') ? _num(j['value']) : ((_num(j['okQty']) ?? 0) > 0 ? _num(j['okQty']) : null),
        okQty: _num(j['okQty']) ?? 0,
        rejectedQty: _num(j['rejectedQty']) ?? 0,
        qualityPct: _num(j['qualityPct']),
        cumulative: _num(j['cumulative']) ?? 0,
        pctOfTarget: _num(j['pctOfTarget']),
        status: j['status'] == null ? null : '${j['status']}',
        source: j['source'] == null ? null : '${j['source']}',
      );
}

class KpiProcessRef {
  const KpiProcessRef(this.id, this.name);
  final String id;
  final String name;
}

class KpiObjective {
  const KpiObjective({
    required this.id,
    required this.objective,
    this.kpi = '',
    required this.departmentId,
    required this.departmentName,
    required this.year,
    required this.processes,
    required this.baseline,
    required this.target,
    required this.targetPeriod,
    required this.okQtyUom,
    required this.owner,
    required this.remarks,
    required this.createdByName,
    required this.months,
    required this.yearOkQty,
    required this.yearPct,
    required this.yearStatus,
    this.yearRejectedQty = 0,
    this.yearQualityPct,
    this.source = 'entries',
    this.unit = 'Qty',
    this.direction = 'up',
    this.rollup = 'sum',
    this.yearValue,
    this.monthsWithData = 0,
    this.autoLabel,
  });

  final String id;
  final String objective;
  /// The KPI over the objective ("PO Compliance"); '' for an older objective without one.
  final String kpi;
  final String departmentId;
  final String departmentName;
  final int year;
  /// "entries": OK Qty summed from the processes' data entries · "manual": typed each month.
  final String source;
  /// A typed objective's unit, which way is good ("up" / "down") and how the year adds up ("sum" / "avg").
  final String unit;
  final String direction;
  final String rollup;
  /// The year's figure: the OK Qty total, or a typed objective's sum / average (null = no figure yet).
  final double? yearValue;
  final int monthsWithData;
  final List<KpiProcessRef> processes;
  final Measure baseline;
  final Measure target;
  final String targetPeriod;
  final String okQtyUom;
  final String owner;
  final String remarks;
  final String createdByName;
  final List<KpiMonth> months;
  final double yearOkQty;
  final double yearRejectedQty;
  final double? yearQualityPct;
  final double? yearPct;
  final String? yearStatus;
  /// Where a typed objective's untyped months are filled from — the software's own
  /// figure of the same name and logic ("Company Level Objective › Sales"); null = typed only.
  final String? autoLabel;

  bool get yearly => targetPeriod == 'Yearly';
  bool get manual => source == 'manual';
  bool get lowerIsBetter => manual && direction == 'down';
  /// A % target is measured on Quality %, a Qty target on OK Qty.
  bool get pctTarget => !manual && target.uom == '%';
  /// The figure's unit: a typed one's own, an entries one in Qty (or Quality %).
  String get figureUnit => manual ? unit : (okQtyUom == '%' ? '%' : 'Qty');

  /// The month's figure exactly as the Sheet shows it (an entries objective in % shows
  /// its Quality %) — the graphs draw this, so Sheet and Graph always agree.
  double? figure(KpiMonth m) => !m.has ? null : (!manual && okQtyUom == '%' ? m.qualityPct : (m.value ?? m.okQty));

  factory KpiObjective.from(Map j) {
    final dept = j['department'];
    final procs = (j['processes'] as List? ?? const []);
    return KpiObjective(
      id: _str(j['_id']),
      objective: _str(j['objective']),
      kpi: _str(j['kpi']).trim(),
      departmentId: dept is Map ? _str(dept['_id']) : _str(dept),
      departmentName: dept is Map ? _str(dept['departmentName']) : '',
      year: (_num(j['year']) ?? 0).toInt(),
      processes: [for (final p in procs) if (p is Map) KpiProcessRef(_str(p['_id']), _str(p['processName'])) else KpiProcessRef(_str(p), '')],
      baseline: Measure.from(j['baseline']),
      target: Measure.from(j['target']),
      targetPeriod: kpiTargetPeriods.contains(j['targetPeriod']) ? '${j['targetPeriod']}' : 'Monthly',
      okQtyUom: _unit(j['okQtyUom']),
      owner: _str(j['owner']),
      remarks: _str(j['remarks']),
      createdByName: _str(j['createdByName']),
      months: [for (final m in (j['months'] as List? ?? const [])) if (m is Map) KpiMonth.from(m)],
      yearOkQty: _num(j['yearOkQty']) ?? 0,
      yearRejectedQty: _num(j['yearRejectedQty']) ?? 0,
      yearQualityPct: _num(j['yearQualityPct']),
      yearPct: _num(j['yearPct']),
      yearStatus: j['yearStatus'] == null ? null : '${j['yearStatus']}',
      source: j['source'] == 'manual' ? 'manual' : 'entries',
      unit: _unit(j['unit']),
      direction: j['direction'] == 'down' ? 'down' : 'up',
      rollup: j['rollup'] == 'avg' ? 'avg' : 'sum',
      yearValue: _num(j['yearValue']),
      monthsWithData: (_num(j['monthsWithData']) ?? 0).toInt(),
      autoLabel: j['auto'] is Map && _str(j['auto']['label']).isNotEmpty ? _str(j['auto']['label']) : null,
    );
  }
}

class KpiDepartment {
  const KpiDepartment(this.id, this.name);
  final String id;
  final String name;
}

/// How one department's year stands (the "Departments at a glance" lines).
class DepartmentSummary {
  const DepartmentSummary({required this.id, required this.name, required this.objectives, required this.onTrack, required this.near, required this.behind, required this.okQty, this.avgPct, this.noData = 0});
  final String id;
  final String name;
  final int objectives;
  final int onTrack;
  final int near;
  final int behind;
  final int noData;
  final double okQty;
  final double? avgPct;

  String? get status => avgPct == null ? null : avgPct! >= 100 ? 'On track' : avgPct! >= 80 ? 'Near' : 'Behind';

  factory DepartmentSummary.from(Map j) => DepartmentSummary(
        id: _str(j['_id']),
        name: _str(j['departmentName']),
        objectives: (_num(j['objectives']) ?? 0).toInt(),
        onTrack: (_num(j['onTrack']) ?? 0).toInt(),
        near: (_num(j['near']) ?? 0).toInt(),
        behind: (_num(j['behind']) ?? 0).toInt(),
        noData: (_num(j['noData']) ?? 0).toInt(),
        okQty: _num(j['okQty']) ?? 0,
        avgPct: _num(j['avgPct']),
      );
}

class KpiPage {
  const KpiPage({required this.objectives, required this.departments, required this.canAddAnyDepartment, this.byDepartment = const [], this.units = kpiUoms, this.editableDepartmentIds});
  final List<KpiObjective> objectives;
  final List<KpiDepartment> departments;
  final bool canAddAnyDepartment;
  final List<DepartmentSummary> byDepartment;
  final List<String> units;
  /// KPI › Who can edit: null = this login may change every department it sees;
  /// else the ids it may change (the others it was only picked to see).
  final List<String>? editableDepartmentIds;

  bool mayChange(String departmentId) => editableDepartmentIds == null || editableDepartmentIds!.contains(departmentId);
  List<KpiDepartment> get editableDepartments => [for (final d in departments) if (mayChange(d.id)) d];
}

/// One login in KPI › Who can see (GET /kpi/departments/:id/access).
class KpiAccessPerson {
  const KpiAccessPerson({required this.id, required this.name, this.code = '', this.username = '', this.role = '', this.seesAll = false, this.fromRecord = false, this.granted = false, this.canEdit = false});
  final String id;
  final String name;
  final String code;
  final String username;
  final String role;
  final bool seesAll;
  final bool fromRecord;
  /// Picked in Who can see (or Who can edit — an editor sees it too).
  final bool granted;
  /// Picked in Who can edit.
  final bool canEdit;

  /// Sees and edits it whatever is picked: Super Admin / Full access, or the Employee record.
  bool get locked => seesAll || fromRecord;

  factory KpiAccessPerson.from(Map p) => KpiAccessPerson(
        id: '${p['_id']}',
        name: '${p['employeeName'] ?? ''}',
        code: '${p['employeeCode'] ?? ''}',
        username: '${p['username'] ?? ''}',
        role: '${p['role'] ?? ''}',
        seesAll: p['seesAll'] == true,
        fromRecord: p['fromRecord'] == true,
        granted: p['granted'] == true,
        canEdit: p['canEdit'] == true,
      );
}
