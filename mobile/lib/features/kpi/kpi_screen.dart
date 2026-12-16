import 'package:flutter/material.dart';

import '../../app/app_scaffold.dart';
import '../../core/api/api_client.dart' show ApiException;
import '../../core/theme/app_colors.dart';
import '../../core/utils/alerts.dart';
import '../../core/widgets/page_permissions.dart';
import '../../core/widgets/states.dart';
import '../../models/menu_models.dart';
import 'kpi_access_sheet.dart';
import 'kpi_department_screen.dart';
import 'kpi_logic.dart';
import 'kpi_models.dart';
import 'kpi_objectives_form.dart';
import 'kpi_repository.dart';
import 'kpi_widgets.dart';

/// Data Entry › KPI — the company's KPI sheet, on the screen (mirrors
/// client/src/pages/Kpi.jsx). The front is the departments side by side, one
/// card each with its objectives' facts for the year; tapping a card opens that
/// department's own page ([KpiDepartmentScreen]: Dashboard | Sheet | Graph).
/// Someone with exactly one department lands on its page straight away.
///
/// Excel upload / download stay on the website.
class KpiScreen extends StatefulWidget {
  const KpiScreen({super.key});
  @override
  State<KpiScreen> createState() => _KpiScreenState();
}

const _help = [
  "Each card is a department; tap it to open its objectives. Each department's own people fill its sheet; Super Admin and Full access users see every department.",
  "On a department's page: Dashboard lists its objectives — type the picked month's figure in the box and it saves by itself. Sheet is the KPI sheet's layout, a row per month and a column per objective; its Save bar sends every change together. Graph draws the picked objectives.",
  'Add Objective: pick the department first, then type one objective or many (Add another) and save them together. Say where the figure comes from — typed each month (a %, Nos., Ratio, ₹, Days or Yes/No) or the OK Qty of ticked processes — which way is better, and the Target.',
  'Achievement: higher is better → Figure ÷ Target; lower is better → on track at or under the target, else Target ÷ Figure. On track from 100%, Near from 80%, Behind below. A % or Ratio averages over the year; a count or amount adds up.',
  "Load from KPI sheet makes the departments and objectives of the company's KPI sheet that aren't there yet — safe to run every new year. Nothing that exists is changed.",
  "Delete Department (on a department's page, Super Admin / Full access) takes it off this page and every department dropdown at once; its objectives and typed figures stay stored, hidden with it. Operator Management › Department can make it Active again, or delete it there a second time to remove it for good.",
  'Excel: old sheets are loaded with Upload Excel on the website. Downloads are there too, one per list — a department sheet or the dashboard list. The app has no download of its own.',
];

class _KpiScreenState extends State<KpiScreen> {
  final _repo = const KpiRepository();
  int _year = DateTime.now().year;
  KpiPage? _page;
  String? _error;
  bool _loading = true;
  bool _jumped = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  /// Delete a department from this login's KPI page only — everyone else still sees it.
  Future<void> _deleteDepartment(KpiDepartment d, KpiPage page) async {
    final done = await showDialog<bool>(
      context: context,
      builder: (_) => KpiDeleteDepartmentDialog(name: d.name, year: _year, objectives: page.objectives.where((o) => o.departmentId == d.id).length, onDelete: () => _repo.deleteDepartment(d.id)),
    );
    if (done != true || !mounted) return;
    Alerts.success('${d.name} deleted from your KPI page');
    await _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final page = await _repo.objectives(_year);
      if (!mounted) return;
      setState(() {
        _page = page;
        _error = null;
      });
      // Exactly one department: its page is the KPI page — open it, back leaves KPI.
      if (!_jumped && page.departments.length == 1 && !page.canAddAnyDepartment) {
        _jumped = true;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) Navigator.pushReplacement(context, _route(page.departments.first.id));
        });
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not load KPI objectives');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  List<int> get _years {
    final y = DateTime.now().year;
    return {..._page?.objectives.map((o) => o.year) ?? const <int>[], y + 1, y, y - 1, y - 2, y - 3}.toList()..sort();
  }

  /// The department page keeps this screen's permissions (an inherited widget doesn't cross a route).
  MaterialPageRoute<bool> _route(String departmentId) {
    final perms = PagePermissions.of(context);
    return MaterialPageRoute<bool>(builder: (_) => PagePermissions(perms: perms, child: KpiDepartmentScreen(departmentId: departmentId, year: _year)));
  }

  Future<void> _open(KpiDepartment d) async {
    final changed = await Navigator.push<bool>(context, _route(d.id));
    if (changed == true && mounted) _load();
  }

  Future<void> _addObjective({KpiDepartment? department}) async {
    final saved = await KpiObjectivesForm.open(context, repo: _repo, page: _page!, year: _year, departmentId: department?.id ?? '');
    if (saved) await _load();
  }

  Future<void> _addDepartment() async {
    final name = TextEditingController();
    final remark = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add Department'),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(controller: name, autofocus: true, decoration: const InputDecoration(labelText: 'Department name *', hintText: 'e.g. Production, Quality, Sales')),
          const SizedBox(height: 8),
          TextField(controller: remark, decoration: const InputDecoration(labelText: 'Remark')),
          const SizedBox(height: 8),
          Text('Saved in Operator Management › Department and opened here at once.', style: TextStyle(fontSize: 12, color: Theme.of(ctx).colorScheme.onSurfaceVariant)),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Add Department')),
        ],
      ),
    );
    if (ok != true) return;
    if (name.text.trim().isEmpty) return Alerts.error('Type the department name');
    try {
      final id = await _repo.addDepartment(name.text.trim(), remark.text.trim());
      Alerts.success('Department "${name.text.trim()}" added');
      await _load();
      if (id != null && mounted) {
        final changed = await Navigator.push<bool>(context, _route(id));
        if (changed == true && mounted) _load();
      }
    } on ApiException catch (e) {
      Alerts.error(e.message);
    }
  }

  /// "Load from KPI sheet": show what's missing across every department, then add it.
  Future<void> _loadStandard() async {
    final KpiStandardPlan plan;
    try {
      plan = await _repo.standardPlan(_year);
    } on ApiException catch (e) {
      return Alerts.error(e.message);
    }
    if (!mounted) return;
    final byDept = plan.byDepartment;
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) {
        final muted = TextStyle(fontSize: 12, color: Theme.of(ctx).colorScheme.onSurfaceVariant);
        return AlertDialog(
          title: Text('Load from the KPI sheet · $_year'),
          content: SizedBox(
            width: 420,
            child: plan.isEmpty
                ? Text('Everything from the KPI sheet is already there for $_year.', style: const TextStyle(color: AppColors.ok))
                : ListView(shrinkWrap: true, children: [
                    Text("The company's KPI sheet has ${plan.setDepartments} departments and ${plan.setObjectives} objectives. This adds what isn't there yet for $_year — nothing that exists is changed:", style: const TextStyle(fontSize: 13)),
                    if (plan.departments.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text('${plan.departments.length} new department${plan.departments.length == 1 ? '' : 's'}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                      Wrap(spacing: 4, runSpacing: 4, children: [for (final d in plan.departments) UnitChip(d)]),
                    ],
                    if (plan.objectives.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text('${plan.objectives.length} new objective${plan.objectives.length == 1 ? '' : 's'}, typed each month, with no target yet', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                      for (final e in byDept.entries) Padding(padding: const EdgeInsets.only(top: 4), child: Text('${e.key}: ${e.value.map((o) => '${o.objective} (${o.unit})').join(', ')}', style: const TextStyle(fontSize: 12))),
                      const SizedBox(height: 8),
                      Text("Set each objective's Target afterwards with its Edit button — until then its figures are tracked without a status.", style: muted),
                    ],
                  ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: plan.isEmpty ? null : () => Navigator.pop(ctx, true), child: const Text('Add them')),
          ],
        );
      },
    );
    if (go != true) return;
    try {
      Alerts.success(await _repo.applyStandard(_year));
      await _load();
    } on ApiException catch (e) {
      Alerts.error(e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = PagePermissions.of(context);
    final page = _page;
    final canLoadStandard = perms.create && page != null && (page.canAddAnyDepartment ? page.standard.total > 0 : page.standard.objectives > 0);
    return AppScaffold(
      title: 'KPI',
      actions: [
        if (canLoadStandard) IconButton(tooltip: 'Load from KPI sheet', onPressed: _loadStandard, icon: const Icon(Icons.cloud_download_outlined)),
        if (page?.canAddAnyDepartment == true) IconButton(tooltip: 'Add Department', onPressed: _addDepartment, icon: const Icon(Icons.domain_add_outlined)),
        IconButton(tooltip: 'Refresh', onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh)),
      ],
      body: _error != null && page == null
          ? ErrorView(message: _error!, onRetry: _load)
          : page == null
              ? const LoadingView()
              : RefreshIndicator(onRefresh: _load, child: _body(context, page, perms)),
    );
  }

  Widget _body(BuildContext context, KpiPage page, PagePerms perms) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 13, color: s.onSurfaceVariant);
    return ListView(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 96),
      children: [
        Text('Department objectives, month by month — the KPI sheet on the screen', style: muted),
        const HowItWorks(items: _help),
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            const FieldCaption('Year'),
            YearStepper(years: _years, value: _year, onChanged: (y) { setState(() => _year = y); _load(); }),
          ]),
          const SizedBox(width: 16),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Text(
                page.departments.isEmpty
                    ? (page.canAddAnyDepartment ? "No department yet — tap the Load from KPI sheet icon for the company's ten, or Add Department." : 'No department on your Employee record yet — ask the Super Admin.')
                    : '${page.departments.length} department${page.departments.length == 1 ? '' : 's'} · ${page.objectives.length} objective${page.objectives.length == 1 ? '' : 's'} in $_year — tap a department to open its objectives',
                style: muted,
              ),
            ),
          ),
        ]),
        const SizedBox(height: 12),
        LayoutBuilder(builder: (context, c) {
          final cols = departmentColumns(c.maxWidth);
          final w = (c.maxWidth - (cols - 1) * 10) / cols;
          return Wrap(spacing: 10, runSpacing: 10, children: [
            for (final d in page.departments)
              SizedBox(
                width: w,
                child: _DepartmentCard(
                  department: d,
                  year: _year,
                  objectives: [for (final o in page.objectives) if (o.departmentId == d.id) o],
                  onOpen: () => _open(d),
                  onAdd: perms.create && page.mayChange(d.id) ? () => _addObjective(department: d) : null,
                  onDelete: perms.delete ? () => _deleteDepartment(d, page) : null,
                  onAccess: page.canAddAnyDepartment ? () => showModalBottomSheet<bool>(context: context, isScrollControlled: true, showDragHandle: true, builder: (_) => KpiAccessSheet(department: d, repo: _repo)) : null,
                ),
              ),
          ]);
        }),
      ],
    );
  }
}

/// One department: name, objective count and the year's small facts; tap to open its page.
class _DepartmentCard extends StatelessWidget {
  const _DepartmentCard({required this.department, required this.year, required this.objectives, required this.onOpen, this.onAdd, this.onAccess, this.onDelete});
  final KpiDepartment department;
  final int year;
  final List<KpiObjective> objectives;
  final VoidCallback onOpen;
  final VoidCallback? onAdd;
  /// Opens KPI › Who can see / edit (Super Admin / Full access only).
  final VoidCallback? onAccess;
  /// Delete from this login's KPI page only (null when Manage Role gives no delete).
  final VoidCallback? onDelete;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    final f = departmentFacts(objectives);
    return Material(
      color: s.surface,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        onTap: onOpen,
        borderRadius: BorderRadius.circular(12),
        child: Container(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 10),
          decoration: BoxDecoration(border: Border.all(color: s.outlineVariant), borderRadius: BorderRadius.circular(12)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Container(
                width: 34,
                height: 34,
                clipBehavior: Clip.antiAlias,
                decoration: BoxDecoration(color: Colors.white, border: Border.all(color: s.outlineVariant), borderRadius: BorderRadius.circular(8)),
                child: Image.asset('assets/images/indo-mark.png', fit: BoxFit.contain),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(department.name, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14), maxLines: 2, overflow: TextOverflow.ellipsis),
                  Text('${objectives.length} objective${objectives.length == 1 ? '' : 's'} · $year', style: muted),
                ]),
              ),
              if (onAccess != null)
                IconButton(
                  key: ValueKey('kpi/access/${department.id}'),
                  tooltip: 'Who can see / edit ${department.name}',
                  onPressed: onAccess,
                  visualDensity: VisualDensity.compact,
                  icon: const Icon(Icons.edit_outlined, size: 18, color: AppColors.brand600),
                ),
              if (onDelete != null)
                IconButton(
                  key: ValueKey('kpi/delete-department/${department.id}'),
                  tooltip: 'Delete ${department.name} from your KPI page',
                  onPressed: onDelete,
                  visualDensity: VisualDensity.compact,
                  icon: const Icon(Icons.delete_outline, size: 18, color: AppColors.critical),
                ),
              Icon(Icons.chevron_right, size: 18, color: s.onSurfaceVariant),
            ]),
            const SizedBox(height: 10),
            if (objectives.isEmpty) ...[
              Text('No objective yet', style: muted),
              if (onAdd != null)
                InkWell(
                  onTap: onAdd,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(mainAxisSize: MainAxisSize.min, children: const [
                      Icon(Icons.add, size: 16, color: AppColors.brand600),
                      SizedBox(width: 2),
                      Text('Add Objective', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: AppColors.brand600)),
                    ]),
                  ),
                ),
            ] else
              Wrap(spacing: 10, runSpacing: 4, children: [
                Text('${f.filled} / ${f.total} months filled', style: muted),
                Text('${f.onTrack} on track', style: const TextStyle(fontSize: 12, color: AppColors.ok)),
                Text('${f.near} near', style: const TextStyle(fontSize: 12, color: AppColors.warn)),
                Text('${f.behind} behind', style: const TextStyle(fontSize: 12, color: AppColors.critical)),
              ]),
          ]),
        ),
      ),
    );
  }
}
