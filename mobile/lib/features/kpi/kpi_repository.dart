import '../../core/api/api_client.dart';
import '../../core/api/endpoints.dart';
import 'kpi_models.dart';

/// KPI and Company Level Objective calls (routes/kpi.routes.js).
class KpiRepository {
  const KpiRepository();

  Future<KpiPage> objectives(int year) async {
    final r = await Api.get(Endpoints.kpiObjectives, query: {'year': year});
    return KpiPage(
      objectives: [for (final o in (r['data'] as List? ?? const [])) if (o is Map) KpiObjective.from(o)],
      departments: [
        for (final d in (r['departments'] as List? ?? const []))
          if (d is Map) KpiDepartment('${d['_id']}', '${d['departmentName'] ?? ''}'),
      ],
      canAddAnyDepartment: r['canAddAnyDepartment'] == true,
      byDepartment: [for (final d in (r['byDepartment'] as List? ?? const [])) if (d is Map) DepartmentSummary.from(d)],
      units: r['units'] is List && (r['units'] as List).isNotEmpty ? [for (final u in r['units'] as List) '$u'] : kpiUoms,
      standard: KpiStandardMissing.from(r['standard']),
    );
  }

  Future<void> saveObjective(Map<String, dynamic> body, {String? id}) =>
      id == null ? Api.post(Endpoints.kpiObjectives, body: body) : Api.put(Endpoints.kpiObjectiveById(id), body: body);

  /// Many objectives of one department at once; returns the server's message.
  Future<String> createObjectives(String department, int year, List<Map<String, dynamic>> objectives) async {
    final r = await Api.post(Endpoints.kpiObjectivesBulk, body: {'department': department, 'year': year, 'objectives': objectives});
    return '${r['message'] ?? '${objectives.length} objectives added'}';
  }

  /// The figures typed on the sheet grid: [{ id, month, value }] (null clears).
  Future<String> saveMonthly(List<Map<String, dynamic>> values) async {
    final r = await Api.put(Endpoints.kpiObjectivesMonthly, body: {'values': values});
    return '${r['message'] ?? 'Saved'}';
  }

  /// What the company's standard set (the KPI sheet) would still add for the year.
  Future<KpiStandardPlan> standardPlan(int year, {String? department}) async {
    final r = await Api.get(Endpoints.kpiObjectivesStandard, query: {'year': year, if (department != null && department.isNotEmpty) 'department': department});
    return KpiStandardPlan.from(r['data'] as Map? ?? const {});
  }

  Future<String> applyStandard(int year, {String? department}) async {
    final r = await Api.post(Endpoints.kpiObjectivesStandard, body: {'year': year, if (department != null && department.isNotEmpty) 'department': department});
    return '${r['message'] ?? 'Loaded'}';
  }

  Future<void> deleteObjective(String id) => Api.delete(Endpoints.kpiObjectiveById(id));

  Future<CompanySummary> company(int year) async {
    final r = await Api.get(Endpoints.kpiCompany, query: {'year': year});
    return CompanySummary.from(r['data'] as Map? ?? const {});
  }

  Future<void> saveCompany(Map<String, dynamic> body, {String? id}) =>
      id == null ? Api.post(Endpoints.kpiCompany, body: body) : Api.put(Endpoints.kpiCompanyById(id), body: body);

  Future<void> deleteCompany(String id) => Api.delete(Endpoints.kpiCompanyById(id));

  /// One month's business figures: values keyed like [companyMetrics] (blank clears).
  Future<void> saveCompanyMonthly(int year, int month, Map<String, String> values) =>
      Api.put(Endpoints.kpiCompanyMonthly, body: {'year': year, 'month': month, 'values': values});

  /// Makes a department (Operator Management › Department) and returns its id.
  Future<String?> addDepartment(String name, String remark) async {
    final r = await Api.post(Endpoints.departments, body: {'departmentName': name, 'remark': remark, 'isActive': true});
    final d = r['data'];
    return d is Map && d['_id'] != null ? '${d['_id']}' : null;
  }

  /// Removes a department from the KPI page and every department dropdown (the
  /// server deactivates it the first time; Operator Management › Department can
  /// make it Active again or delete it for good). Its objectives stay stored.
  Future<void> deleteDepartment(String id) => Api.delete(Endpoints.departmentById(id));

  /// Active processes for the objective form: [{ _id, processName }].
  Future<List<KpiProcessRef>> processes() async {
    final r = await Api.get(Endpoints.processes);
    return [
      for (final p in (r['data'] as List? ?? const []))
        if (p is Map && p['isActive'] != false) KpiProcessRef('${p['_id']}', '${p['processName'] ?? ''}'),
    ];
  }
}
