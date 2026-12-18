import '../../core/api/api_client.dart';
import '../../core/api/endpoints.dart';
import 'company_figures.dart';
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
      editableDepartmentIds: r['editableDepartmentIds'] is List ? [for (final d in r['editableDepartmentIds'] as List) '$d'] : null,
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

  Future<void> deleteObjective(String id) => Api.delete(Endpoints.kpiObjectiveById(id));

  /// KPI › Who can see (Super Admin / Full access): every active login and whether it sees the department.
  Future<List<KpiAccessPerson>> departmentAccess(String departmentId) async {
    final r = await Api.get(Endpoints.kpiDepartmentAccess(departmentId));
    final data = r['data'] as Map? ?? const {};
    return [for (final p in (data['people'] as List? ?? const [])) if (p is Map) KpiAccessPerson.from(p)];
  }

  /// The logins picked to see the department's KPI, and those picked to edit it.
  Future<String> saveDepartmentAccess(String departmentId, {required List<String> viewerIds, required List<String> editorIds}) async {
    final r = await Api.put(Endpoints.kpiDepartmentAccess(departmentId), body: {'viewerIds': viewerIds, 'editorIds': editorIds});
    return '${r['message'] ?? 'Saved'}';
  }

  Future<CompanySummary> company(int year) async {
    final r = await Api.get(Endpoints.kpiCompany, query: {'year': year});
    return CompanySummary.from(r['data'] as Map? ?? const {});
  }

  /// The boxes typed on the Company Level Objective sheet: [{ month, values: { key: rupees|null } }]
  /// (null clears); returns the server's message.
  Future<String> saveCompanyFigures(int year, List<Map<String, dynamic>> months) async {
    final r = await Api.put(Endpoints.kpiCompanyMonthlyBulk, body: {'year': year, 'months': months});
    return '${r['message'] ?? 'Figures saved'}';
  }

  /// The pencil: a Company Level Objective figure's MOU; the sheet's own MOU clears the change.
  Future<String> saveCompanyFigureUnit(String key, String unit) async {
    final r = await Api.put(Endpoints.kpiCompanyFigure(key), body: {'unit': unit});
    return '${r['message'] ?? 'MOU saved'}';
  }

  /// Makes a department (Operator Management › Department) and returns its id.
  Future<String?> addDepartment(String name, String remark) async {
    final r = await Api.post(Endpoints.departments, body: {'departmentName': name, 'remark': remark, 'isActive': true});
    final d = r['data'];
    return d is Map && d['_id'] != null ? '${d['_id']}' : null;
  }

  /// Removes a department from the KPI page and every department dropdown (the
  /// server deactivates it the first time; Operator Management › Department can
  /// make it Active again or delete it for good). Its objectives stay stored.
  /// Delete Department on the KPI page: off this login's page only — others still see it.
  Future<void> deleteDepartment(String id) => Api.post(Endpoints.kpiDepartmentHide(id));

  /// Active processes for the objective form: [{ _id, processName }].
  Future<List<KpiProcessRef>> processes() async {
    final r = await Api.get(Endpoints.processes);
    return [
      for (final p in (r['data'] as List? ?? const []))
        if (p is Map && p['isActive'] != false) KpiProcessRef('${p['_id']}', '${p['processName'] ?? ''}'),
    ];
  }
}
