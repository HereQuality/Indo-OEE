import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';
import 'kpi_logic.dart';
import 'kpi_models.dart';
import 'kpi_sheet.dart' show CellField;
import 'kpi_widgets.dart';

/// The KPI dashboard (client KpiDashboard.jsx) — every department, then each of
/// its objectives: unit, target, the picked month's figure (typed right here
/// and saved by itself), the latest month, the year's figure, achievement,
/// status and a twelve-cell trend strip. Status chips and a search box narrow it.
class KpiDashboardCard extends StatefulWidget {
  const KpiDashboardCard({
    super.key,
    required this.year,
    required this.month,
    required this.groups,
    required this.canEdit,
    required this.canDelete,
    required this.onEdit,
    required this.onDelete,
    required this.onOpenSheet,
    required this.onSaveCell,
    this.onAdd,
    this.opened = const {},
    this.onToggle,
  });

  final int year;
  /// The month picked at the top — the figure box on every typed objective is for it.
  final int month;
  final List<KpiGroup> groups;
  final bool canEdit;
  final bool canDelete;
  final ValueChanged<KpiObjective> onEdit;
  final ValueChanged<KpiObjective> onDelete;
  final ValueChanged<KpiDepartment> onOpenSheet;
  final ValueChanged<KpiDepartment>? onAdd;
  /// Saves one typed cell (null text clears the month); throws on failure.
  final Future<void> Function(KpiObjective o, int month, String? text) onSaveCell;
  /// The departments shown open when more than one is listed (the rest fold to their header line).
  final Set<String> opened;
  final ValueChanged<String>? onToggle;

  @override
  State<KpiDashboardCard> createState() => _KpiDashboardCardState();
}

class _KpiDashboardCardState extends State<KpiDashboardCard> {
  String _status = 'All';
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    final all = [for (final g in widget.groups) ...g.objectives];
    final counts = statusCounts(all);
    final shown = [
      for (final g in widget.groups)
        if (filterObjectives(g.objectives, status: _status, q: _q).isNotEmpty || (_status == 'All' && _q.trim().isEmpty))
          KpiGroup(department: g.department, summary: g.summary, objectives: filterObjectives(g.objectives, status: _status, q: _q)),
    ];
    final shownCount = shown.fold<int>(0, (a, g) => a + g.objectives.length);
    final folds = widget.onToggle != null && foldable(groups: widget.groups.length, status: _status, q: _q);
    return Card(
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: s.outlineVariant)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('KPI dashboard · ${widget.year}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
            Text('$shownCount of ${all.length} objectives across ${widget.groups.length} departments · figures for ${kpiMonths[widget.month - 1]}', style: muted),
            const SizedBox(height: 8),
            TextField(
              decoration: InputDecoration(isDense: true, prefixIcon: const Icon(Icons.search, size: 18), hintText: 'Search objective, owner…', contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8), suffixIcon: _q.isEmpty ? null : IconButton(icon: const Icon(Icons.clear, size: 16), onPressed: () => setState(() => _q = ''))),
              onChanged: (v) => setState(() => _q = v),
            ),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(children: [
                for (final f in kpiStatusFilters)
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(label: Text('$f ${counts[f]}'), selected: _status == f, onSelected: (_) => setState(() => _status = f), showCheckmark: false, visualDensity: VisualDensity.compact),
                  ),
              ]),
            ),
          ]),
        ),
        if (shown.isEmpty) Padding(padding: const EdgeInsets.all(24), child: Center(child: Text('No objective matches.', style: muted))),
        for (final g in shown) ...[
          _DepartmentHeader(group: g, onOpenSheet: widget.onOpenSheet, onAdd: widget.onAdd, folded: folds ? !widget.opened.contains(g.department.id) : null, onToggle: widget.onToggle == null ? null : () => widget.onToggle!(g.department.id)),
          if (folds && !widget.opened.contains(g.department.id))
            const SizedBox.shrink()
          else if (g.objectives.isEmpty) Padding(padding: const EdgeInsets.fromLTRB(16, 4, 12, 10), child: Text('No objective yet${widget.onAdd != null ? ' — tap Add Objective.' : '.'}', style: muted)),
          if (!folds || widget.opened.contains(g.department.id))
            for (final o in g.objectives)
              _ObjectiveRow(key: ValueKey('${o.id}:${widget.month}'), objective: o, month: widget.month, canEdit: widget.canEdit, canDelete: widget.canDelete, onEdit: () => widget.onEdit(o), onDelete: () => widget.onDelete(o), onSaveCell: widget.onSaveCell),
        ],
        const SizedBox(height: 4),
      ]),
    );
  }
}

class _DepartmentHeader extends StatelessWidget {
  const _DepartmentHeader({required this.group, required this.onOpenSheet, this.onAdd, this.folded, this.onToggle});
  final KpiGroup group;
  final ValueChanged<KpiDepartment> onOpenSheet;
  final ValueChanged<KpiDepartment>? onAdd;
  /// null = always open; true/false = folded to one line / open, with a Show / Hide button.
  final bool? folded;
  final VoidCallback? onToggle;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final sm = group.summary;
    final avgStatus = sm?.status;
    final isFolded = folded == true;
    final typed = group.objectives.fold<int>(0, (a, o) => a + o.monthsWithData);
    return Container(
      color: s.surfaceContainerHighest.withValues(alpha: .55),
      padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
      child: Row(children: [
        Expanded(
          child: InkWell(
            onTap: onToggle ?? () => onOpenSheet(group.department),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Flexible(child: Text(group.department.name, style: const TextStyle(fontWeight: FontWeight.w800), overflow: TextOverflow.ellipsis)),
                const SizedBox(width: 2),
                IconButton(tooltip: 'Open its sheet', visualDensity: VisualDensity.compact, padding: EdgeInsets.zero, constraints: const BoxConstraints(minWidth: 28, minHeight: 28), onPressed: () => onOpenSheet(group.department), icon: Icon(Icons.grid_on, size: 14, color: s.onSurfaceVariant)),
                const SizedBox(width: 4),
                if (sm != null && sm.avgPct != null) ...[
                  Text(fmtPct(sm.avgPct), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12)),
                  const SizedBox(width: 6),
                  StatusPill(avgStatus),
                ],
              ]),
              const SizedBox(height: 3),
              Wrap(spacing: 8, children: [
                Text('${group.objectives.length} objective${group.objectives.length == 1 ? '' : 's'}', style: TextStyle(fontSize: 12, color: s.onSurfaceVariant)),
                if (isFolded) Text('$typed month figure${typed == 1 ? '' : 's'} typed · tap to open', style: TextStyle(fontSize: 12, color: s.onSurfaceVariant)),
                if (sm != null && !isFolded) ...[
                  Text('${sm.onTrack} on track', style: const TextStyle(fontSize: 12, color: AppColors.ok)),
                  Text('${sm.near} near', style: const TextStyle(fontSize: 12, color: AppColors.warn)),
                  Text('${sm.behind} behind', style: const TextStyle(fontSize: 12, color: AppColors.critical)),
                  if (sm.noData > 0) Text('${sm.noData} no data', style: TextStyle(fontSize: 12, color: s.onSurfaceVariant)),
                ],
              ]),
              if (sm != null && sm.avgPct != null && !isFolded) Padding(padding: const EdgeInsets.only(top: 4, right: 8), child: AchievementBar(pct: sm.avgPct, status: avgStatus)),
            ]),
          ),
        ),
        if (folded != null) TextButton(onPressed: onToggle, style: TextButton.styleFrom(visualDensity: VisualDensity.compact), child: Text(isFolded ? 'Show' : 'Hide')),
        if (onAdd != null && !isFolded) TextButton.icon(onPressed: () => onAdd!(group.department), icon: const Icon(Icons.add, size: 16), label: const Text('Add Objective'), style: TextButton.styleFrom(visualDensity: VisualDensity.compact)),
      ]),
    );
  }
}

/// One objective: its figures, and for a typed one the picked month's box, saved on its own.
class _ObjectiveRow extends StatefulWidget {
  const _ObjectiveRow({super.key, required this.objective, required this.month, required this.canEdit, required this.canDelete, required this.onEdit, required this.onDelete, required this.onSaveCell});
  final KpiObjective objective;
  final int month;
  final bool canEdit;
  final bool canDelete;
  final VoidCallback onEdit;
  final VoidCallback onDelete;
  final Future<void> Function(KpiObjective o, int month, String? text) onSaveCell;
  @override
  State<_ObjectiveRow> createState() => _ObjectiveRowState();
}

class _ObjectiveRowState extends State<_ObjectiveRow> {
  String _text = '';
  String? _note; // "Saving…" / "Saved" / an error
  Color? _noteColor;
  Timer? _debounce;
  Timer? _clear;
  bool _saving = false;

  KpiObjective get o => widget.objective;
  String get _serverText => serverCellText(o, widget.month);

  @override
  void initState() {
    super.initState();
    _text = _serverText;
  }

  @override
  void didUpdateWidget(_ObjectiveRow old) {
    super.didUpdateWidget(old);
    // A reload brought the saved figure back: show it (unless a save is still on its way).
    if ((old.objective != widget.objective || old.month != widget.month) && !_saving && _debounce == null) _text = _serverText;
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _clear?.cancel();
    super.dispose();
  }

  void _typed(String v) {
    _text = v;
    _debounce?.cancel();
    final problem = cellProblem(v, unitOf(o));
    setState(() {
      _note = problem;
      _noteColor = problem == null ? null : AppColors.critical;
    });
    if (problem != null) return;
    _debounce = Timer(const Duration(milliseconds: 900), _save);
  }

  Future<void> _save() async {
    _debounce?.cancel();
    _debounce = null;
    final text = _text.trim();
    if (cellProblem(text, unitOf(o)) != null) return;
    if (text == _serverText) return;
    setState(() {
      _saving = true;
      _note = 'Saving…';
      _noteColor = Theme.of(context).colorScheme.onSurfaceVariant;
    });
    try {
      await widget.onSaveCell(o, widget.month, text.isEmpty ? null : text);
      if (!mounted) return;
      setState(() {
        _note = 'Saved';
        _noteColor = AppColors.ok;
      });
      _clear?.cancel();
      _clear = Timer(const Duration(seconds: 3), () {
        if (mounted && _note == 'Saved') setState(() => _note = null);
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _note = e.toString().replaceFirst('ApiException: ', '').replaceFirst('Exception: ', '');
        _noteColor = AppColors.critical;
      });
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    final unit = unitOf(o);
    final m = o.months.length >= widget.month ? o.months[widget.month - 1] : null;
    final monthLabel = kpiMonths[widget.month - 1];
    return Container(
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: s.outlineVariant.withValues(alpha: .6)))),
      padding: const EdgeInsets.fromLTRB(16, 8, 4, 8),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Wrap(spacing: 6, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [
                Text(o.objective, style: const TextStyle(fontWeight: FontWeight.w600)),
                UnitChip(unit),
                StatusPill(o.yearStatus),
              ]),
              Text(
                '${o.manual ? (o.lowerIsBetter ? 'lower is better' : 'higher is better') : 'OK Qty · ${o.processes.map((p) => p.name).where((n) => n.isNotEmpty).join(', ')}'}'
                '${o.owner.isEmpty ? '' : ' · ${o.owner}'} · ${targetText(o)}${o.baseline.value == null ? '' : ' · base ${measureText(o.baseline)}'}',
                style: muted,
              ),
            ]),
          ),
          if (widget.canEdit) IconButton(tooltip: 'Edit', visualDensity: VisualDensity.compact, onPressed: widget.onEdit, icon: const Icon(Icons.edit_outlined, size: 18)),
          if (widget.canDelete) IconButton(tooltip: 'Delete', visualDensity: VisualDensity.compact, onPressed: widget.onDelete, icon: const Icon(Icons.delete_outline, size: 18, color: AppColors.critical)),
        ]),
        const SizedBox(height: 6),
        Wrap(spacing: 14, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
          _figure(context, monthLabel, m, unit),
          _kv('Latest', latestText(o)),
          _kv('Year', yearText(o)),
          SizedBox(
            width: 150,
            child: o.yearPct == null
                ? _kv('Achievement', o.monthsWithData > 0 ? 'no target' : 'no figure yet')
                : Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                    Text('ACHIEVEMENT ${fmtPct(o.yearPct)}', style: TextStyle(fontSize: 10, letterSpacing: .5, color: s.onSurfaceVariant)),
                    const SizedBox(height: 3),
                    AchievementBar(pct: o.yearPct, status: o.yearStatus),
                  ]),
          ),
          TrendStrip(objective: o),
        ]),
      ]),
    );
  }

  Widget _kv(String k, String v) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Text(k.toUpperCase(), style: TextStyle(fontSize: 10, letterSpacing: .5, color: Theme.of(context).colorScheme.onSurfaceVariant)),
        Text(v, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
      ]);

  /// The picked month's figure: a box on a typed objective, read-only text on an entries one.
  Widget _figure(BuildContext context, String monthLabel, KpiMonth? m, String unit) {
    final s = Theme.of(context).colorScheme;
    if (!o.manual || !widget.canEdit) {
      final has = m?.has == true;
      return _kv(monthLabel, has ? '${fmtValue(o.okQtyUom == '%' && !o.manual ? m!.qualityPct : m!.value, unit)}${m.source == 'excel' ? ' (Excel)' : ''}' : '—');
    }
    final tint = (_note != null && _noteColor == AppColors.critical) ? AppColors.critical : (m?.has == true ? statusColor(m!.status) : s.outline);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
      Text('$monthLabel ($unit)'.toUpperCase(), style: TextStyle(fontSize: 10, letterSpacing: .5, color: s.onSurfaceVariant)),
      const SizedBox(height: 2),
      SizedBox(
        width: 140,
        height: 36,
        child: Container(
          decoration: BoxDecoration(border: Border.all(color: tint.withValues(alpha: .7)), borderRadius: BorderRadius.circular(6), color: m?.has == true ? statusTint(m!.status) : null),
          child: unit == 'Yes/No'
              ? DropdownButtonHideUnderline(
                  child: DropdownButton<String>(
                    value: _text.trim().isEmpty ? '' : (const ['1', 'yes', 'y'].contains(_text.trim().toLowerCase()) ? '1' : '0'),
                    isExpanded: true,
                    isDense: true,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    alignment: Alignment.center,
                    items: const [DropdownMenuItem(alignment: Alignment.center, value: '', child: Text('—')), DropdownMenuItem(alignment: Alignment.center, value: '1', child: Text('Yes')), DropdownMenuItem(alignment: Alignment.center, value: '0', child: Text('No'))],
                    onChanged: _saving ? null : (v) { _text = v ?? ''; _save(); },
                  ),
                )
              : CellField(
                  fieldKey: cellKey(o.id, widget.month),
                  text: _text,
                  label: '${o.objective} $monthLabel',
                  placeholder: m?.source == 'excel' ? '${m!.value} (Excel)' : 'type figure',
                  suffix: unitSuffix(unit),
                  unit: unit,
                  onChanged: _typed,
                  onDone: _save,
                ),
        ),
      ),
      if (_note != null) Padding(padding: const EdgeInsets.only(top: 2), child: Text(_note!, style: TextStyle(fontSize: 11, color: _noteColor))),
    ]);
  }
}

/// Twelve cells, one per month, coloured by that month's status.
class TrendStrip extends StatelessWidget {
  const TrendStrip({super.key, required this.objective});
  final KpiObjective objective;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
      Text('JAN → DEC', style: TextStyle(fontSize: 10, letterSpacing: .5, color: s.onSurfaceVariant)),
      const SizedBox(height: 3),
      Row(mainAxisSize: MainAxisSize.min, children: [
        for (var i = 0; i < 12; i++)
          Tooltip(
            message: i < objective.months.length && objective.months[i].has ? '${kpiMonths[i]}: ${fmtValue(objective.months[i].value, unitOf(objective))}' : '${kpiMonths[i]}: —',
            child: Container(
              width: 10,
              height: 16,
              margin: const EdgeInsets.only(right: 2),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(2),
                color: i < objective.months.length && objective.months[i].has ? (objective.months[i].status == null ? s.onSurfaceVariant.withValues(alpha: .45) : statusColor(objective.months[i].status)) : s.surfaceContainerHighest,
              ),
            ),
          ),
      ]),
    ]);
  }
}
