import 'package:flutter/material.dart';

import '../../core/api/api_client.dart' show ApiException;
import '../../core/theme/app_colors.dart';
import '../../core/utils/alerts.dart';
import 'kpi_logic.dart';
import 'kpi_models.dart';
import 'kpi_repository.dart';

/// Add Objectives / Update Objective, as a bottom sheet (client
/// AddObjectivesModal.jsx). Add: pick the department, then one line per
/// KPI block — the KPI, then its objectives (each with Target, Baseline and
/// MOU), "+ Add objective under this KPI", and "+ Add KPI" for the next one;
/// the year is the page's. Update (the pencil) is the same form for one
/// objective — Department, KPI, Objective, Target, Baseline, MOU; what it
/// doesn't show (Target is, Year figure, Owner, Remarks, the year) is kept as
/// saved. Pops `true` when something was saved.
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
  late String _department = widget.existing?.departmentId ?? (widget.departmentId.isNotEmpty ? widget.departmentId : (widget.page.editableDepartments.length == 1 ? widget.page.editableDepartments.first.id : ''));
  late final int _year = widget.existing?.year ?? widget.year;
  late final List<ObjectiveDraft> _rows = [widget.existing == null ? ObjectiveDraft(gid: 1) : ObjectiveDraft.from(widget.existing!)];
  int _nextGroup = 2;

  /// Add: KPI blocks — rows next to each other with the same gid share one KPI.
  List<List<int>> get _blocks {
    final out = <List<int>>[];
    for (var i = 0; i < _rows.length; i++) {
      if (out.isNotEmpty && _rows[out.last.first].gid == _rows[i].gid) {
        out.last.add(i);
      } else {
        out.add([i]);
      }
    }
    return out;
  }
  bool _saving = false;
  int? _badRow;

  bool get _editing => widget.existing != null;

  Future<void> _save() async {
    if (_department.isEmpty) return Alerts.error('Select the department first');
    final problem = draftsProblem(_rows, needKpi: !_editing);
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
            DropdownButtonFormField<String>(
              initialValue: _department.isEmpty ? null : _department,
              isExpanded: true,
              decoration: const InputDecoration(labelText: '1. Department *'),
              items: [for (final d in (_editing ? widget.page.departments : widget.page.editableDepartments)) DropdownMenuItem(value: d.id, child: Text(d.name, overflow: TextOverflow.ellipsis))],
              onChanged: (!widget.page.canAddAnyDepartment && (widget.page.editableDepartments.length == 1 || _editing)) ? null : (v) => setState(() => _department = v ?? ''),
            ),
            const SizedBox(height: 14),
            Text('2. ${_editing ? 'KPI' : 'KPIs'}${deptName == null ? '' : ' for $deptName'}${_editing ? '' : ' · ${_blocks.length} KPI${_blocks.length == 1 ? '' : 's'}, ${_rows.length} objective${_rows.length == 1 ? '' : 's'}'}', style: const TextStyle(fontWeight: FontWeight.w700)),
            if (_department.isEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text('Pick the department first — the objectives below are added to it.', style: muted)),
            const SizedBox(height: 8),
            for (var b = 0; b < _blocks.length; b++) _block(context, b, _blocks[b]),
            if (!_editing)
              Align(
                alignment: Alignment.centerLeft,
                child: OutlinedButton.icon(
                  onPressed: () => setState(() => _rows.add(ObjectiveDraft(gid: _nextGroup++))),
                  icon: const Icon(Icons.add, size: 18),
                  label: const Text('Add KPI'),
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

  /// One KPI block — the KPI once, then its objectives, each with its
  /// Target, Baseline and MOU; "Add objective under this KPI" adds another
  /// (Update: the one objective, nothing to add or remove).
  Widget _block(BuildContext context, int b, List<int> items) {
    final s = Theme.of(context).colorScheme;
    final first = _rows[items.first];
    final gid = first.gid;
    return Container(
      key: ValueKey('kpi/add/block/$gid'),
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.fromLTRB(12, 10, 8, 6),
      decoration: BoxDecoration(border: Border.all(color: items.contains(_badRow) ? AppColors.critical : s.outlineVariant), borderRadius: BorderRadius.circular(10)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _Text(initial: first.kpi, label: _editing ? 'KPI' : 'KPI ${b + 1} *', hint: 'e.g. PO Compliance', onChanged: (v) {
          for (final r in _rows) {
            if (r.gid == gid) r.kpi = v;
          }
        }),
        const SizedBox(height: 8),
        for (var k = 0; k < items.length; k++) _objectiveLine(context, items[k], k),
        if (!_editing)
          TextButton.icon(
            onPressed: () => setState(() {
              final last = items.last;
              _rows.insert(last + 1, ObjectiveDraft(gid: gid, kpi: _rows[last].kpi));
            }),
            icon: const Icon(Icons.add, size: 18),
            label: const Text('Add objective under this KPI'),
          ),
      ]),
    );
  }

  Widget _objectiveLine(BuildContext context, int i, int k) {
    final s = Theme.of(context).colorScheme;
    final r = _rows[i];
    return Container(
      key: ObjectKey(r),
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.fromLTRB(10, 8, 0, 8),
      decoration: BoxDecoration(color: s.surfaceContainerHighest.withValues(alpha: .45), border: _badRow == i ? Border.all(color: AppColors.critical) : null, borderRadius: BorderRadius.circular(8)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(child: _Text(initial: r.objective, label: _editing ? 'Objective *' : 'Objective ${k + 1} *', hint: 'e.g. To reduce no. of overdue PO', onChanged: (v) => r.objective = v)),
          if (_editing) const SizedBox(width: 10) else IconButton(
            tooltip: 'Remove this objective',
            onPressed: () => setState(() => _rows.length == 1 ? _rows[0] = ObjectiveDraft(gid: r.gid, kpi: r.kpi) : _rows.removeAt(i)),
            icon: const Icon(Icons.delete_outline, size: 20, color: AppColors.critical),
          ),
        ]),
        const SizedBox(height: 8),
        Padding(
          padding: const EdgeInsets.only(right: 10),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: _Text(initial: r.target, label: 'Target *', hint: 'Value', number: true, onChanged: (v) => r.target = v)),
            const SizedBox(width: 8),
            Expanded(child: _Text(initial: r.baseline, label: 'Baseline', hint: 'Today', number: true, onChanged: (v) => r.baseline = v)),
            const SizedBox(width: 8),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                // An entries objective counts its processes' OK Qty — no MOU to pick.
                if (!r.manual)
                  TextFormField(initialValue: 'OK Qty', enabled: false, decoration: const InputDecoration(labelText: 'MOU', isDense: true))
                else
                DropdownButtonFormField<String>(
                  initialValue: r.isCustomMou ? _customMou : (r.unit.isEmpty ? null : r.unit),
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'MOU *', isDense: true),
                  items: [
                    for (final u in stdMous) DropdownMenuItem(value: u, child: Text(u)),
                    const DropdownMenuItem(value: _customMou, child: Text('Custom…')),
                  ],
                  onChanged: (u) => setState(() => r.pickMou(u == _customMou ? null : u)),
                ),
                if (r.isCustomMou) ...[
                  const SizedBox(height: 6),
                  _Text(key: ValueKey((r, 'mou')), initial: r.unit, label: 'Type MOU *', hint: 'e.g. Kg', maxLength: customMouMax, onChanged: (v) => setState(() => r.typeMou(v))),
                ],
              ]),
            ),
          ]),
        ),
      ]),
    );
  }
}

/// A text box that owns its controller (the drafts are plain objects).
/// The MOU dropdown's "Custom…" item: the unit is then typed.
const _customMou = '__custom';

class _Text extends StatefulWidget {
  const _Text({super.key, required this.initial, required this.label, required this.onChanged, this.hint, this.number = false, this.maxLength});
  final int? maxLength;
  final String initial;
  final String label;
  final String? hint;
  final bool number;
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
        maxLength: widget.maxLength,
        keyboardType: widget.number ? const TextInputType.numberWithOptions(decimal: true) : null,
        decoration: InputDecoration(labelText: widget.label, hintText: widget.hint, isDense: true, counterText: widget.maxLength == null ? null : ''),
        onChanged: widget.onChanged,
      );
}
