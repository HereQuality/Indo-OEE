import 'package:flutter/material.dart';

import '../../../core/api/api_client.dart';
import '../../../core/api/endpoints.dart';
import '../../../core/utils/alerts.dart';
import '../../../core/widgets/form_widgets.dart' show PickAction, PickOption, showPicker;
import '../entry_form/entry_fields.dart';
import '../entry_form/entry_line_context.dart';

/// The Setup No. list of the PRESS, RIVET and SPM forms — each process its own
/// list ([sheet] = 'press', 'rivet', 'spm'), one for every login, kept on the
/// server (server/utils/setupNumbers.js; the web's SetupNoSelect.jsx).
/// Opening the box shows every number and, at the foot of the list, two
/// buttons: "Add new" (type a number; it joins the list and is picked for this
/// entry) and "Remove existing" (each number with its own Remove button).
/// Entries already saved with a removed number keep it.
class SetupNumbers {
  SetupNumbers._(this.sheet);

  /// The process sheet: 'press', 'rivet' or 'spm'.
  final String sheet;

  static final Map<String, SetupNumbers> _bySheet = {};

  /// The one list of [sheet], shared by every block of the form.
  static SetupNumbers of(String sheet) => _bySheet.putIfAbsent(sheet, () => SetupNumbers._(sheet));

  String get path => '${Endpoints.v1}/$sheet-sheet/setup-numbers';

  /// The list as last read or changed (null = not read yet).
  final ValueNotifier<List<String>?> list = ValueNotifier<List<String>?>(null);

  static List<String> _strings(dynamic data) => data is List ? [for (final s in data) '$s'] : const [];

  Future<List<String>> load() async {
    final body = await Api.get(path);
    return list.value = _strings(body['data']);
  }

  /// Adds [value]; returns the number as saved.
  Future<String> add(String value) async {
    final body = await Api.post(path, body: {'value': value});
    list.value = _strings(body['data']);
    return '${body['value'] ?? value}';
  }

  Future<void> remove(String value) async {
    final body = await Api.delete('$path/${Uri.encodeComponent(value)}');
    list.value = _strings(body['data']);
  }
}

/// The form's Setup No. box (web: `<SetupNoSelect sheet=… />`): this process's
/// list, with "Add new" / "Remove existing" at its foot.
Widget setupNoBox(EntryLineContext c, {required String sheet, required String processName}) {
  const field = 'setupNo';
  final current = c.text(field);
  return c.keyed(
    field,
    Builder(
      builder: (ctx) => EntryPickerBox(
        key: ValueKey('entry${c.index}/$field'),
        text: current,
        hint: 'Select setup no.',
        invalid: c.err(field) != null,
        focusNode: c.nodeFor(field),
        semanticsLabel: 'Setup No.',
        onTap: () => pickSetupNo(ctx, sheet: sheet, processName: processName, current: current, onPicked: (v) => c.set(field, v)),
      ),
    ),
  );
}

const int _setupNoMax = 40;

String _tidy(String s) => s.replaceAll(RegExp(r'\s+'), ' ').trim();

/// The Setup No. box's tap: the list with "Add new" / "Remove existing" at its
/// foot. [onPicked] gets the chosen number ('' = cleared, or the number this
/// entry had was removed).
Future<void> pickSetupNo(
  BuildContext context, {
  required String sheet,
  required String processName,
  required String current,
  required ValueChanged<String> onPicked,
}) async {
  final store = SetupNumbers.of(sheet);
  List<String> options;
  try {
    options = store.list.value ?? await store.load();
  } catch (e) {
    Alerts.error(e is ApiException ? e.message : "Couldn't load the Setup No. list. Please try again.");
    return;
  }
  // A cached list is shown at once; a fresh read brings in another login's change for next time.
  if (store.list.value != null) store.load().ignore();
  if (!context.mounted) return;
  final r = await showPicker<String>(
    context,
    title: 'Setup No.',
    options: [for (final o in options) PickOption<String>(o, o)],
    selected: options.contains(current) ? current : null,
    allowClear: true,
    actions: [
      const PickAction('add', 'Add new', Icons.add_rounded),
      PickAction('remove', 'Remove existing', Icons.delete_outline_rounded, destructive: true, enabled: options.isNotEmpty),
    ],
  );
  if (r == null || !context.mounted) return;
  switch (r.action) {
    case 'add':
      final added = await showDialog<String>(context: context, builder: (_) => _AddSetupNoDialog(store: store, processName: processName));
      if (added != null) onPicked(added);
    case 'remove':
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        useSafeArea: true,
        builder: (_) => _RemoveSetupNoSheet(store: store, onRemoved: (s) {
          if (s == current) onPicked('');
        }),
      );
    default:
      onPicked(r.value ?? '');
  }
}

class _AddSetupNoDialog extends StatefulWidget {
  const _AddSetupNoDialog({required this.store, required this.processName});
  final SetupNumbers store;
  final String processName;

  @override
  State<_AddSetupNoDialog> createState() => _AddSetupNoDialogState();
}

class _AddSetupNoDialogState extends State<_AddSetupNoDialog> {
  final _text = TextEditingController();
  String? _problem;
  bool _busy = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _add() async {
    if (_busy) return;
    final v = _tidy(_text.text);
    final have = widget.store.list.value ?? const <String>[];
    final problem = v.isEmpty
        ? 'Type the setup no. to add'
        : have.any((s) => s.toLowerCase() == v.toLowerCase())
            ? 'Setup No. $v is already in the list'
            : null;
    if (problem != null) {
      setState(() => _problem = problem);
      return;
    }
    setState(() {
      _busy = true;
      _problem = null;
    });
    try {
      final saved = await widget.store.add(v);
      Alerts.success('Setup No. $saved added');
      if (mounted) Navigator.pop(context, saved);
    } catch (e) {
      if (mounted) {
        setState(() {
          _busy = false;
          _problem = e is ApiException ? e.message : "Couldn't add it. Please try again.";
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final have = widget.store.list.value ?? const <String>[];
    return AlertDialog(
      title: const Text('Add a Setup No.'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              key: const ValueKey('setupNo/new'),
              controller: _text,
              autofocus: true,
              maxLength: _setupNoMax,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => _add(),
              onChanged: (_) {
                if (_problem != null) setState(() => _problem = null);
              },
              decoration: InputDecoration(labelText: 'New setup no.', hintText: 'e.g. 6', errorText: _problem, counterText: ''),
            ),
            const SizedBox(height: 8),
            Text(
              'It joins the list for every ${widget.processName} entry and is picked for this one.'
              '${have.isEmpty ? '' : ' In the list now: ${have.join(', ')}.'}',
              style: TextStyle(fontSize: 12.5, color: s.onSurfaceVariant),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: _busy ? null : () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton.icon(
          key: const ValueKey('setupNo/addSave'),
          onPressed: _busy ? null : _add,
          icon: const Icon(Icons.add_rounded, size: 18),
          label: Text(_busy ? 'Adding…' : 'Add'),
        ),
      ],
    );
  }
}

class _RemoveSetupNoSheet extends StatefulWidget {
  const _RemoveSetupNoSheet({required this.store, required this.onRemoved});
  final SetupNumbers store;
  final ValueChanged<String> onRemoved;

  @override
  State<_RemoveSetupNoSheet> createState() => _RemoveSetupNoSheetState();
}

class _RemoveSetupNoSheetState extends State<_RemoveSetupNoSheet> {
  String _busy = '';
  String? _problem;

  Future<void> _remove(String v) async {
    if (_busy.isNotEmpty) return;
    setState(() {
      _busy = v;
      _problem = null;
    });
    try {
      await widget.store.remove(v);
      widget.onRemoved(v);
      Alerts.success('Setup No. $v removed');
    } catch (e) {
      if (mounted) setState(() => _problem = e is ApiException ? e.message : "Couldn't remove it. Please try again.");
    } finally {
      if (mounted) setState(() => _busy = '');
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final media = MediaQuery.of(context);
    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: (media.size.height - media.padding.top) * 0.85),
      child: ValueListenableBuilder<List<String>?>(
        valueListenable: widget.store.list,
        builder: (context, list, _) {
          final numbers = list ?? const <String>[];
          return Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 8, 4),
                child: Row(
                  children: [
                    const Expanded(child: Text('Remove a Setup No.', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700))),
                    IconButton(tooltip: 'Close', icon: const Icon(Icons.close_rounded), onPressed: () => Navigator.pop(context)),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Text(
                  'Removing a number stops it being offered for new entries. Entries already saved with it keep it.',
                  style: TextStyle(fontSize: 12.5, color: s.onSurfaceVariant),
                ),
              ),
              if (_problem != null)
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                  child: Text(_problem!, style: TextStyle(color: s.error)),
                ),
              Divider(height: 1, color: s.outlineVariant),
              Flexible(
                child: numbers.isEmpty
                    ? Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text('The list is empty. Use "Add new" to add a setup no.', textAlign: TextAlign.center, style: TextStyle(color: s.onSurfaceVariant)),
                      )
                    : ListView.separated(
                        shrinkWrap: true,
                        itemCount: numbers.length,
                        separatorBuilder: (_, _) => Divider(height: 1, indent: 20, endIndent: 20, color: s.outlineVariant),
                        itemBuilder: (_, i) {
                          final v = numbers[i];
                          return ListTile(
                            minTileHeight: 52,
                            title: Text(v, style: const TextStyle(fontWeight: FontWeight.w600)),
                            trailing: OutlinedButton.icon(
                              key: ValueKey('setupNo/remove/$v'),
                              onPressed: _busy.isEmpty ? () => _remove(v) : null,
                              icon: const Icon(Icons.delete_outline_rounded, size: 18),
                              label: Text(_busy == v ? 'Removing…' : 'Remove'),
                              style: OutlinedButton.styleFrom(foregroundColor: s.error, side: BorderSide(color: s.error.withValues(alpha: 0.6))),
                            ),
                          );
                        },
                      ),
              ),
              Divider(height: 1, color: s.outlineVariant),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
                child: FilledButton(onPressed: _busy.isEmpty ? () => Navigator.pop(context) : null, child: const Text('Done')),
              ),
            ],
          );
        },
      ),
    );
  }
}
