import 'package:flutter/material.dart';

import '../../core/api/api_client.dart' show ApiException;
import '../../core/theme/app_colors.dart';
import '../../core/utils/alerts.dart';
import 'kpi_logic.dart';
import 'kpi_models.dart';
import 'kpi_repository.dart';

/// KPI › Who can see / Who can edit — Super Admin / Full access pick, from a
/// list of every login (many at once), who sees one department's KPI and who
/// may change it (client KpiAccessModal.jsx). An editor sees it too. Super
/// Admin / Full access logins and people whose Employee record is in the
/// department see and edit it anyway, so they show as fixed chips.
class KpiAccessSheet extends StatefulWidget {
  const KpiAccessSheet({super.key, required this.department, this.repo = const KpiRepository()});
  final KpiDepartment department;
  final KpiRepository repo;

  @override
  State<KpiAccessSheet> createState() => _KpiAccessSheetState();
}

class _KpiAccessSheetState extends State<KpiAccessSheet> {
  List<KpiAccessPerson>? _people;
  KpiAccessDraft _draft = KpiAccessDraft();
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final list = await widget.repo.departmentAccess(widget.department.id);
      if (!mounted) return;
      setState(() {
        _people = list;
        _draft = KpiAccessDraft(
          viewers: {for (final p in list) if (p.granted && !p.locked) p.id},
          editors: {for (final p in list) if (p.canEdit && !p.locked) p.id},
        );
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final msg = await widget.repo.saveDepartmentAccess(widget.department.id, viewerIds: _draft.viewers.toList(), editorIds: _draft.editors.toList());
      if (!mounted) return;
      Alerts.success(msg);
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      Alerts.error(e.message);
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final people = _people;
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: .85,
      maxChildSize: .95,
      builder: (context, controller) => Column(children: [
        Expanded(
          child: _error != null
              ? Center(child: Padding(padding: const EdgeInsets.all(16), child: Text(_error!, textAlign: TextAlign.center)))
              : people == null
                  ? const Center(child: CircularProgressIndicator())
                  : ListView(controller: controller, padding: const EdgeInsets.fromLTRB(16, 14, 16, 8), children: [
                      Text('KPI access · ${widget.department.name}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 4),
                      Text(
                        'Every ID in the company is listed — new IDs show up here by themselves. This setting is for the department: whoever changes it, it changes for everyone. IDs that already have access (Super Admin, Full access, or Employee record in ${widget.department.name}) are ticked and greyed.',
                        style: TextStyle(fontSize: 12, color: s.onSurfaceVariant),
                      ),
                      const SizedBox(height: 14),
                      _AccessField(
                        fieldKey: 'kpi/access/see',
                        icon: Icons.visibility_outlined,
                        title: 'View',
                        hint: "Can open this department's KPI. Can't change it.",
                        people: people,
                        picked: _draft.viewers,
                        enabled: !_saving,
                        onChanged: (ids) => setState(() => _draft.setViewers(ids)),
                      ),
                      const SizedBox(height: 12),
                      _AccessField(
                        fieldKey: 'kpi/access/edit',
                        icon: Icons.edit_outlined,
                        title: 'Edit',
                        hint: 'Can add and change objectives and type monthly figures. Edit includes View.',
                        people: people,
                        picked: _draft.editors,
                        enabled: !_saving,
                        onChanged: (ids) => setState(() => _draft.setEditors(ids)),
                      ),
                    ]),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
              TextButton(onPressed: _saving ? null : () => Navigator.of(context).pop(), child: const Text('Cancel')),
              const SizedBox(width: 8),
              FilledButton(key: const ValueKey('kpi/access/save'), onPressed: _saving || people == null ? null : _save, child: Text(_saving ? 'Saving…' : 'Save')),
            ]),
          ),
        ),
      ]),
    );
  }
}

/// A multi-select field: the picked logins as chips (fixed ones can't be
/// removed); tap it to pick from every login.
class _AccessField extends StatelessWidget {
  const _AccessField({required this.fieldKey, required this.icon, required this.title, required this.hint, required this.people, required this.picked, required this.onChanged, this.enabled = true});
  final String fieldKey;
  final IconData icon;
  final String title;
  final String hint;
  final List<KpiAccessPerson> people;
  final Set<String> picked;
  final ValueChanged<Set<String>> onChanged;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final fixed = [for (final p in people) if (p.locked) p];
    final chosen = [for (final p in people) if (!p.locked && picked.contains(p.id)) p];
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
      decoration: BoxDecoration(color: s.surfaceContainerLowest, border: Border.all(color: s.outlineVariant), borderRadius: BorderRadius.circular(12)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Container(width: 28, height: 28, decoration: BoxDecoration(color: AppColors.brand600.withValues(alpha: .1), borderRadius: BorderRadius.circular(8)), child: Icon(icon, size: 16, color: AppColors.brand600)),
        const SizedBox(width: 8),
        Expanded(child: Text(title, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14))),
        Text('${fixed.length + chosen.length} of ${people.length} IDs', key: ValueKey('$fieldKey/count'), style: TextStyle(fontSize: 12, color: s.onSurfaceVariant)),
      ]),
      const SizedBox(height: 2),
      Text(hint, style: TextStyle(fontSize: 12, color: s.onSurfaceVariant)),
      const SizedBox(height: 8),
      InkWell(
        key: ValueKey(fieldKey),
        borderRadius: BorderRadius.circular(8),
        onTap: enabled ? () => _pick(context) : null,
        child: InputDecorator(
          isEmpty: fixed.isEmpty && chosen.isEmpty,
          decoration: const InputDecoration(hintText: 'Select IDs…', suffixIcon: Icon(Icons.arrow_drop_down), contentPadding: EdgeInsets.fromLTRB(10, 8, 4, 8)),
          child: Wrap(spacing: 6, runSpacing: 6, children: [
            for (final p in fixed)
              Tooltip(
                message: p.seesAll ? 'Super Admin / Full access' : 'Employee record',
                child: Chip(label: Text(p.name), visualDensity: VisualDensity.compact, backgroundColor: AppColors.brand600.withValues(alpha: .1), labelStyle: const TextStyle(color: AppColors.brand600, fontWeight: FontWeight.w600, fontSize: 12)),
              ),
            for (final p in chosen)
              Chip(
                key: ValueKey('$fieldKey/chip/${p.id}'),
                label: Text(p.name),
                labelStyle: const TextStyle(fontSize: 12),
                visualDensity: VisualDensity.compact,
                onDeleted: enabled ? () => onChanged({...picked}..remove(p.id)) : null,
              ),
          ]),
        ),
      ),
      const SizedBox(height: 10),
    ]),
    );
  }

  Future<void> _pick(BuildContext context) async {
    final result = await showDialog<Set<String>>(context: context, builder: (_) => _PickLogins(title: title, people: people, picked: picked));
    if (result != null) onChanged(result);
  }
}

/// The dropdown's list: every ID (locked ones ticked and greyed), searchable, many at once.
class _PickLogins extends StatefulWidget {
  const _PickLogins({required this.title, required this.people, required this.picked});
  final String title;
  final List<KpiAccessPerson> people;
  final Set<String> picked;

  @override
  State<_PickLogins> createState() => _PickLoginsState();
}

class _PickLoginsState extends State<_PickLogins> {
  late final Set<String> _picked = {...widget.picked};
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final needle = _q.trim().toLowerCase();
    final shown = [for (final p in widget.people) if (needle.isEmpty || '${p.name} ${p.code} ${p.username} ${p.role}'.toLowerCase().contains(needle)) p];
    return AlertDialog(
      title: Text(widget.title),
      contentPadding: const EdgeInsets.fromLTRB(8, 12, 8, 0),
      content: SizedBox(
        width: 420,
        height: 420,
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8),
            child: TextField(
              key: const ValueKey('kpi/access/search'),
              autofocus: false,
              decoration: const InputDecoration(isDense: true, prefixIcon: Icon(Icons.search, size: 18), hintText: 'Search name, code, username or role'),
              onChanged: (v) => setState(() => _q = v),
            ),
          ),
          const SizedBox(height: 6),
          Expanded(
            child: shown.isEmpty
                ? const Center(child: Text('No ID matches.'))
                : ListView.builder(
                    itemCount: shown.length,
                    itemBuilder: (_, i) {
                      final p = shown[i];
                      final sub = [p.code, p.username, p.role, if (p.locked) (p.seesAll ? 'Super Admin / Full access' : 'Employee record')].where((x) => x.isNotEmpty).join(' · ');
                      return CheckboxListTile(
                        key: ValueKey('kpi/access/${p.id}'),
                        dense: true,
                        value: p.locked || _picked.contains(p.id),
                        onChanged: p.locked ? null : (v) => setState(() => v == true ? _picked.add(p.id) : _picked.remove(p.id)),
                        title: Text(p.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: sub.isEmpty ? null : Text(sub),
                        controlAffinity: ListTileControlAffinity.leading,
                      );
                    },
                  ),
          ),
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
        FilledButton(key: const ValueKey('kpi/access/done'), onPressed: () => Navigator.of(context).pop(_picked), child: Text('Done · ${_picked.length}')),
      ],
    );
  }
}
