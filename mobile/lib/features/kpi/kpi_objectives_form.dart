import 'package:flutter/material.dart';

import '../../core/api/api_client.dart' show ApiException;
import '../../core/theme/app_colors.dart';
import '../../core/utils/alerts.dart';
import 'kpi_logic.dart';
import 'kpi_models.dart';
import 'kpi_repository.dart';
import 'kpi_widgets.dart';

/// Add Objectives / Update Objective, as a bottom sheet (client
/// AddObjectivesModal.jsx). Pick the department first, then type one
/// objective — or as many as you like with "Add another" — and save them
/// together. Each one says where its figure comes from (typed each month, the
/// KPI sheet's way, or the OK Qty of ticked processes), its unit, which way is
/// better, and its Target / Baseline. Pops `true` when something was saved.
class KpiObjectivesForm extends StatefulWidget {
  const KpiObjectivesForm({super.key, required this.repo, required this.page, required this.year, required this.departmentId, this.existing});
  final KpiRepository repo;
  final KpiPage page;
  final int year;
  final String departmentId;
  final KpiObjective? existing;

  static Future<bool> open(BuildContext context, {required KpiRepository repo, required KpiPage page, required int year, required String departmentId, KpiObjective? existing}) async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => KpiObjectivesForm(repo: repo, page: page, year: year, departmentId: departmentId, existing: existing),
    );
    return saved == true;
  }

  @override
  State<KpiObjectivesForm> createState() => _KpiObjectivesFormState();
}

class _KpiObjectivesFormState extends State<KpiObjectivesForm> {
  late String _department = widget.existing?.departmentId ?? (widget.departmentId.isNotEmpty ? widget.departmentId : (widget.page.departments.length == 1 ? widget.page.departments.first.id : ''));
  late int _year = widget.existing?.year ?? widget.year;
  late final List<ObjectiveDraft> _rows = [widget.existing == null ? ObjectiveDraft() : ObjectiveDraft.from(widget.existing!)];
  List<KpiProcessRef> _allProcesses = const [];
  bool _saving = false;
  int? _badRow;

  bool get _editing => widget.existing != null;

  @override
  void initState() {
    super.initState();
    widget.repo.processes().then((p) {
      if (mounted) setState(() => _allProcesses = p);
    }).catchError((_) {});
  }

  Future<void> _save() async {
    if (_department.isEmpty) return Alerts.error('Select the department first');
    final problem = draftsProblem(_rows);
    if (problem != null) {
      setState(() => _badRow = problem.$1);
      return Alerts.error(_rows.length > 1 ? 'Objective ${problem.$1 + 1}: ${problem.$2}' : problem.$2);
    }
    setState(() {
      _saving = true;
      _badRow = null;
    });
    try {
      if (_editing) {
        await widget.repo.saveObjective({..._rows.first.toBody(), 'department': _department, 'year': _year}, id: widget.existing!.id);
        Alerts.success('Objective updated');
      } else if (_rows.length == 1) {
        await widget.repo.saveObjective({..._rows.first.toBody(), 'department': _department, 'year': _year});
        Alerts.success('Objective added');
      } else {
        Alerts.success(await widget.repo.createObjectives(_department, _year, [for (final r in _rows) r.toBody()]));
      }
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      Alerts.error(e.message);
      final m = RegExp(r'^Objective (\d+):').firstMatch(e.message);
      if (m != null && mounted) setState(() => _badRow = int.parse(m.group(1)!) - 1);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    final deptName = widget.page.departments.where((d) => d.id == _department).firstOrNull?.name;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: DraggableScrollableSheet(
        expand: false,
        initialChildSize: .94,
        maxChildSize: .97,
        builder: (context, controller) => ListView(
          controller: controller,
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            Text(_editing ? 'Update Objective' : 'Add Objectives', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            const SizedBox(height: 12),
            Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Expanded(
                flex: 3,
                child: DropdownButtonFormField<String>(
                  initialValue: _department.isEmpty ? null : _department,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: '1. Department *'),
                  items: [for (final d in widget.page.departments) DropdownMenuItem(value: d.id, child: Text(d.name, overflow: TextOverflow.ellipsis))],
                  onChanged: (!widget.page.canAddAnyDepartment && (widget.page.departments.length == 1 || _editing)) ? null : (v) => setState(() => _department = v ?? ''),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(flex: 2, child: YearDropdown(years: yearRange([_year]), value: _year, onChanged: (y) => setState(() => _year = y))),
            ]),
            const SizedBox(height: 14),
            Text('2. ${_editing ? 'The objective' : 'Objectives${deptName == null ? '' : ' for $deptName'}'}${_editing ? '' : ' · ${_rows.length} so far'}', style: const TextStyle(fontWeight: FontWeight.w700)),
            if (_department.isEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text('Pick the department first — the objectives below are added to it.', style: muted)),
            const SizedBox(height: 8),
            for (var i = 0; i < _rows.length; i++) _row(context, i),
            if (!_editing)
              Align(
                alignment: Alignment.centerLeft,
                child: OutlinedButton.icon(
                  onPressed: () => setState(() {
                    final last = _rows.last;
                    _rows.add(ObjectiveDraft(source: last.source, unit: last.unit, rollup: last.rollup));
                  }),
                  icon: const Icon(Icons.add, size: 18),
                  label: const Text('Add another objective'),
                ),
              ),
            const SizedBox(height: 20),
            Row(children: [
              Expanded(child: OutlinedButton(onPressed: _saving ? null : () => Navigator.pop(context, false), child: const Text('Cancel'))),
              const SizedBox(width: 12),
              Expanded(child: FilledButton(onPressed: _saving ? null : _save, child: Text(_saving ? 'Saving…' : _editing ? 'Update' : _rows.length > 1 ? 'Save ${_rows.length} objectives' : 'Save'))),
            ]),
          ],
        ),
      ),
    );
  }

  Widget _row(BuildContext context, int i) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    final r = _rows[i];
    final manual = r.manual;
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(border: Border.all(color: _badRow == i ? AppColors.critical : s.outlineVariant), borderRadius: BorderRadius.circular(10)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          if (!_editing) Padding(padding: const EdgeInsets.only(right: 8, bottom: 10), child: UnitChip('${i + 1}')),
          Expanded(
            child: _Text(
              initial: r.objective,
              label: 'Objective *',
              hint: manual ? 'e.g. 5S, ERP Compliance, No. of Grievances' : 'e.g. Increase OK output of CNC',
              onChanged: (v) => r.objective = v,
            ),
          ),
          if (!_editing) ...[
            IconButton(tooltip: 'Copy this row', visualDensity: VisualDensity.compact, onPressed: () => setState(() => _rows.insert(i + 1, r.copy(blankName: true))), icon: const Icon(Icons.copy_outlined, size: 18)),
            IconButton(tooltip: 'Remove this row', visualDensity: VisualDensity.compact, onPressed: () => setState(() => _rows.length == 1 ? _rows[0] = ObjectiveDraft() : _rows.removeAt(i)), icon: const Icon(Icons.delete_outline, size: 18, color: AppColors.critical)),
          ],
        ]),
        const SizedBox(height: 10),
        const FieldCaption('Figure comes from'),
        SegmentedButton<String>(
          segments: const [
            ButtonSegment(value: 'manual', label: Text('Typed each month')),
            ButtonSegment(value: 'entries', label: Text('Data entries (OK Qty)')),
          ],
          selected: {r.source},
          onSelectionChanged: (v) => setState(() => r.source = v.first),
          showSelectedIcon: false,
          style: const ButtonStyle(visualDensity: VisualDensity.compact),
        ),
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(manual ? "You type the month's figure on the sheet — a %, a count, a ratio, ₹, days or Yes/No." : "The month's OK Qty is summed from the processes you tick — nobody types it.", style: muted),
        ),
        const SizedBox(height: 10),
        if (manual) ...[
          const FieldCaption('Unit'),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final u in kpiUoms.where((u) => u != 'Qty'))
              ChoiceChip(label: Text(u), selected: r.unit == u, showCheckmark: false, visualDensity: VisualDensity.compact, onSelected: (_) => setState(() { r.unit = u; r.rollup = defaultRollup(u); })),
          ]),
          const SizedBox(height: 10),
          const FieldCaption('Better when'),
          SegmentedButton<String>(
            segments: const [ButtonSegment(value: 'up', label: Text('Higher is better')), ButtonSegment(value: 'down', label: Text('Lower is better'))],
            selected: {r.direction},
            onSelectionChanged: (v) => setState(() => r.direction = v.first),
            showSelectedIcon: false,
            style: const ButtonStyle(visualDensity: VisualDensity.compact),
          ),
        ] else ...[
          const FieldCaption('Processes *'),
          if (_allProcesses.isEmpty)
            Text('Loading processes…', style: muted)
          else
            Wrap(spacing: 6, runSpacing: 6, children: [
              for (final p in _allProcesses)
                FilterChip(label: Text(p.name), selected: r.processes.contains(p.id), visualDensity: VisualDensity.compact, onSelected: (on) => setState(() => on ? r.processes.add(p.id) : r.processes.remove(p.id))),
            ]),
        ],
        const SizedBox(height: 10),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: manual
                ? _Text(initial: r.target, label: 'Target (${r.unit})', hint: 'blank = just track', number: true, onChanged: (v) => r.target = v)
                : _MeasureDraft(label: 'Target *', value: r.target, uom: r.targetUom, onValue: (v) => r.target = v, onUom: (u) => setState(() => r.targetUom = u)),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: manual
                ? _Text(initial: r.baseline, label: 'Baseline (${r.unit})', hint: 'Where you are today', number: true, onChanged: (v) => r.baseline = v)
                : _MeasureDraft(label: 'Baseline', value: r.baseline, uom: r.baselineUom, onValue: (v) => r.baseline = v, onUom: (u) => setState(() => r.baselineUom = u)),
          ),
        ]),
        const SizedBox(height: 6),
        TextButton.icon(
          onPressed: () => setState(() => r.more = !r.more),
          icon: Icon(r.more ? Icons.expand_less : Icons.expand_more, size: 18),
          label: Text(r.more ? 'Fewer options' : 'More options (target period, year total, owner, remarks)', style: const TextStyle(fontSize: 12)),
          style: TextButton.styleFrom(padding: EdgeInsets.zero, visualDensity: VisualDensity.compact),
        ),
        if (r.more) ...[
          DropdownButtonFormField<String>(
            initialValue: r.targetPeriod,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Target is', isDense: true),
            items: const [
              DropdownMenuItem(value: 'Monthly', child: Text('Monthly — each month is compared with it', overflow: TextOverflow.ellipsis)),
              DropdownMenuItem(value: 'Yearly', child: Text('Yearly — the year so far is compared with it', overflow: TextOverflow.ellipsis)),
            ],
            onChanged: (v) => setState(() => r.targetPeriod = v ?? 'Monthly'),
          ),
          const SizedBox(height: 10),
          if (manual)
            DropdownButtonFormField<String>(
              initialValue: r.rollup,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Year figure', isDense: true),
              items: const [DropdownMenuItem(value: 'sum', child: Text('Add up the months')), DropdownMenuItem(value: 'avg', child: Text('Average of the months'))],
              onChanged: (v) => setState(() => r.rollup = v ?? defaultRollup(r.unit)),
            )
          else
            DropdownButtonFormField<String>(
              initialValue: r.okQtyUom,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'OK Qty shown as', isDense: true),
              items: const [DropdownMenuItem(value: 'Qty', child: Text('Qty — the count')), DropdownMenuItem(value: '%', child: Text('% — Quality %, OK ÷ (OK + Rejected)', overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() => r.okQtyUom = v ?? 'Qty'),
            ),
          const SizedBox(height: 10),
          _Text(initial: r.owner, label: 'Owner', hint: 'Who is responsible', onChanged: (v) => r.owner = v),
          const SizedBox(height: 10),
          _Text(initial: r.remarks, label: 'Remarks', hint: 'How it will be achieved, review dates', lines: 2, onChanged: (v) => r.remarks = v),
        ],
      ]),
    );
  }
}

/// A text box that owns its controller (the drafts are plain objects).
class _Text extends StatefulWidget {
  const _Text({required this.initial, required this.label, required this.onChanged, this.hint, this.number = false, this.lines = 1});
  final String initial;
  final String label;
  final String? hint;
  final bool number;
  final int lines;
  final ValueChanged<String> onChanged;
  @override
  State<_Text> createState() => _TextState();
}

class _TextState extends State<_Text> {
  late final _c = TextEditingController(text: widget.initial);
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
        controller: _c,
        maxLines: widget.lines,
        keyboardType: widget.number ? const TextInputType.numberWithOptions(decimal: true) : null,
        decoration: InputDecoration(labelText: widget.label, hintText: widget.hint, isDense: true),
        onChanged: widget.onChanged,
      );
}

/// A value with a Qty / % unit (an entries objective's Target or Baseline).
class _MeasureDraft extends StatelessWidget {
  const _MeasureDraft({required this.label, required this.value, required this.uom, required this.onValue, required this.onUom});
  final String label;
  final String value;
  final String uom;
  final ValueChanged<String> onValue;
  final ValueChanged<String> onUom;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _Text(initial: value, label: label, hint: 'Value', number: true, onChanged: onValue),
        const SizedBox(height: 6),
        SegmentedButton<String>(
          segments: [for (final u in kpiEntryUoms) ButtonSegment(value: u, label: Text(u))],
          selected: {uom},
          onSelectionChanged: (v) => onUom(v.first),
          showSelectedIcon: false,
          style: const ButtonStyle(visualDensity: VisualDensity.compact),
        ),
      ]);
}
