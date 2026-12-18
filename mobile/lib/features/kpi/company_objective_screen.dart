import 'package:flutter/material.dart';

import '../../app/app_scaffold.dart';
import '../../core/api/api_client.dart' show ApiException;
import '../../core/theme/app_colors.dart';
import '../../core/utils/alerts.dart';
import '../../core/widgets/page_permissions.dart';
import '../../core/widgets/states.dart';
import 'company_figures.dart';
import 'kpi_logic.dart' show customMouMax, rangeLabel, stdMous;
import 'kpi_models.dart' show kpiMonths;
import 'kpi_repository.dart';
import 'kpi_sheet.dart' show CellField, KpiAutoChip, KpiYesNoCell;
import 'kpi_widgets.dart';

/// Data Entry › Company Level Objective — the company's monthly figures for a
/// year in the layout of its own sheet, turned like the KPI sheet: a row per
/// figure, a column per month, then the Year. Type in the boxes and Save; money
/// is typed and shown in Lakhs (stored in ₹). Like the KPI sheet, the Date in
/// the sheet's header picks the year and one month or a range, and each row's
/// pencil changes its MOU. Under it, the sheet's Yearly tab: a row per
/// April–March year ("Avg 22-23"), each figure that year's monthly average.
/// Mirrors client/src/pages/CompanyObjective.jsx;
/// Excel upload / download stay on the website.
class CompanyObjectiveScreen extends StatefulWidget {
  const CompanyObjectiveScreen({super.key});
  @override
  State<CompanyObjectiveScreen> createState() => _CompanyObjectiveScreenState();
}

const _help = [
  "A row per figure, a column per month — the same figures as the company's Company Level Objective sheet. Date (in the sheet's header) picks the year and one month, or a Range — Range › All 12 months shows the whole year with its Year column.",
  "The pencil on a figure changes its MOU — the KPI sheet's list (%, Nos., Ratio, Rs, Days, Yes/No) or one you type. The heading and how its boxes are typed follow it; the figures stay as typed.",
  "Type a month's figure in its box; the boxes you change turn blue. Save figures sends them all; Discard drops them. A blank box clears that month's figure.",
  'Money (RM, FG, WIP, Sales, Salary, Electricity Bill) is in Lakhs — 221.93 means ₹2,21,93,000. On Time Delivery is 0–100%. Customer Complaints is a count.',
  'The Auto rows are worked out: Total Inventory = RM + FG + WIP; Inventory Turnover = Total Sales × 12 ÷ Total Inventory; Labour Productivity = Total Sales ÷ Total Salary; Electricity Performance = Total Sales ÷ Electricity Bill.',
  'Year: Sales, Salary, Electricity Bill and Complaints are the year\'s total; RM, FG, WIP, Total Inventory, On Time Delivery and the ratios are the average of the filled months.',
  "Yearly (under the sheet) is the company sheet's Yearly tab: a row per April–March year — Avg 22-23 is Apr 2022 – Mar 2023 — and each figure is the average of that year's months that have it, Total Sales too. The Auto ones are worked out month by month, then averaged.",
  'Old months are loaded with Upload Excel on the website; Download Excel is there too.',
];

class _CompanyObjectiveScreenState extends State<CompanyObjectiveScreen> {
  final _repo = const KpiRepository();
  int _year = DateTime.now().year;
  // The Date: one month (this month at first) or a range _month.._to (0 = one month).
  int _month = DateTime.now().month;
  int _to = 0;
  CompanySummary? _summary;
  String? _error;
  bool _loading = true;
  bool _saving = false;
  final Map<String, String> _edits = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final s = await _repo.company(_year);
      if (mounted) setState(() { _summary = s; _error = null; });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not load the company figures');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Map<String, String> get _units => _summary?.figureUnits ?? const {};
  CompanyGrid get _grid => companyGrid(_summary?.monthly ?? const [], _edits, _units);
  int get _until => _to > _month ? _to : _month;

  List<int> get _years {
    final y = DateTime.now().year;
    return {..._summary?.figureYears ?? const <int>[], y + 1, y, y - 1, y - 2, y - 3, _year}.toList()..sort();
  }

  // The Date: the KPI sheet's month calendar. A new year clears the unsaved boxes — ask first.
  Future<void> _pickDate(List<bool> hasData) async {
    final picked = await showDialog<(int, int, int)>(
      context: context,
      builder: (_) => MonthCalendarDialog(year: _year, month: _month, to: _to, years: _years, hasData: hasData),
    );
    if (picked == null || !mounted) return;
    final (y, m, to) = picked;
    if (y == _year) {
      setState(() { _month = m; _to = to > m ? to : 0; });
      return;
    }
    final n = _grid.dirty.length;
    if (n > 0 && !await Alerts.confirm(context, '$n figure${n == 1 ? ' is' : 's are'} typed but not saved. Change the year and lose ${n == 1 ? 'it' : 'them'}?', confirmText: 'Change year')) return;
    if (!mounted) return;
    setState(() { _year = y; _month = m; _to = to > m ? to : 0; _edits.clear(); });
    await _load();
  }

  // The pencil: a figure's MOU.
  Future<void> _editFigure(CompanyFigure f) async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (_) => _FigureMouSheet(figure: f, unit: unitOfFigure(f, _units), repo: _repo),
    );
    if (saved == true && mounted) await _load();
  }

  Future<void> _save() async {
    final g = _grid;
    if (g.bad > 0 || g.dirty.isEmpty) return;
    setState(() => _saving = true);
    try {
      final msg = await _repo.saveCompanyFigures(_year, saveBody(g.dirty, _units));
      Alerts.success(msg);
      await _load();
      if (mounted) setState(_edits.clear);
    } on ApiException catch (e) {
      Alerts.error(e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final perms = PagePermissions.of(context);
    final canWrite = perms.create || perms.edit;
    final sum = _summary;
    final grid = _grid;
    final dirty = canWrite ? grid.dirty.length : 0;
    return AppScaffold(
      title: 'Company Level Objective',
      actions: [
        IconButton(tooltip: 'Refresh', onPressed: _loading || dirty > 0 ? null : _load, icon: const Icon(Icons.refresh)),
      ],
      bottomNavigationBar: dirty > 0 ? _saveBar(grid) : null,
      body: _error != null && sum == null
          ? ErrorView(message: _error!, onRetry: _load)
          : sum == null
              ? const LoadingView()
              : RefreshIndicator(onRefresh: dirty > 0 ? () async {} : _load, child: _body(context, grid, canWrite)),
    );
  }

  Widget _saveBar(CompanyGrid grid) {
    final n = grid.dirty.length;
    return Material(
      key: const ValueKey('co/savebar'),
      color: AppColors.navy900,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 10, 10),
          child: Row(children: [
            Expanded(
              child: Text.rich(TextSpan(children: [
                TextSpan(text: '$n change${n == 1 ? '' : 's'}', style: const TextStyle(fontWeight: FontWeight.w700)),
                const TextSpan(text: ' not saved yet'),
                if (grid.bad > 0) TextSpan(text: ' · ${grid.bad} box${grid.bad == 1 ? '' : 'es'} not right', style: const TextStyle(color: Color(0xFFFBBF24))),
              ]), style: const TextStyle(color: Colors.white, fontSize: 13)),
            ),
            TextButton(onPressed: _saving ? null : () => setState(_edits.clear), style: TextButton.styleFrom(foregroundColor: Colors.white), child: const Text('Discard')),
            const SizedBox(width: 4),
            FilledButton(
              key: const ValueKey('co/save'),
              onPressed: _saving || grid.bad > 0 ? null : _save,
              style: FilledButton.styleFrom(backgroundColor: AppColors.ok),
              child: Text(_saving ? 'Saving…' : 'Save figures'),
            ),
          ]),
        ),
      ),
    );
  }

  /// The Date button in the sheet's header — "Dec 2026", or "Feb – Apr 2026" with a Clear.
  Widget _dateButton(List<bool> hasData) => Wrap(spacing: 6, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
        OutlinedButton.icon(
          key: const ValueKey('kpi/date'),
          onPressed: () => _pickDate(hasData),
          icon: const Icon(Icons.calendar_month_outlined, size: 18),
          label: Text(_to > _month ? '${rangeLabel(_month, _to)} $_year' : '${kpiMonths[_month - 1]} $_year'),
        ),
        if (_to > _month)
          OutlinedButton.icon(
            key: const ValueKey('kpi/date/clear'),
            onPressed: () {
              final now = DateTime.now();
              setState(() { _month = _year == now.year ? now.month : _month; _to = 0; });
            },
            style: OutlinedButton.styleFrom(visualDensity: VisualDensity.compact, padding: const EdgeInsets.symmetric(horizontal: 10)),
            icon: const Icon(Icons.close, size: 16),
            label: const Text('Clear'),
          ),
      ]);

  Widget _body(BuildContext context, CompanyGrid grid, bool canWrite) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    // A dot on the months with a typed figure; the header names the month, the range or the year.
    final hasData = [for (var m = 1; m <= 12; m++) grid.rows.any((r) => !r.figure.derived && r.months[m - 1] != null)];
    final span = _month == 1 && _until == 12 ? '$_year' : _until > _month ? '${rangeLabel(_month, _until)} $_year' : '${kpiMonths[_month - 1]} $_year';
    return ListView(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 24),
      children: [
        Text('Stock, sales, salary, electricity, delivery and complaints, month by month', style: TextStyle(color: s.onSurfaceVariant, fontSize: 13)),
        const HowItWorks(items: _help),
        const SizedBox(height: 8),
        Card(
          key: const ValueKey('co/sheet'),
          elevation: 0,
          margin: EdgeInsets.zero,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: s.outlineVariant)),
          clipBehavior: Clip.antiAlias,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
              child: LayoutBuilder(builder: (context, c) {
                final titles = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Company Level Objective · $span', key: const ValueKey('co/sheet/title'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                  Text(_loading ? 'Loading…' : canWrite ? "Type a month's figure in its box, then Save · the pencil changes a figure's MOU · the Auto rows are worked out" : 'Money in Lakhs · the Auto rows are worked out', style: muted),
                ]);
                final date = _dateButton(hasData);
                return c.maxWidth >= 600
                    ? Row(crossAxisAlignment: CrossAxisAlignment.center, children: [Expanded(child: titles), const SizedBox(width: 12), date])
                    : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [titles, const SizedBox(height: 8), date]);
              }),
            ),
            LayoutBuilder(
              builder: (context, c) => _CompanySheet(
                year: _year,
                from: _month,
                to: _until,
                grid: grid,
                monthly: _summary?.monthly ?? const [],
                edits: _edits,
                canEdit: canWrite,
                phone: c.maxWidth < 600,
                onCell: (key, month, text) => setState(() => _edits[figureCellKey(key, month)] = text),
                onEditFigure: _editFigure,
              ),
            ),
          ]),
        ),
        const SizedBox(height: 12),
        LayoutBuilder(builder: (context, c) => _YearlySheet(years: _summary?.yearly ?? const [], units: _units, loading: _loading, phone: c.maxWidth < 600)),
      ],
    );
  }
}

/// The company sheet's Yearly tab: a row per April–March year ("Avg 22-23"),
/// oldest first — every year from Avg 22-23 to this one, a "—" where a year has
/// no figures yet — a column per figure in the sheet's order — each the average of
/// that year's months that have it (Total Sales too); the Auto ones worked out
/// month by month, then averaged. Read only. The Year column stays put while
/// the figures scroll sideways.
class _YearlySheet extends StatelessWidget {
  const _YearlySheet({required this.years, required this.units, required this.loading, required this.phone});
  final List<CompanyYear> years;
  final Map<String, String> units;
  final bool loading;
  final bool phone;

  static const _colW = 130.0;
  static const _headH = 72.0;
  static const _rowH = 48.0;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final card = Theme.of(context).cardTheme.color ?? s.surfaceContainerLow;
    final head = Color.alphaBlend(s.surfaceContainerHighest.withValues(alpha: .6), card);
    final label = Color.alphaBlend(s.surfaceContainerHighest.withValues(alpha: .22), card);
    final border = BorderSide(color: Color.lerp(s.outlineVariant, s.outline, .6)!, width: 1.3);
    final caps = TextStyle(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: .4, color: s.onSurfaceVariant);
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    final yearW = phone ? 96.0 : 120.0;
    return Card(
      key: const ValueKey('co/yearly'),
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: s.outlineVariant)),
      clipBehavior: Clip.antiAlias,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text.rich(
              TextSpan(children: [
                const TextSpan(text: 'Yearly', style: TextStyle(fontWeight: FontWeight.w700)),
                TextSpan(text: ' · April – March', style: TextStyle(color: s.onSurfaceVariant)),
              ]),
              key: const ValueKey('co/yearly/title'),
              style: const TextStyle(fontSize: 15),
            ),
            Text("Each figure is the average of the year's months that have it — Total Sales too (an average month) · money in Lakhs · Avg 22-23 is Apr 2022 – Mar 2023", style: muted),
          ]),
        ),
        if (years.isEmpty)
          Container(
            key: const ValueKey('co/yearly/empty'),
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 14),
            decoration: BoxDecoration(border: Border(top: BorderSide(color: s.outlineVariant))),
            child: Text(loading ? 'Loading…' : 'No saved months yet — each April–March year shows here once its figures are saved or uploaded from Excel.', style: muted),
          )
        else
          KpiFrozenColumns(
            grab: true,
            labelWidth: yearW,
            label: Column(key: const ValueKey('co/yearly/years'), children: [
              _box(yearW, _headH, Text('YEAR', style: caps), color: head, border: border),
              for (final y in years)
                _box(
                  yearW,
                  _rowH,
                  Tooltip(
                    message: '${y.span} · ${y.months > 0 ? '${y.months} month${y.months == 1 ? '' : 's'} with figures' : 'no figures yet'}',
                    child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(y.label, key: ValueKey('co/yearly/label/${y.fy}'), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: phone ? 12 : 13, fontWeight: FontWeight.w700)),
                      if (y.months > 0 && y.months < 12) Text('${y.months} month${y.months == 1 ? '' : 's'}', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 10.5, color: s.onSurfaceVariant)),
                    ]),
                  ),
                  color: label,
                  border: border,
                ),
            ]),
            body: [
              for (final f in companyFigures)
                Column(key: ValueKey('co/yearly/col/${f.key}'), children: [
                  _box(
                    _colW,
                    _headH,
                    Tooltip(
                      message: f.derived ? 'Worked out each month (${f.how}), then averaged' : labelOf(f, unitOfFigure(f, units)),
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                        Text(labelOf(f, unitOfFigure(f, units)), key: ValueKey('co/yearly/head/${f.key}'), textAlign: TextAlign.center, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, height: 1.2)),
                        if (f.derived) const Padding(padding: EdgeInsets.only(top: 3), child: KpiAutoChip()),
                      ]),
                    ),
                    color: head,
                    border: border,
                    align: Alignment.center,
                  ),
                  for (final y in years)
                    () {
                      final v = y.shown(f);
                      return _box(
                        _colW,
                        _rowH,
                        Text(fmtYearly(f, v, unitOfFigure(f, units)), key: ValueKey('co/yearly/${f.key}/${y.fy}'), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: v == null ? FontWeight.w400 : FontWeight.w600, color: v == null ? s.outline : (f.derived ? s.onSurfaceVariant : null))),
                        color: f.derived ? label : null,
                        border: border,
                        align: Alignment.center,
                      );
                    }(),
                ]),
            ],
          ),
      ]),
    );
  }

  Widget _box(double w, double h, Widget child, {Color? color, required BorderSide border, Alignment align = Alignment.centerLeft}) => Container(
        width: w,
        height: h,
        alignment: align,
        padding: const EdgeInsets.symmetric(horizontal: 8),
        decoration: BoxDecoration(color: color, border: Border(right: border, bottom: border)),
        child: child,
      );
}

/// The sheet: the Figure column stays put while the months and the Year scroll
/// sideways (the KPI sheet's frozen columns and boxes). Months [from]..[to] (the
/// Date); a range gets a last column with its figure — "Year" for all 12.
class _CompanySheet extends StatelessWidget {
  const _CompanySheet({required this.year, required this.from, required this.to, required this.grid, required this.monthly, required this.edits, required this.canEdit, required this.phone, required this.onCell, required this.onEditFigure});
  final int year;
  final int from;
  final int to;
  final CompanyGrid grid;
  final List<CompanyMonthRow> monthly;
  final Map<String, String> edits;
  final bool canEdit;
  final bool phone;
  final void Function(String key, int month, String text) onCell;
  final ValueChanged<CompanyFigure> onEditFigure;

  // The KPI sheet's sizes (kpi_sheet.dart), a little taller for the Auto rows' formula line.
  static const _colW = 130.0;
  static const _yearW = 112.0;
  static const _headH = 44.0;
  static const _rowH = 60.0;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final card = Theme.of(context).cardTheme.color ?? s.surfaceContainerLow;
    final head = Color.alphaBlend(s.surfaceContainerHighest.withValues(alpha: .6), card);
    final label = Color.alphaBlend(s.surfaceContainerHighest.withValues(alpha: .22), card);
    final border = BorderSide(color: Color.lerp(s.outlineVariant, s.outline, .6)!, width: 1.3);
    final caps = TextStyle(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: .4, color: s.onSurfaceVariant);
    final labelW = phone ? 150.0 : 320.0;
    return KpiFrozenColumns(
      grab: true,
      labelWidth: labelW,
      label: Column(key: const ValueKey('co/sheet/figures'), children: [
        _box(labelW, _headH, Text('FIGURE', style: caps), color: head, border: border),
        for (final r in grid.rows) _figure(context, r, labelW, label, border),
      ]),
      body: [
        for (var m = from; m <= to; m++)
          Column(children: [
            _box(_colW, _headH, Text('${kpiMonths[m - 1]} - $year', key: ValueKey('co/sheet/m$m'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12)), color: head, border: border, align: Alignment.center),
            for (final r in grid.rows) _cell(context, r, m, label, border),
          ]),
        if (to > from)
          Column(key: const ValueKey('co/sheet/year'), children: [
            _box(_yearW, _headH, Tooltip(message: "${from == 1 && to == 12 ? 'The year' : rangeLabel(from, to)}: money, salary, electricity and complaints add up; stock, %, ratios are the average of the filled months.", child: Text(from == 1 && to == 12 ? 'YEAR' : rangeLabel(from, to).toUpperCase(), style: caps)), color: head, border: border, align: Alignment.center),
            for (final r in grid.rows)
              () {
                final v = rangeFigure(r, from, to);
                return Tooltip(
                  message: r.figure.agg == 'sum' ? 'Total of the months' : 'Average of the filled months',
                  child: _box(
                    _yearW,
                    _rowH,
                    Text(fmtFigure(r.figure, v, r.unit), key: ValueKey('co/year/${r.figure.key}'), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: v == null ? s.outline : null)),
                    color: head,
                    border: border,
                    align: Alignment.center,
                  ),
                );
              }(),
          ]),
      ],
    );
  }

  Widget _box(double w, double h, Widget child, {Color? color, required BorderSide border, Alignment align = Alignment.centerLeft, EdgeInsets padding = const EdgeInsets.symmetric(horizontal: 8)}) => Container(
        width: w,
        height: h,
        alignment: align,
        padding: padding,
        decoration: BoxDecoration(color: color, border: Border(right: border, bottom: border)),
        child: child,
      );

  // A figure's row head: its label (in its MOU), for an Auto row the mark and its formula, the pencil.
  Widget _figure(BuildContext context, CompanyGridRow r, double w, Color color, BorderSide border) {
    final s = Theme.of(context).colorScheme;
    final f = r.figure;
    final text = labelOf(f, r.unit);
    return _box(
      w,
      _rowH,
      Row(children: [
        Expanded(
          child: Tooltip(
            message: f.derived ? '$text\nWorked out: ${f.how}' : text,
            child: Column(key: ValueKey('co/sheet/figure/${f.key}'), mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(text, key: ValueKey('co/label/${f.key}'), maxLines: f.derived ? 2 : 3, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: phone ? 11.5 : 12.5, fontWeight: FontWeight.w700, height: 1.2)),
              if (f.derived)
                Padding(
                  padding: const EdgeInsets.only(top: 3),
                  child: Row(children: [
                    const KpiAutoChip(),
                    const SizedBox(width: 4),
                    Flexible(child: Text(f.how, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 10, color: s.onSurfaceVariant))),
                  ]),
                ),
            ]),
          ),
        ),
        if (canEdit)
          InkWell(
            key: ValueKey('co/edit/${f.key}'),
            onTap: () => onEditFigure(f),
            child: Tooltip(message: 'Edit (MOU)', child: Padding(padding: const EdgeInsets.all(3), child: Icon(Icons.edit_outlined, size: 16, color: s.onSurfaceVariant))),
          ),
      ]),
      color: color,
      border: border,
      padding: const EdgeInsets.fromLTRB(8, 4, 4, 4),
    );
  }

  Widget _cell(BuildContext context, CompanyGridRow r, int month, Color autoTint, BorderSide border) {
    final s = Theme.of(context).colorScheme;
    final f = r.figure;
    final shown = r.months[month - 1];
    if (f.derived || !canEdit) {
      final cell = _box(
        _colW,
        _rowH,
        Text(fmtFigure(f, shown, r.unit), style: TextStyle(fontWeight: shown == null ? FontWeight.w400 : FontWeight.w600, color: shown == null ? s.outline : (f.derived ? s.onSurfaceVariant : null))),
        color: f.derived ? autoTint : null,
        border: border,
        align: Alignment.center,
      );
      return KeyedSubtree(key: ValueKey('co/cell/${f.key}/$month'), child: f.derived ? Tooltip(message: 'Worked out: ${f.how}', child: cell) : cell);
    }
    final key = figureCellKey(f.key, month);
    final saved = cellTextOf(f, monthly.where((m) => m.month == month).firstOrNull?.values[f.key]);
    final text = edits[key] ?? saved;
    final dirty = edits.containsKey(key) && edits[key]!.trim() != saved;
    final problem = figureProblem(f, text, r.unit);
    final cell = Container(
      key: ValueKey('co/cell/${f.key}/$month'),
      width: _colW,
      height: _rowH,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: dirty ? AppColors.brand600.withValues(alpha: .14) : null, border: Border(right: border, bottom: border)),
      foregroundDecoration: problem == null ? null : BoxDecoration(border: Border.all(color: AppColors.critical, width: 2)),
      child: r.unit == 'Yes/No'
          ? KpiYesNoCell(text: text, onChanged: (v) => onCell(f.key, month, v))
          : CellField(
              fieldKey: key,
              text: text,
              label: '${f.name} ${kpiMonths[month - 1]} $year',
              suffix: r.unit == '%' ? '%' : '',
              unit: r.unit,
              onChanged: (v) => onCell(f.key, month, v),
            ),
    );
    return problem == null ? cell : Tooltip(message: problem, child: cell);
  }
}

/// The pencil's form: a figure's MOU — the KPI sheet's list or Custom (typed).
/// The heading and how its boxes are typed follow it; the figures stay as typed.
class _FigureMouSheet extends StatefulWidget {
  const _FigureMouSheet({required this.figure, required this.unit, required this.repo});
  final CompanyFigure figure;
  final String unit;
  final KpiRepository repo;
  @override
  State<_FigureMouSheet> createState() => _FigureMouSheetState();
}

const _customMou = '__custom';

class _FigureMouSheetState extends State<_FigureMouSheet> {
  late String _unit = widget.unit;
  late bool _custom = !stdMous.contains(widget.unit);
  late final _text = TextEditingController(text: _custom ? widget.unit : '');
  bool _saving = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _use(String unit) => setState(() {
        _unit = unit;
        _custom = !stdMous.contains(unit);
        _text.text = _custom ? unit : '';
      });

  Future<void> _save() async {
    final unit = _unit.trim();
    if (unit.isEmpty) {
      Alerts.error(_custom ? 'Type the MOU — e.g. Kg, Hours' : 'Pick the MOU');
      return;
    }
    setState(() => _saving = true);
    try {
      final msg = await widget.repo.saveCompanyFigureUnit(widget.figure.key, unit);
      Alerts.success(msg);
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      Alerts.error(e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final f = widget.figure;
    final notSheet = _unit.trim() != f.mou;
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 0, 16, 16 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Edit — ${f.name}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
        const SizedBox(height: 14),
        InputDecorator(
          decoration: const InputDecoration(labelText: 'MOU', border: OutlineInputBorder(), contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 4)),
          child: DropdownButtonHideUnderline(
            child: DropdownButton<String>(
              key: const ValueKey('co/mou'),
              isExpanded: true,
              value: _custom ? _customMou : (stdMous.contains(_unit) ? _unit : null),
              hint: const Text('Pick the MOU'),
              items: [
                for (final u in stdMous) DropdownMenuItem(value: u, child: Text(u)),
                const DropdownMenuItem(value: _customMou, child: Text('Custom…')),
              ],
              onChanged: _saving
                  ? null
                  : (v) => setState(() {
                        _custom = v == _customMou;
                        _unit = _custom ? _text.text : (v ?? '');
                      }),
            ),
          ),
        ),
        if (_custom) ...[
          const SizedBox(height: 10),
          TextField(
            key: const ValueKey('co/mou/custom'),
            controller: _text,
            enabled: !_saving,
            maxLength: customMouMax,
            autofocus: _text.text.isEmpty,
            decoration: const InputDecoration(labelText: 'Type MOU', hintText: 'e.g. Rs. (Lakhs)', border: OutlineInputBorder()),
            onChanged: (v) => setState(() => _unit = v),
          ),
        ],
        const SizedBox(height: 8),
        Text(
          "The heading and how its boxes are typed follow the MOU${f.derived ? '' : ' (e.g. % up to 100, Nos. whole numbers)'}; the figures stay as typed."
          "${notSheet ? " The sheet's MOU is ${f.mou}${f.mou.endsWith('.') ? '' : '.'}" : ''}",
          style: TextStyle(fontSize: 12.5, color: s.onSurfaceVariant),
        ),
        if (notSheet)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(key: const ValueKey('co/mou/sheet'), onPressed: _saving ? null : () => _use(f.mou), child: Text("Use the sheet's MOU (${f.mou})")),
          ),
        const SizedBox(height: 8),
        Row(mainAxisAlignment: MainAxisAlignment.end, children: [
          TextButton(onPressed: _saving ? null : () => Navigator.pop(context, false), child: const Text('Cancel')),
          const SizedBox(width: 8),
          FilledButton(key: const ValueKey('co/mou/save'), onPressed: _saving ? null : _save, child: Text(_saving ? 'Saving…' : 'Update')),
        ]),
      ]),
    );
  }
}
