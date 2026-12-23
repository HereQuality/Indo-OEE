import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../utils/formatters.dart';

/// Labelled text input (label above the box, like the web forms).
class AppTextField extends StatelessWidget {
  const AppTextField({
    super.key,
    required this.label,
    this.controller,
    this.initialValue,
    this.hint,
    this.validator,
    this.keyboardType,
    this.textInputAction,
    this.obscureText = false,
    this.maxLines = 1,
    this.minLines,
    this.enabled = true,
    this.readOnly = false,
    this.required = false,
    this.suffix,
    this.prefix,
    this.onChanged,
    this.onSubmitted,
    this.inputFormatters,
    this.maxLength,
    this.autofocus = false,
    this.helper,
    this.textCapitalization = TextCapitalization.none,
    this.autofillHints,
    this.focusNode,
  });

  final String label;
  final FocusNode? focusNode;
  final TextEditingController? controller;
  final String? initialValue;
  final String? hint;
  final String? helper;
  final String? Function(String?)? validator;
  final TextInputType? keyboardType;
  final TextInputAction? textInputAction;
  final bool obscureText;
  final int? maxLines;
  final int? minLines;
  final bool enabled;
  final bool readOnly;
  final bool required;
  final Widget? suffix;
  final Widget? prefix;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final List<TextInputFormatter>? inputFormatters;
  final int? maxLength;
  final bool autofocus;
  final TextCapitalization textCapitalization;
  final Iterable<String>? autofillHints;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        FieldLabel(label, required: required),
        const SizedBox(height: 6),
        TextFormField(
          controller: controller,
          focusNode: focusNode,
          initialValue: controller == null ? initialValue : null,
          validator: validator ?? (required ? (v) => (v == null || v.trim().isEmpty) ? '$label is required' : null : null),
          keyboardType: keyboardType,
          textInputAction: textInputAction,
          obscureText: obscureText,
          maxLines: obscureText ? 1 : maxLines,
          minLines: minLines,
          enabled: enabled,
          readOnly: readOnly,
          onChanged: onChanged,
          onFieldSubmitted: onSubmitted,
          inputFormatters: inputFormatters,
          maxLength: maxLength,
          autofocus: autofocus,
          textCapitalization: textCapitalization,
          autofillHints: autofillHints,
          autovalidateMode: AutovalidateMode.onUserInteraction,
          decoration: InputDecoration(
            hintText: hint,
            helperText: helper,
            suffixIcon: suffix,
            prefixIcon: prefix,
            counterText: '',
          ),
        ),
      ],
    );
  }
}

/// The small label above a field, with an optional red asterisk.
class FieldLabel extends StatelessWidget {
  const FieldLabel(this.text, {super.key, this.required = false});
  final String text;
  final bool required;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Text.rich(
      TextSpan(
        text: text,
        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: s.onSurface),
        children: [
          if (required) TextSpan(text: ' *', style: TextStyle(color: s.error)),
        ],
      ),
    );
  }
}

/// A picker option.
class PickOption<T> {
  const PickOption(this.value, this.label, {this.subtitle, this.detail, this.group, this.searchTerms});
  final T value;
  final String label;
  final String? subtitle;

  /// A smaller muted line under the subtitle (the web's "Drawing No.: x").
  final String? detail;

  /// A header shown above the first option of each run with this group (null =
  /// no header). Options keep the order given; the caller sorts them.
  final String? group;

  /// What a search matches, when it is not the label + subtitle (the web's part
  /// picker matches only the part name and Drawing No.).
  final List<String>? searchTerms;
}

/// A button at the foot of a picker's list (PRESS Setup No.'s "Add new" /
/// "Remove existing"). Tapping it closes the picker with [PickResult.action]
/// set to [id]; the caller does the rest.
class PickAction {
  const PickAction(this.id, this.label, this.icon, {this.destructive = false, this.enabled = true});
  final String id;
  final String label;
  final IconData icon;

  /// Shown in the error colour (a remove).
  final bool destructive;
  final bool enabled;
}

/// Searchable single-select bottom sheet. Returns the chosen option's value,
/// or null when dismissed. [allowClear] adds a "None" row that returns
/// [clearValue] (null by default — check [cleared] via the boolean wrapper if
/// you need to tell "dismissed" from "cleared"; use [showPicker] for that).
Future<PickResult<T>?> showPicker<T>(
  BuildContext context, {
  required String title,
  required List<PickOption<T>> options,
  T? selected,
  bool allowClear = false,
  bool searchable = true,
  bool alwaysSearch = false,
  List<PickAction> actions = const [],
}) {
  return showModalBottomSheet<PickResult<T>>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (ctx) => _PickerSheet<T>(
      title: title,
      options: options,
      selected: selected,
      allowClear: allowClear,
      searchable: searchable,
      alwaysSearch: alwaysSearch,
      actions: actions,
    ),
  );
}

class PickResult<T> {
  const PickResult(this.value, {this.action});
  final T? value; // null = cleared (or an action was tapped)

  /// The [PickAction.id] tapped at the foot of the list; null = an option or Clear.
  final String? action;
}

class _PickerSheet<T> extends StatefulWidget {
  const _PickerSheet({
    required this.title,
    required this.options,
    required this.selected,
    required this.allowClear,
    required this.searchable,
    this.alwaysSearch = false,
    this.actions = const [],
  });
  final bool alwaysSearch;
  final List<PickAction> actions;
  final String title;
  final List<PickOption<T>> options;
  final T? selected;
  final bool allowClear;
  final bool searchable;

  @override
  State<_PickerSheet<T>> createState() => _PickerSheetState<T>();
}

class _PickerSheetState<T> extends State<_PickerSheet<T>> {
  final _search = TextEditingController();
  late final ScrollController _scroll;
  String _q = '';

  bool get _showSearch => widget.searchable && (widget.alwaysSearch || widget.options.length > 6);

  @override
  void initState() {
    super.initState();
    // A long list opens at the current choice (a couple of rows of context
    // above it) instead of making the person scroll down to find it again.
    final at = widget.options.indexWhere((o) => o.value == widget.selected);
    final row = widget.options.any((o) => o.subtitle != null) ? 68.0 : 52.0;
    _scroll = ScrollController(initialScrollOffset: at > 3 ? (at - 2) * row : 0);
  }

  @override
  void dispose() {
    _search.dispose();
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final q = _q.trim().toLowerCase();
    final list = q.isEmpty
        ? widget.options
        : widget.options
            .where((o) => o.searchTerms != null
                ? o.searchTerms!.any((t) => t.toLowerCase().contains(q))
                : o.label.toLowerCase().contains(q) || (o.subtitle ?? '').toLowerCase().contains(q))
            .toList();
    final media = MediaQuery.of(context);
    final maxH = (media.size.height - media.viewInsets.bottom - media.padding.top) * 0.85;
    // Landscape with the keyboard up (or a huge text size): tighten the chrome so
    // the header and the search box still leave room for a row or two.
    final compact = maxH < 260;
    final selectedTint = s.primary.withValues(alpha: s.brightness == Brightness.dark ? 0.22 : 0.10);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxH),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: EdgeInsets.fromLTRB(20, 0, 8, compact ? 0 : 8),
              child: Row(
                children: [
                  Expanded(child: Text(widget.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700))),
                  if (widget.allowClear && widget.selected != null)
                    TextButton(onPressed: () => Navigator.pop(context, PickResult<T>(null)), child: const Text('Clear')),
                  IconButton(
                    tooltip: 'Close',
                    icon: const Icon(Icons.close_rounded),
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
            ),
            if (_showSearch)
              Padding(
                padding: EdgeInsets.fromLTRB(16, 0, 16, compact ? 4 : 8),
                child: TextField(
                  controller: _search,
                  autofocus: false,
                  textInputAction: TextInputAction.search,
                  onChanged: (v) => setState(() => _q = v),
                  decoration: InputDecoration(
                    isDense: compact,
                    prefixIcon: const Icon(Icons.search),
                    hintText: 'Search ${widget.title.toLowerCase()}',
                    suffixIcon: _q.isEmpty
                        ? null
                        : IconButton(
                            tooltip: 'Clear search',
                            icon: const Icon(Icons.cancel_rounded, size: 20),
                            onPressed: () {
                              _search.clear();
                              setState(() => _q = '');
                            },
                          ),
                  ),
                ),
              ),
            Divider(height: 1, color: s.outlineVariant),
            Flexible(
              child: widget.options.isEmpty || list.isEmpty
                  ? Padding(
                      padding: const EdgeInsets.fromLTRB(24, 32, 24, 32),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.search_off_rounded, size: 32, color: s.onSurfaceVariant),
                          const SizedBox(height: 8),
                          Text(
                            widget.options.isEmpty ? 'Nothing to choose from yet' : 'No matches for “${_q.trim()}”',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: s.onSurfaceVariant),
                          ),
                        ],
                      ),
                    )
                  : ListView.separated(
                      controller: _scroll,
                      shrinkWrap: true,
                      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                      itemCount: list.length,
                      separatorBuilder: (_, _) => Divider(height: 1, indent: 20, endIndent: 20, color: s.outlineVariant),
                      itemBuilder: (_, i) {
                        final o = list[i];
                        final sel = o.value == widget.selected;
                        final header = o.group != null && (i == 0 || list[i - 1].group != o.group);
                        final tile = Semantics(
                          selected: sel,
                          child: ListTile(
                            minTileHeight: 52,
                            tileColor: sel ? selectedTint : null,
                            title: Text(o.label, style: TextStyle(fontWeight: sel ? FontWeight.w700 : FontWeight.w500)),
                            subtitle: (o.subtitle == null && o.detail == null)
                                ? null
                                : Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      if (o.subtitle != null) Text(o.subtitle!),
                                      if (o.detail != null)
                                        Text(o.detail!, style: TextStyle(fontSize: 12.5, color: s.onSurfaceVariant)),
                                    ],
                                  ),
                            trailing: sel ? Icon(Icons.check_circle, color: s.primary) : null,
                            onTap: () => Navigator.pop(context, PickResult<T>(o.value)),
                          ),
                        );
                        if (!header) return tile;
                        return Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Container(
                              color: s.surfaceContainerHighest.withValues(alpha: 0.6),
                              padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
                              child: Text(
                                o.group!,
                                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: s.onSurfaceVariant),
                              ),
                            ),
                            tile,
                          ],
                        );
                      },
                    ),
            ),
            SizedBox(height: widget.options.isEmpty ? 8 : (compact ? 0 : 4)),
            // The foot buttons stay in view under a long list (outside its scroll).
            if (widget.actions.isNotEmpty) ...[
              Divider(height: 1, color: s.outlineVariant),
              Padding(
                padding: EdgeInsets.fromLTRB(16, compact ? 6 : 10, 16, compact ? 6 : 12),
                child: Row(
                  children: [
                    for (var i = 0; i < widget.actions.length; i++) ...[
                      if (i > 0) const SizedBox(width: 10),
                      Expanded(child: _actionButton(context, widget.actions[i])),
                    ],
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _actionButton(BuildContext context, PickAction a) {
    final s = Theme.of(context).colorScheme;
    final color = a.destructive ? s.error : s.primary;
    return OutlinedButton.icon(
      key: ValueKey('pickAction/${a.id}'),
      onPressed: a.enabled ? () => Navigator.pop(context, PickResult<T>(null, action: a.id)) : null,
      icon: Icon(a.icon, size: 18),
      label: Text(a.label, maxLines: 1, overflow: TextOverflow.ellipsis),
      style: OutlinedButton.styleFrom(
        foregroundColor: color,
        side: BorderSide(color: a.enabled ? color.withValues(alpha: 0.6) : s.outlineVariant),
        minimumSize: const Size(0, 44),
        padding: const EdgeInsets.symmetric(horizontal: 10),
      ),
    );
  }
}

/// A form field that looks like a dropdown and opens a searchable sheet.
class AppDropdownField<T> extends FormField<T> {
  AppDropdownField({
    super.key,
    required String label,
    required List<PickOption<T>> options,
    T? value,
    ValueChanged<T?>? onChanged,
    String? hint,
    bool required = false,
    bool allowClear = false,
    super.enabled,
    String? Function(T?)? validator,
  }) : super(
          initialValue: value,
          autovalidateMode: AutovalidateMode.onUserInteraction,
          validator: validator ?? (required ? (v) => v == null ? '$label is required' : null : null),
          builder: (state) {
            final ctx = state.context;
            final s = Theme.of(ctx).colorScheme;
            String? shown;
            for (final o in options) {
              if (o.value == state.value) shown = o.label;
            }
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                FieldLabel(label, required: required),
                const SizedBox(height: 6),
                InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: !enabled
                      ? null
                      : () async {
                          FocusScope.of(ctx).unfocus();
                          final r = await showPicker<T>(
                            ctx,
                            title: label,
                            options: options,
                            selected: state.value,
                            allowClear: allowClear,
                          );
                          if (r != null) {
                            state.didChange(r.value);
                            onChanged?.call(r.value);
                          }
                        },
                  child: InputDecorator(
                    isEmpty: shown == null,
                    decoration: InputDecoration(
                      hintText: hint ?? 'Select',
                      errorText: state.errorText,
                      suffixIcon: const Icon(Icons.keyboard_arrow_down_rounded),
                      enabled: enabled,
                    ),
                    child: Text(
                      shown ?? '',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: enabled ? s.onSurface : s.onSurfaceVariant),
                    ),
                  ),
                ),
              ],
            );
          },
        );
}

/// Date form field (native date picker). Value is a DateTime (date only).
class AppDateField extends FormField<DateTime> {
  AppDateField({
    super.key,
    required String label,
    DateTime? value,
    ValueChanged<DateTime?>? onChanged,
    bool required = false,
    super.enabled,
    DateTime? firstDate,
    DateTime? lastDate,
    String? Function(DateTime?)? validator,
  }) : super(
          initialValue: value,
          autovalidateMode: AutovalidateMode.onUserInteraction,
          validator: validator ?? (required ? (v) => v == null ? '$label is required' : null : null),
          builder: (state) {
            final ctx = state.context;
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                FieldLabel(label, required: required),
                const SizedBox(height: 6),
                InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: !enabled
                      ? null
                      : () async {
                          FocusScope.of(ctx).unfocus();
                          final now = DateTime.now();
                          final picked = await showDatePicker(
                            context: ctx,
                            initialDate: state.value ?? now,
                            firstDate: firstDate ?? DateTime(2020),
                            lastDate: lastDate ?? DateTime(now.year + 5),
                          );
                          if (picked != null) {
                            state.didChange(picked);
                            onChanged?.call(picked);
                          }
                        },
                  child: InputDecorator(
                    isEmpty: state.value == null,
                    decoration: InputDecoration(
                      hintText: 'Select date',
                      errorText: state.errorText,
                      suffixIcon: const Icon(Icons.calendar_today_outlined, size: 20),
                      enabled: enabled,
                    ),
                    child: Text(state.value == null ? '' : Fmt.date(state.value)),
                  ),
                ),
              ],
            );
          },
        );
}

/// Time form field (native time picker). Value is "HH:mm" (24h).
class AppTimeField extends FormField<String> {
  AppTimeField({
    super.key,
    required String label,
    String? value,
    ValueChanged<String?>? onChanged,
    bool required = false,
    super.enabled,
    String? Function(String?)? validator,
  }) : super(
          initialValue: value,
          autovalidateMode: AutovalidateMode.onUserInteraction,
          validator: validator ?? (required ? (v) => (v == null || v.isEmpty) ? '$label is required' : null : null),
          builder: (state) {
            final ctx = state.context;
            TimeOfDay initial = TimeOfDay.now();
            final m = RegExp(r'^(\d{1,2}):(\d{2})').firstMatch(state.value ?? '');
            if (m != null) initial = TimeOfDay(hour: int.parse(m.group(1)!), minute: int.parse(m.group(2)!));
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                FieldLabel(label, required: required),
                const SizedBox(height: 6),
                InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: !enabled
                      ? null
                      : () async {
                          FocusScope.of(ctx).unfocus();
                          final picked = await showTimePicker(context: ctx, initialTime: initial);
                          if (picked != null) {
                            final hm = '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}';
                            state.didChange(hm);
                            onChanged?.call(hm);
                          }
                        },
                  child: InputDecorator(
                    isEmpty: (state.value ?? '').isEmpty,
                    decoration: InputDecoration(
                      hintText: 'Select time',
                      errorText: state.errorText,
                      suffixIcon: const Icon(Icons.schedule, size: 20),
                      enabled: enabled,
                    ),
                    child: Text(Fmt.hm12(state.value, empty: '')),
                  ),
                ),
              ],
            );
          },
        );
}

/// Filled primary button that shows a spinner while [loading].
class PrimaryButton extends StatelessWidget {
  const PrimaryButton({super.key, required this.label, required this.onPressed, this.loading = false, this.icon, this.expand = true});
  final String label;
  final VoidCallback? onPressed;
  final bool loading;
  final IconData? icon;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    final child = loading
        ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
        : Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[Icon(icon, size: 18), const SizedBox(width: 8)],
              Flexible(child: Text(label, overflow: TextOverflow.ellipsis)),
            ],
          );
    final btn = FilledButton(onPressed: loading ? null : onPressed, child: child);
    return expand ? SizedBox(width: double.infinity, child: btn) : btn;
  }
}

/// Search box for list screens. A × appears once there is text, so a search is
/// one tap to undo instead of holding backspace.
class SearchField extends StatefulWidget {
  const SearchField({super.key, required this.onChanged, this.hint = 'Search', this.controller});
  final ValueChanged<String> onChanged;
  final String hint;
  final TextEditingController? controller;

  @override
  State<SearchField> createState() => _SearchFieldState();
}

class _SearchFieldState extends State<SearchField> {
  TextEditingController? _own;
  late TextEditingController _c;
  bool _hasText = false;

  @override
  void initState() {
    super.initState();
    _attach();
  }

  void _attach() {
    _c = widget.controller ?? (_own ??= TextEditingController());
    _hasText = _c.text.isNotEmpty;
    _c.addListener(_onText);
  }

  void _onText() {
    final has = _c.text.isNotEmpty;
    if (has != _hasText && mounted) setState(() => _hasText = has);
  }

  @override
  void didUpdateWidget(SearchField old) {
    super.didUpdateWidget(old);
    if (widget.controller != old.controller) {
      _c.removeListener(_onText);
      _attach();
    }
  }

  @override
  void dispose() {
    _c.removeListener(_onText);
    _own?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
        controller: _c,
        onChanged: widget.onChanged,
        textInputAction: TextInputAction.search,
        decoration: InputDecoration(
          hintText: widget.hint,
          prefixIcon: const Icon(Icons.search),
          suffixIcon: _hasText
              ? IconButton(
                  tooltip: 'Clear search',
                  icon: const Icon(Icons.cancel_rounded, size: 20),
                  onPressed: () {
                    _c.clear();
                    widget.onChanged('');
                  },
                )
              : null,
          isDense: true,
          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        ),
      );
}
