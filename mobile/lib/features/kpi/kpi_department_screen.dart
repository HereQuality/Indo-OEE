import 'package:flutter/material.dart';

import '../../app/app_scaffold.dart';
import '../../core/api/api_client.dart' show ApiException;
import '../../core/theme/app_colors.dart';
import '../../core/utils/alerts.dart';
import '../../core/widgets/page_permissions.dart';
import '../../core/widgets/states.dart';
import '../../models/menu_models.dart';
import 'kpi_access_sheet.dart';
import 'kpi_graph.dart';
import 'kpi_logic.dart';
import 'kpi_models.dart';
import 'kpi_objectives_form.dart';
import 'kpi_repository.dart';
import 'kpi_sheet.dart';
import 'kpi_widgets.dart';

/// One department's KPI page for a year (pushed from the KPI screen's department
/// cards): Date, Sheet | Graph — the
/// autosaving month boxes, the sheet grid with its Save bar, the graph picker.
/// Always exactly one department; the back arrow returns to the cards. Pops
/// `true` when something changed that the cards should reload (a department
/// deleted, objectives added).
class KpiDepartmentScreen extends StatefulWidget {
  const KpiDepartmentScreen({super.key, required this.departmentId, required this.year, this.month});
  final String departmentId;
  final int year;
  final int? month;
  @override
  State<KpiDepartmentScreen> createState() => _KpiDepartmentScreenState();
}


enum _View { sheet, graph }

class _KpiDepartmentScreenState extends State<KpiDepartmentScreen> {
  final _repo = const KpiRepository();
  late int _year = widget.year;
  late int _month = widget.month ?? DateTime.now().month;
  late String _departmentId = widget.departmentId;
  /// Something changed that the cards behind should know about.
  bool _changed = false;
  _View _view = _View.sheet;
  KpiPage? _page;
  String? _error;
  bool _loading = true;
  /// The sheet's unsaved cells: `{ "id:month": text }`.
  final Map<String, String> _edits = {};
  bool _savingCells = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final page = await _repo.objectives(_year);
      if (!mounted) return;
      setState(() {
        _page = page;
        _error = null;
        if (!page.departments.any((d) => d.id == _departmentId) && page.departments.isNotEmpty) _departmentId = page.departments.first.id;
      });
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

  List<KpiObjective> get _objectives => (_page?.objectives ?? const []).where((o) => o.departmentId == _departmentId).toList();
  KpiDepartment? get _department => _page?.departments.where((d) => d.id == _departmentId).firstOrNull;
  List<KpiGroup> get _groups {
    final p = _page;
    if (p == null) return const [];
    return groupByDepartment(p.objectives, p.departments, p.byDepartment).where((g) => g.department.id == _departmentId).toList();
  }

  // ── the sheet's typed cells ──
  List<CellChange> get _dirty => dirtyCells(_edits, _page?.objectives ?? const []);
  int get _badCells {
    final byId = {for (final o in _page?.objectives ?? const <KpiObjective>[]) o.id: o};
    return _dirty.where((c) => cellProblem(c.text ?? '', unitOf(byId[c.id]!)) != null).length;
  }

  void _onCell(KpiObjective o, int month, String text) => setState(() => _edits[cellKey(o.id, month)] = text);

  Future<void> _saveCells() async {
    final bad = _badCells;
    if (bad > 0) return Alerts.error('$bad cell${bad == 1 ? ' has' : 's have'} a value that isn\'t a number — fix the red cell${bad == 1 ? '' : 's'} first');
    final byId = {for (final o in _page!.objectives) o.id: o};
    setState(() => _savingCells = true);
    try {
      final message = await _repo.saveMonthly([for (final c in _dirty) cellBody(c.id, c.month, c.text, unitOf(byId[c.id]!))]);
      Alerts.success(message);
      _changed = true;
      _edits.clear();
      await _load();
    } on ApiException catch (e) {
      Alerts.error(e.message);
    } finally {
      if (mounted) setState(() => _savingCells = false);
    }
  }

  Future<void> _openForm({KpiObjective? existing, KpiDepartment? department}) async {
    final saved = await KpiObjectivesForm.open(context, repo: _repo, page: _page!, year: _year, departmentId: existing?.departmentId ?? department?.id ?? _departmentId, existing: existing);
    if (saved) {
      _changed = true;
      await _load();
    }
  }

  /// "Load from KPI sheet": show what's missing (for every department, or one), then add it.
  Future<void> _loadStandard([KpiDepartment? department]) async {
    final KpiStandardPlan plan;
    try {
      plan = await _repo.standardPlan(_year, department: department?.id);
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
                    Text("The company's KPI sheet has ${plan.setDepartments} departments and ${plan.setObjectives} objectives. ${department == null ? 'Across them' : 'For ${department.name}'}, this adds what isn't there yet for $_year — nothing that exists is changed:", style: const TextStyle(fontSize: 13)),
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
      Alerts.success(await _repo.applyStandard(_year, department: department?.id));
      _changed = true;
      await _load();
    } on ApiException catch (e) {
      Alerts.error(e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final page = _page;
    final dept = _department;
    // KPI › Who can edit: a department this login was only picked to see is view-only.
    final viewOnly = page != null && dept != null && !page.mayChange(dept.id);
    final perms = viewOnly ? const PagePerms(view: true) : PagePermissions.of(context);
    final canLoadStandard = perms.create && page != null && page.standard.objectives > 0 && dept != null;
    final dirty = page == null ? 0 : _dirty.length;
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) Navigator.pop(context, _changed);
      },
      child: AppScaffold(
        title: 'KPI',
        subtitle: dept?.name ?? 'Department',
        actions: [
          if (page != null && page.canAddAnyDepartment && dept != null)
            TextButton.icon(
              key: const ValueKey('kpi/access'),
              onPressed: () => showModalBottomSheet<bool>(context: context, isScrollControlled: true, showDragHandle: true, builder: (_) => KpiAccessSheet(department: dept, repo: _repo)),
              icon: const Icon(Icons.edit_outlined, size: 18),
              label: const Text('Who can see / edit'),
            ),
          if (canLoadStandard) IconButton(tooltip: 'Load its standard objectives from the KPI sheet', onPressed: () => _loadStandard(dept), icon: const Icon(Icons.cloud_download_outlined)),
          IconButton(tooltip: 'Refresh', onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh)),
        ],
        bottomNavigationBar: _view == _View.sheet && dirty > 0 ? _saveBar(context, dirty) : null,
        body: _error != null && page == null
            ? ErrorView(message: _error!, onRetry: _load)
            : page == null
                ? const LoadingView()
                : RefreshIndicator(onRefresh: _load, child: _body(context, page, perms)),
      ),
    );
  }

  Widget _saveBar(BuildContext context, int dirty) {
    final bad = _badCells;
    return Material(
      color: AppColors.navy900,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 10, 10),
          child: Row(children: [
            Expanded(
              child: Text.rich(TextSpan(children: [
                TextSpan(text: '$dirty change${dirty == 1 ? '' : 's'}', style: const TextStyle(fontWeight: FontWeight.w700)),
                const TextSpan(text: ' not saved yet'),
                if (bad > 0) TextSpan(text: ' · $bad cell${bad == 1 ? '' : 's'} not a number', style: const TextStyle(color: Color(0xFFFBBF24))),
              ]), style: const TextStyle(color: Colors.white, fontSize: 13)),
            ),
            TextButton(onPressed: _savingCells ? null : () => setState(_edits.clear), style: TextButton.styleFrom(foregroundColor: Colors.white), child: const Text('Discard')),
            const SizedBox(width: 4),
            FilledButton(onPressed: _savingCells || bad > 0 ? null : _saveCells, style: FilledButton.styleFrom(backgroundColor: AppColors.ok), child: Text(_savingCells ? 'Saving…' : 'Save figures')),
          ]),
        ),
      ),
    );
  }

  /// The department note and Delete Department on one line when the screen is wide enough (landscape phones,
  /// tablets), labels on top and the controls bottom-aligned; stacked on a narrow phone. The
  /// hint about typing the month's figures sits under the whole row.
  Widget _controls(BuildContext context, KpiPage page, PagePerms perms, KpiDepartment? dept, List<bool> hasData) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    // The department is picked on the KPI list (its name is in the title); only the
    // "no department" note shows here.
    final Widget? department = page.departments.isEmpty
        ? Text(page.canAddAnyDepartment ? "No department yet — tap the Load from KPI sheet icon for the company's ten, or Add Department." : 'No department on your Employee record yet — ask the Super Admin.', style: TextStyle(fontSize: 13, color: s.onSurfaceVariant))
        : null;
    final hint = Padding(
      padding: const EdgeInsets.only(top: 6),
      child: dept != null && !page.mayChange(dept.id)
          ? Row(children: [
              const Chip(key: ValueKey('kpi/view-only'), label: Text('View only'), visualDensity: VisualDensity.compact),
              const SizedBox(width: 8),
              Expanded(child: Text('You were picked in Who can see — ask a Super Admin to add you to Who can edit.', style: muted)),
            ])
          : Text(
              "Type the months' figures on the Sheet and Save — each column's header shows its Target, Year and Achievement.",
              style: muted,
            ),
    );
    return LayoutBuilder(builder: (context, c) {
      final oneLine = c.maxWidth >= 600;
      if (oneLine) {
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          ?department,
          hint,
        ]);
      }
      return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Wrap(spacing: 16, runSpacing: 12, crossAxisAlignment: WrapCrossAlignment.end, children: [
          if (department != null) SizedBox(width: c.maxWidth, child: department),
        ]),
        hint,
      ]);
    });
  }

  /// The Date filter beside Sheet / Graph: "Dec 2026", opening a month calendar.
  Widget _dateButton(BuildContext context, List<bool> hasData) => OutlinedButton.icon(
        key: const ValueKey('kpi/date'),
        onPressed: () async {
          final picked = await showDialog<(int, int)>(
            context: context,
            builder: (_) => MonthCalendarDialog(year: _year, month: _month, years: _years, hasData: hasData),
          );
          if (picked == null || !mounted) return;
          final (y, m) = picked;
          if (y != _year) {
            setState(() { _year = y; _month = m; _edits.clear(); });
            _load();
          } else {
            setState(() => _month = m);
          }
        },
        icon: const Icon(Icons.calendar_month_outlined, size: 18),
        label: Text('${kpiMonths[_month - 1]} $_year'),
      );

  Widget _body(BuildContext context, KpiPage page, PagePerms perms) {
    final objectives = _objectives;
    final dept = _department;
    // A dot on the months that have a figure in the shown objectives.
    final hasData = [for (var m = 1; m <= 12; m++) objectives.any((o) => o.months.length >= m && o.months[m - 1].has)];

    return ListView(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 96),
      children: [
        _controls(context, page, perms, dept, hasData),
        const SizedBox(height: 12),
        if (page.departments.isNotEmpty) ...[
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(children: [
             _dateButton(context, hasData),
             const SizedBox(width: 8),
             SegmentedButton<_View>(
              segments: const [
                ButtonSegment(value: _View.sheet, icon: Icon(Icons.grid_on), label: Text('Sheet')),
                ButtonSegment(value: _View.graph, icon: Icon(Icons.show_chart), label: Text('Graph')),
              ],
              selected: {_view},
              onSelectionChanged: (v) => setState(() => _view = v.first),
              showSelectedIcon: false,
            ),
            ]),
          ),
          const SizedBox(height: 12),
          switch (_view) {
            _View.sheet => Column(children: [
                for (final g in _groups)
                  KpiSheetCard(
                    year: _year,
                    month: _month,
                    department: g.department,
                    objectives: g.objectives,
                    edits: _edits,
                    onCell: _onCell,
                    canEdit: perms.edit,
                    onEdit: (o) => _openForm(existing: o),
                    onAdd: perms.create ? (d) => _openForm(department: d) : null,
                    onLoadStandard: perms.create ? _loadStandard : null,
                    standardMissing: page.standard.objectives > 0,
                  ),
              ]),
            _View.graph => objectives.isEmpty
                ? EmptyView(message: _loading ? 'Loading…' : 'No objective ${dept == null ? '' : 'for ${dept.name} '}in $_year yet. Tap Add Objective to start.', icon: Icons.track_changes)
                : KpiGraphCard(key: ValueKey('graph-$_year-$_departmentId'), year: _year, month: _month, objectives: objectives),
          },
        ],
      ],
    );
  }
}

/// "Delete …?" — what goes, what stays, and the Yes button that stays busy while the server works.
class KpiDeleteDepartmentDialog extends StatefulWidget {
  const KpiDeleteDepartmentDialog({super.key, required this.name, required this.year, required this.objectives, required this.onDelete});
  final String name;
  final int year;
  final int objectives;
  final Future<void> Function() onDelete;
  @override
  State<KpiDeleteDepartmentDialog> createState() => _DeleteDepartmentDialogState();
}

class _DeleteDepartmentDialogState extends State<KpiDeleteDepartmentDialog> {
  bool _busy = false;

  Future<void> _go() async {
    setState(() => _busy = true);
    try {
      await widget.onDelete();
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      Alerts.error(e.message);
    } catch (_) {
      Alerts.error('Could not delete the department');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final n = widget.objectives;
    Widget bullet(String text) => Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [const Text('•  '), Expanded(child: Text(text, style: const TextStyle(fontSize: 13)))]),
        );
    return AlertDialog(
      title: Text('Delete ${widget.name} from your KPI page?'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        bullet('Only from your login — everyone else still sees it and its $n objective${n == 1 ? '' : 's'} for ${widget.year}.'),
        bullet('Nothing is erased: its objectives and figures stay stored.'),
      ]),
      actions: [
        TextButton(onPressed: _busy ? null : () => Navigator.pop(context, false), child: const Text('Cancel')),
        FilledButton(onPressed: _busy ? null : _go, style: FilledButton.styleFrom(backgroundColor: AppColors.critical), child: Text(_busy ? 'Deleting…' : 'Yes, delete it')),
      ],
    );
  }
}
