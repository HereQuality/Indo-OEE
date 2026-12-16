import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/theme/app_colors.dart';
import 'kpi_logic.dart';
import 'kpi_models.dart';
import 'kpi_widgets.dart';

/// One department's KPI sheet for a year — the company's Google Sheet, on the
/// screen: a row per month, a column per objective (client KpiSheet.jsx). A
/// typed objective's cells are boxes (type the month's figure; the screen's
/// Save bar sends them together); an entries objective's cells show the OK
/// Qty summed from the data entries. Under the 12 months: Year, Counted as,
/// Target and Achievement rows.
class KpiSheetCard extends StatelessWidget {
  const KpiSheetCard({
    super.key,
    required this.year,
    required this.month,
    this.toMonth = 0,
    required this.department,
    required this.objectives,
    required this.edits,
    required this.onCell,
    required this.canEdit,
    required this.onEdit,
    this.onAdd,
    this.folded,
    this.onToggle,
    this.dateButton,
  });

  final int year;
  /// The month picked at the top — its row is marked.
  final int month;
  /// Date › Range: the last month (> [month]) — the sheet then shows only
  /// month..toMonth, with the range's total / achievement under them.
  final int toMonth;
  bool get _ranged => toMonth > month && toMonth <= 12;
  bool _shows(int m) => !_ranged || (m >= month && m <= toMonth);
  final KpiDepartment department;
  final List<KpiObjective> objectives;
  /// What's typed and not yet saved: `{ "id:month": text }`.
  final Map<String, String> edits;
  final void Function(KpiObjective o, int month, String text) onCell;
  final bool canEdit;
  final ValueChanged<KpiObjective> onEdit;
  final ValueChanged<KpiDepartment>? onAdd;
  /// null = always open (one department picked); true/false = folded to its header line / open, with an Open / Close button.
  final bool? folded;
  final VoidCallback? onToggle;
  /// The screen's Date button (and its Clear), shown in the card's header.
  final Widget? dateButton;

  static const _monthW = 84.0;
  static const _colW = 150.0;
  static const _headH = 104.0;
  static const _bandH = 36.0;
  static const _footH = 44.0;
  static const _rowH = 40.0;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    final isFolded = folded == true;
    final typed = objectives.fold<int>(0, (a, o) => a + o.monthsWithData);
    return Card(
      elevation: 0,
      margin: const EdgeInsets.only(bottom: 12),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: s.outlineVariant)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 8, 6),
          child: Row(children: [
            Expanded(
              child: InkWell(
                onTap: onToggle,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${department.name} · $year', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15), overflow: TextOverflow.ellipsis),
                  Text(
                    isFolded
                        ? '${objectives.length} objective${objectives.length == 1 ? '' : 's'} · $typed month figure${typed == 1 ? '' : 's'} typed · tap to open'
                        : '${objectives.length} objective${objectives.length == 1 ? '' : 's'}${canEdit && objectives.any((o) => o.manual) ? " · type a month's figure in its box, then Save" : ''}',
                    style: muted,
                  ),
                ]),
              ),
            ),
            if (folded != null) TextButton(onPressed: onToggle, child: Text(isFolded ? 'Open' : 'Close')),
            if (onAdd != null && !isFolded) TextButton.icon(onPressed: () => onAdd!(department), icon: const Icon(Icons.add, size: 18), label: const Text('Add Objective')),
          ]),
        ),
        if (dateButton != null && !isFolded) Padding(padding: const EdgeInsets.fromLTRB(12, 0, 12, 8), child: Align(alignment: Alignment.centerLeft, child: dateButton)),
        if (isFolded)
          const SizedBox(height: 4)
        else if (objectives.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            child: Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 4, children: [
              Text('No objective for ${department.name} in $year yet.', style: muted),
              if (onAdd != null) Text('Tap Add Objective.', style: muted),
            ]),
          )
        else
          _grid(context),
      ]),
    );
  }

  Widget _grid(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final head = s.surfaceContainerHighest.withValues(alpha: .6);
    // Darker, slightly thicker grid lines so the sheet reads like the Excel one.
    final border = BorderSide(color: Color.lerp(s.outlineVariant, s.outline, .6)!, width: 1.3);
    // Target is / Baseline / Owner / Remarks rows only when some objective has them.
    // KPI first, its objectives under it: the columns go KPI by KPI.
    final groups = kpiGroups(this.objectives);
    final objectives = [for (final g in groups) ...g.objectives];
    final banded = groups.any((g) => g.kpi.isNotEmpty);
    final extra = sheetExtraRows(objectives);
    final before = [for (final r in extra) if (r.key == 'period' || r.key == 'baseline') r];
    final after = [for (final r in extra) if (r.key == 'owner' || r.key == 'remarks') r];
    final footLabels = [_ranged ? rangeLabel(month, toMonth).toUpperCase() : 'YEAR', 'COUNTED AS', 'TARGET', for (final r in before) r.label, 'ACHIEVEMENT', for (final r in after) r.label];
    // The fixed Month column and the scrolling objective columns share every row height.
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Column(children: [
        _box(_monthW, _headH, const Text('Month', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 12)), color: head, border: border),
        for (var i = 0; i < 12; i++)
          if (_shows(i + 1)) _box(_monthW, _rowH, Text('${kpiMonths[i]} - $year', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 12, color: i + 1 == month ? AppColors.brand600 : null)), color: i + 1 == month ? AppColors.brand600.withValues(alpha: .08) : null, border: border),
        for (final label in footLabels) _box(_monthW, _footH, Text(label, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: .4, color: s.onSurfaceVariant)), color: head, border: border),
      ]),
      Expanded(
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Column(children: [
            Row(crossAxisAlignment: CrossAxisAlignment.start, key: const ValueKey('kpi/sheet/head'), children: [
              for (final g in groups)
                if (banded && g.kpi.isNotEmpty)
                  Column(children: [
                    _box(_colW * g.objectives.length, _bandH, Text(g.kpi, maxLines: 2, overflow: TextOverflow.ellipsis, textAlign: g.objectives.length > 3 ? TextAlign.left : TextAlign.center, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, height: 1.15)), color: head, border: border, align: g.objectives.length > 3 ? Alignment.centerLeft : Alignment.center),
                    Row(children: [for (final o in g.objectives) _head(context, o, head, border, height: _headH - _bandH, label: o.objective)]),
                  ])
                else
                  for (final o in g.objectives) _head(context, o, head, border, label: kpiTitle(o)),
            ]),
            for (var i = 0; i < 12; i++)
              if (_shows(i + 1)) Row(children: [for (final o in objectives) _cell(context, o, i + 1, border)]),
            Row(children: [for (final o in objectives) _foot(context, o, _Foot.year, head, border)]),
            Row(children: [for (final o in objectives) _foot(context, o, _Foot.how, head, border)]),
            Row(children: [for (final o in objectives) _foot(context, o, _Foot.target, head, border)]),
            for (final r in before) Row(key: ValueKey('kpi/sheet/row/${r.key}'), children: [for (final o in objectives) _extra(context, o, r, head, border)]),
            Row(children: [for (final o in objectives) _foot(context, o, _Foot.achievement, head, border)]),
            for (final r in after) Row(key: ValueKey('kpi/sheet/row/${r.key}'), children: [for (final o in objectives) _extra(context, o, r, head, border)]),
          ]),
        ),
      ),
    ]);
  }

  Widget _box(double w, double h, Widget child, {Color? color, required BorderSide border, Alignment align = Alignment.centerLeft, EdgeInsets padding = const EdgeInsets.symmetric(horizontal: 8)}) => Container(
        width: w,
        height: h,
        alignment: align,
        padding: padding,
        decoration: BoxDecoration(color: color, border: Border(right: border, bottom: border)),
        child: child,
      );

  // A Year / Target / Achievement cell under the 12 months.
  Widget _foot(BuildContext context, KpiObjective o, _Foot row, Color color, BorderSide border) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.outline);
    final r = _ranged ? rangeSummary(o, month, toMonth) : (value: o.yearValue, pct: o.yearPct, status: o.yearStatus);
    final total = _ranged ? rangeText(o, month, toMonth) : yearText(o);
    final Widget child = switch (row) {
      _Foot.year => total == '—'
          ? Text('—', style: muted)
          : Text.rich(
              TextSpan(children: [
                TextSpan(text: total, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
              ]),
              key: ValueKey('kpi/sheet/year/${o.id}'),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
      _Foot.how => Text(yearHow(o), key: ValueKey('kpi/sheet/how/${o.id}'), textAlign: TextAlign.center, maxLines: 2, style: TextStyle(fontSize: 11, color: s.onSurfaceVariant)),
      _Foot.target => targetText(o) == 'No target'
          ? Text('No target', style: muted.copyWith(fontStyle: FontStyle.italic))
          : Text(targetText(o).replaceFirst(RegExp(r'^Target '), ''), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
      _Foot.achievement => r.pct == null
          ? Text('—', style: muted)
          : Column(key: ValueKey('kpi/sheet/ach/${o.id}'), mainAxisSize: MainAxisSize.min, children: [
              Text(fmtPct(r.pct), style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
              const SizedBox(height: 3),
              SizedBox(width: 100, height: 4, child: AchievementBar(pct: r.pct, status: r.status)),
            ]),
    };
    return _box(_colW, _footH, child, color: color, border: border, align: Alignment.center);
  }

  // A Target is / Baseline / Owner / Remarks cell; "—" where this objective has none.
  Widget _extra(BuildContext context, KpiObjective o, SheetExtraRow r, Color color, BorderSide border) {
    final s = Theme.of(context).colorScheme;
    final t = r.text(o);
    return _box(
      _colW,
      _footH,
      Tooltip(message: t, child: Text(t.isEmpty ? '—' : t, textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: t.isEmpty ? s.outline : s.onSurface))),
      color: color,
      border: border,
      align: Alignment.center,
    );
  }

  Widget _head(BuildContext context, KpiObjective o, Color color, BorderSide border, {double height = _headH, required String label}) {
    final s = Theme.of(context).colorScheme;
    return _box(
      _colW,
      height,
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Flexible(child: Tooltip(message: '${o.kpi.isEmpty ? '' : 'KPI: ${o.kpi}\n'}${o.objective}\nMOU: ${unitOf(o)} · ${o.manual ? (o.lowerIsBetter ? 'lower is better' : 'higher is better') : 'auto from the entries'}\n${targetText(o)}${o.autoLabel == null ? '' : '\nAuto-filled from ${o.autoLabel} — a month you type keeps your figure'}', child: Text(label, softWrap: true, overflow: TextOverflow.fade, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, height: 1.2)))),
            if (o.autoLabel != null) Padding(padding: const EdgeInsets.only(top: 3), child: KpiAutoChip(key: ValueKey('kpi/sheet/auto/${o.id}'))),
          ]),
        ),
        if (canEdit)
          Column(mainAxisSize: MainAxisSize.min, children: [
            if (canEdit) InkWell(onTap: () => onEdit(o), child: Tooltip(message: 'Edit', child: Padding(padding: const EdgeInsets.all(3), child: Icon(Icons.edit_outlined, size: 16, color: s.onSurfaceVariant)))),
          ]),
      ]),
      color: color,
      border: border,
      align: Alignment.topLeft,
      padding: const EdgeInsets.fromLTRB(8, 6, 4, 4),
    );
  }

  Widget _cell(BuildContext context, KpiObjective o, int month, BorderSide border) {
    final m = o.months.length >= month ? o.months[month - 1] : null;
    final unit = unitOf(o);
    final picked = month == this.month;
    if (!o.manual || !canEdit) {
      final has = m?.has == true;
      final shown = has ? fmtValue(o.okQtyUom == '%' && !o.manual ? m!.qualityPct : m!.value, unit) : '—';
      return Tooltip(
        message: has ? '${m!.pctOfTarget == null ? '' : '${fmtPct(m.pctOfTarget)} of target'}${m.source == 'excel' ? ' · loaded from Excel' : ''}${m.auto ? '${m.pctOfTarget == null ? '' : ' · '}Auto-filled from ${o.autoLabel ?? 'the software'}' : ''}' : (o.manual ? 'No figure this month' : 'No entries this month'),
        child: _box(
          _colW,
          _rowH,
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            Text(shown, style: TextStyle(fontWeight: has ? FontWeight.w600 : FontWeight.w400, color: has ? null : Theme.of(context).colorScheme.outline)),
            if (m?.source == 'excel') Padding(padding: const EdgeInsets.only(left: 4), child: Text('Excel', style: TextStyle(fontSize: 10, color: Theme.of(context).colorScheme.onSurfaceVariant))),
            if (m?.auto == true) const Padding(padding: EdgeInsets.only(left: 4), child: KpiAutoChip()),
          ]),
          color: has ? statusTint(m!.status) : (picked ? AppColors.brand600.withValues(alpha: .05) : null),
          border: border,
          align: Alignment.center,
        ),
      );
    }
    final key = cellKey(o.id, month);
    final serverText = serverCellText(o, month);
    final text = edits[key] ?? serverText;
    final dirty = edits.containsKey(key) && edits[key]!.trim() != serverText;
    final problem = cellProblem(text, unit);
    final shown = m?.has == true;
    final tint = dirty ? AppColors.brand600.withValues(alpha: .14) : shown ? statusTint(m!.status) : (picked ? AppColors.brand600.withValues(alpha: .05) : null);
    // A month nobody typed, filled from the software: the box shows its figure; typing over it keeps yours.
    final auto = m?.auto == true && !dirty;
    final cell = Container(
      width: _colW,
      height: _rowH,
      decoration: BoxDecoration(color: tint, border: Border(right: border, bottom: border)),
      foregroundDecoration: problem == null ? null : BoxDecoration(border: Border.all(color: AppColors.critical, width: 2)),
      child: unit == 'Yes/No'
          ? _YesNoCell(text: text, onChanged: (v) => onCell(o, month, v))
          : CellField(
              fieldKey: key,
              text: text,
              label: '${o.objective} ${kpiMonths[month - 1]}',
              placeholder: m?.source == 'excel' && !dirty ? '${m!.value} (Excel)' : (auto ? autoCellText(o, month) : ''),
              auto: auto,
              suffix: unitSuffix(unit),
              unit: unit,
              onChanged: (v) => onCell(o, month, v),
            ),
    );
    return auto ? Tooltip(message: '${m!.pctOfTarget == null ? '' : '${fmtPct(m.pctOfTarget)} of target · '}Auto-filled from ${o.autoLabel ?? 'the software'} — type to use your own figure', child: cell) : cell;
  }
}

/// The small "Auto" mark: a column / month filled from the software's own figure.
class KpiAutoChip extends StatelessWidget {
  const KpiAutoChip({super.key});
  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
      decoration: BoxDecoration(color: (dark ? const Color(0xFF6EA8FE) : const Color(0xFF0D6EFD)).withValues(alpha: dark ? .18 : .12), borderRadius: BorderRadius.circular(4)),
      child: Text('Auto', style: TextStyle(fontSize: 9.5, height: 1.2, fontWeight: FontWeight.w700, color: dark ? const Color(0xFF9EC5FE) : const Color(0xFF0B5ED7))),
    );
  }
}

/// A sheet cell's text box. Keeps its own controller so typing isn't disturbed
/// by rebuilds; takes the outside text when it changes while the box isn't focused
/// (Discard, a reload).
class CellField extends StatefulWidget {
  const CellField({super.key, required this.fieldKey, required this.text, required this.label, required this.onChanged, this.placeholder = '', this.suffix = '', this.onDone, this.enabled = true, this.unit = '', this.auto = false});
  /// The placeholder is the software's own figure (an auto-filled month): shown as a figure, marked "Auto".
  final bool auto;
  final String fieldKey;
  /// The MOU — a keystroke its rule refuses (a % over 100, a decimal in Nos.) is not taken.
  final String unit;
  final String text;
  final String label;
  final String placeholder;
  /// The unit, shown after the figure ("%", "₹", "Nos."); read from the objective each build, so changing its unit changes every cell.
  final String suffix;
  final ValueChanged<String> onChanged;
  /// Called when the box loses focus or the keyboard's done is tapped.
  final VoidCallback? onDone;
  final bool enabled;
  @override
  State<CellField> createState() => _CellFieldState();
}

class _CellFieldState extends State<CellField> {
  late final TextEditingController _c = TextEditingController(text: widget.text);
  final _focus = FocusNode();

  @override
  void initState() {
    super.initState();
    _focus.addListener(() {
      if (!_focus.hasFocus) widget.onDone?.call();
    });
  }

  @override
  void didUpdateWidget(CellField old) {
    super.didUpdateWidget(old);
    if (widget.text != _c.text && !_focus.hasFocus) _c.text = widget.text;
  }

  @override
  void dispose() {
    _c.dispose();
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
        controller: _c,
        focusNode: _focus,
        enabled: widget.enabled,
        textAlign: TextAlign.center,
        keyboardType: TextInputType.numberWithOptions(decimal: (mouRules[widget.unit]?.dp ?? 1) > 0),
        inputFormatters: [TextInputFormatter.withFunction((before, after) => typedOk(after.text, widget.unit) ? after : before)],
        textInputAction: TextInputAction.done,
        onSubmitted: (_) => widget.onDone?.call(),
        style: const TextStyle(fontSize: 14),
        decoration: InputDecoration(
          isDense: true,
          border: InputBorder.none,
          contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
          hintText: widget.placeholder,
          hintStyle: widget.auto
              ? TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Theme.of(context).colorScheme.onSurface.withValues(alpha: .9))
              : TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.outline),
          prefixIcon: widget.auto ? const Padding(padding: EdgeInsets.only(left: 6), child: KpiAutoChip()) : null,
          prefixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
          suffixText: widget.suffix.isEmpty ? null : widget.suffix,
          suffixStyle: TextStyle(fontSize: 11, color: Theme.of(context).colorScheme.onSurfaceVariant),
          semanticCounterText: widget.label,
        ),
        onChanged: widget.onChanged,
      );
}

class _YesNoCell extends StatelessWidget {
  const _YesNoCell({required this.text, required this.onChanged});
  final String text;
  final ValueChanged<String> onChanged;
  @override
  Widget build(BuildContext context) {
    final t = text.trim().toLowerCase();
    final value = t.isEmpty ? '' : (const ['1', 'yes', 'y'].contains(t) ? '1' : '0');
    return DropdownButtonHideUnderline(
      child: DropdownButton<String>(
        value: value,
        isExpanded: true,
        isDense: true,
        padding: const EdgeInsets.symmetric(horizontal: 8),
        alignment: Alignment.center,
        items: const [DropdownMenuItem(alignment: Alignment.center, value: '', child: Text('—')), DropdownMenuItem(alignment: Alignment.center, value: '1', child: Text('Yes')), DropdownMenuItem(alignment: Alignment.center, value: '0', child: Text('No'))],
        onChanged: (v) => onChanged(v ?? ''),
      ),
    );
  }
}

enum _Foot { year, how, target, achievement }
