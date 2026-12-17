import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';
import 'kpi_download.dart';
import 'kpi_graph_detail.dart';
import 'kpi_logic.dart';
import 'kpi_models.dart';
import 'kpi_widgets.dart';

const kpiLineColors = [Color(0xFF2563EB), Color(0xFF16A34A), Color(0xFFDC2626), Color(0xFFD97706), Color(0xFF7C3AED), Color(0xFF0891B2), Color(0xFFBE185D), Color(0xFF4D7C0F), Color(0xFF0F766E), Color(0xFFB45309), Color(0xFF6D28D9), Color(0xFF9F1239)];

/// The Graph view (client KpiGraphPanel.jsx): a line per picked objective. With
/// "All departments" there can be well over a hundred objectives, so the first
/// six with figures draw by themselves and a picker above the chart adds or
/// removes lines. The legend wraps under the chart (a long one folds to six and
/// "+N more"); a tap on a small graph opens it large (kpi_graph_detail.dart).
/// The table shows the picked
/// lines' exact figures. Give it a key that changes with the year / department
/// so the pick starts over with a new list.
class KpiGraphCard extends StatefulWidget {
  const KpiGraphCard({super.key, required this.year, required this.month, required this.objectives});
  final int year;
  final int month;
  final List<KpiObjective> objectives;
  @override
  State<KpiGraphCard> createState() => _KpiGraphCardState();
}

class _KpiGraphCardState extends State<KpiGraphCard> {
  late Set<String> _picked = defaultGraphPick(widget.objectives).toSet();

  @override
  void didUpdateWidget(KpiGraphCard old) {
    super.didUpdateWidget(old);
    final oldIds = old.objectives.map((o) => o.id).toList();
    final ids = widget.objectives.map((o) => o.id).toList();
    if (oldIds.length != ids.length || !oldIds.asMap().entries.every((e) => ids[e.key] == e.value)) {
      _picked = defaultGraphPick(widget.objectives).toSet();
      _legendOpen = false;
    }
  }

  /// A long legend shows its first [_legendFolded] lines and "+N more".
  static const _legendFolded = 6;
  bool _legendOpen = false;

  void _open(List<KpiObjective> lines, int i) => showKpiGraphDetail(
        context,
        objectives: lines,
        index: i,
        colorOf: (j) => kpiLineColors[j % kpiLineColors.length],
        year: widget.year,
        yearBy: _yearBy,
      );

  /// The one Year button: 'total' or 'avg' of the filled months, for every line (kept while the app runs).
  static String _yearBy = 'total';
  String get _yearLabel => _yearBy == 'avg' ? 'Year average' : 'Year total';

  List<KpiObjective> get _lines => [for (final o in widget.objectives) if (_picked.contains(o.id)) o];

  Future<void> _pick() async {
    final result = await showModalBottomSheet<Set<String>>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _LinePicker(objectives: widget.objectives, picked: _picked),
    );
    if (result != null && mounted) setState(() => _picked = result);
  }

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    final lines = _lines;
    final units = {for (final o in lines) unitOf(o)};
    final maxY = lines.fold<double>(0, (a, o) => o.months.fold(a, (b, m) => (o.figure(m) ?? 0) > b ? o.figure(m)! : b));
    final anyFigure = lines.any((o) => o.monthsWithData > 0 || o.months.any((m) => m.has));
    return Card(
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: s.outlineVariant)),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(child: Text('Figures by month · ${widget.year}', style: const TextStyle(fontWeight: FontWeight.w700))),
            OutlinedButton.icon(
              onPressed: _pick,
              style: OutlinedButton.styleFrom(visualDensity: VisualDensity.compact),
              icon: const Icon(Icons.checklist, size: 18),
              label: Text('Lines on the graph · ${lines.length} of ${widget.objectives.length}'),
            ),
          ]),
          // The website's same files (server utils/kpiExport.js): the lines shown, a row each, a column per month.
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Wrap(spacing: 8, runSpacing: 6, children: [
              KpiDownloadButton(
                key: const ValueKey('kpi/graph/excel'),
                label: 'Download Excel · lines shown',
                enabled: lines.isNotEmpty,
                params: () => KpiDownload.figuresParams(year: widget.year, ids: [for (final o in _lines) o.id], format: 'xlsx', how: _yearBy),
              ),
              KpiDownloadButton(
                key: const ValueKey('kpi/graph/pdf'),
                label: 'Download PDF',
                pdf: true,
                enabled: lines.isNotEmpty,
                params: () => KpiDownload.figuresParams(year: widget.year, ids: [for (final o in _lines) o.id], format: 'pdf', how: _yearBy),
              ),
            ]),
          ),
          if (widget.objectives.length > 1) Padding(padding: const EdgeInsets.only(top: 4), child: Text('Every objective of the department is on the graph — remove any here to compare fewer.', style: muted)),
          if (units.length > 1) Padding(padding: const EdgeInsets.only(top: 2), child: Text('Each line reads in its own unit (${units.map(unitSuffix).join(', ')}); the table under the graph shows the exact figures.', style: muted)),
          const SizedBox(height: 10),
          if (lines.isEmpty)
            Padding(padding: const EdgeInsets.symmetric(vertical: 32), child: Center(child: Text('Pick at least one objective above to draw its line.', style: muted)))
          else ...[
            if (!anyFigure)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Text("No figure typed yet for these lines — the graphs fill in as this year's figures are typed on the Dashboard or the Sheet.", style: muted),
              ),
            SizedBox(
              height: 260,
              child: Padding(
                padding: const EdgeInsets.only(right: 8),
                child: LayoutBuilder(builder: (context, c) {
                  // Grouped bars: one bar per objective in each month. Every objective is
                  // drawn, so with many of them the chart grows wider than the screen and
                  // scrolls sideways — each bar keeps a readable width (client .kpi-graph__scroll).
                  final n = lines.isEmpty ? 1 : lines.length;
                  final w = c.maxWidth > 44 + 12 * (n * 4.0 + 8) ? c.maxWidth : 44 + 12 * (n * 4.0 + 8);
                  final rodW = ((w - 44) / 12 / n * .7).clamp(2.0, 12.0);
                  final chart = BarChart(
                    BarChartData(
                      minY: 0,
                      maxY: maxY <= 0 ? 100 : maxY * 1.1,
                      alignment: BarChartAlignment.spaceAround,
                      gridData: FlGridData(show: true, drawVerticalLine: false, getDrawingHorizontalLine: (_) => FlLine(color: s.outlineVariant, strokeWidth: 1, dashArray: [4, 4])),
                      borderData: FlBorderData(show: false),
                      titlesData: FlTitlesData(
                        topTitles: const AxisTitles(),
                        rightTitles: const AxisTitles(),
                        bottomTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 24, getTitlesWidget: (v, _) => Padding(padding: const EdgeInsets.only(top: 4), child: Text(kpiMonths[(v.toInt() - 1).clamp(0, 11)], style: TextStyle(fontSize: 10, fontWeight: v.toInt() == widget.month ? FontWeight.w800 : null))))),
                        leftTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 44, getTitlesWidget: (v, _) => Text(fmtQty(v), style: const TextStyle(fontSize: 10)))),
                      ),
                      barTouchData: BarTouchData(
                          // A tap on a bar opens that objective large.
                          touchCallback: (e, r) {
                            if (e is FlTapUpEvent && r?.spot != null) _open(lines, r!.spot!.touchedRodDataIndex);
                          },
                          touchTooltipData: BarTouchTooltipData(getTooltipItem: (g, _, rod, ri) => BarTooltipItem('${graphLineName(lines[ri])}\n${kpiMonths[g.x - 1]}: ${fmtValue(rod.toY, unitOf(lines[ri]))}', TextStyle(color: kpiLineColors[ri % kpiLineColors.length], fontSize: 11, fontWeight: FontWeight.w600)))),
                      barGroups: [
                        for (var m = 1; m <= 12; m++)
                          BarChartGroupData(x: m, barsSpace: 1, barRods: [
                            for (var i = 0; i < lines.length; i++)
                              BarChartRodData(
                                toY: () {
                                  final mm = lines[i].months.where((x) => x.month == m && x.has);
                                  return mm.isEmpty ? 0.0 : (lines[i].figure(mm.first) ?? 0.0);
                                }(),
                                color: kpiLineColors[i % kpiLineColors.length],
                                width: rodW,
                                borderRadius: const BorderRadius.vertical(top: Radius.circular(3)),
                              ),
                          ]),
                      ],
                    ),
                  );
                  if (w <= c.maxWidth) return chart;
                  return SingleChildScrollView(
                    key: const ValueKey('kpi/graph/scroll'),
                    scrollDirection: Axis.horizontal,
                    child: SizedBox(width: w, height: c.maxHeight, child: chart),
                  );
                }),
              ),
            ),
            const SizedBox(height: 10),
            Wrap(key: const ValueKey('kpi/graph/legend'), spacing: 12, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
              for (var i = 0; i < (lines.length > _legendFolded + 1 && !_legendOpen ? _legendFolded : lines.length); i++)
                Row(mainAxisSize: MainAxisSize.min, children: [
                  Container(width: 10, height: 10, decoration: BoxDecoration(color: kpiLineColors[i % kpiLineColors.length], shape: BoxShape.circle)),
                  const SizedBox(width: 4),
                  Text(graphLineName(lines[i]), style: const TextStyle(fontSize: 12)),
                ]),
              if (lines.length > _legendFolded + 1)
                _MoreChip(
                  key: const ValueKey('kpi/graph/legendMore'),
                  label: _legendOpen ? 'Show less' : '+${lines.length - _legendFolded} more',
                  onTap: () => setState(() => _legendOpen = !_legendOpen),
                ),
            ]),
            const SizedBox(height: 12),
            _FiguresHeader(
              count: lines.length,
              year: widget.year,
              yearBy: _yearBy,
              onYearBy: (v) => setState(() => _yearBy = v),
            ),
            const SizedBox(height: 6),
            LayoutBuilder(builder: (context, c) => _figures(context, lines, phone: c.maxWidth < 600)),
            const SizedBox(height: 16),
            const Text('One graph per objective · bars for counts and ₹, area for %, line for ratio and days, tiles for Yes/No · the target is the dashed line', style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            LayoutBuilder(builder: (context, c) {
              final cols = c.maxWidth >= 1100 ? 3 : c.maxWidth >= 640 ? 2 : 1;
              final w = (c.maxWidth - (cols - 1) * 10) / cols;
              return Wrap(spacing: 10, runSpacing: 10, children: [
                for (var i = 0; i < lines.length; i++) SizedBox(width: w, child: _SmallGraph(objective: lines[i], color: kpiLineColors[i % kpiLineColors.length], year: widget.year, yearBy: _yearBy, onOpen: () => _open(lines, i))),
              ]);
            }),
          ],
        ]),
      ),
    );
  }
  /// Figures by month (client KpiGraphPanel.jsx .kpi-figs): a row per line —
  /// its colour, name, department · MOU — a column per month, then the Year
  /// figure. The Objective column stays put while the months scroll sideways.
  Widget _figures(BuildContext context, List<KpiObjective> lines, {required bool phone}) {
    final s = Theme.of(context).colorScheme;
    final card = Theme.of(context).cardTheme.color ?? s.surfaceContainerLow;
    final head = Color.alphaBlend(s.surfaceContainerHighest.withValues(alpha: .6), card);
    final label = Color.alphaBlend(s.surfaceContainerHighest.withValues(alpha: .22), card);
    final border = BorderSide(color: s.outlineVariant);
    final caps = TextStyle(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: .4, color: s.onSurfaceVariant);
    const headH = 40.0, rowH = 50.0, colW = 96.0, yearW = 112.0;
    final labelW = phone ? 150.0 : 280.0; // the web's .kpi-figs__label (phone 150)
    Widget box(double w, double h, Widget child, {Color? color, Alignment align = Alignment.center, Key? key}) => Container(
          key: key,
          width: w,
          height: h,
          alignment: align,
          padding: const EdgeInsets.symmetric(horizontal: 8),
          decoration: BoxDecoration(color: color, border: Border(right: border, bottom: border)),
          child: child,
        );
    Text figure(String t, {bool bold = false}) => Text(t, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, fontWeight: bold ? FontWeight.w700 : FontWeight.w500, color: t == '—' ? s.outline : null));
    return KpiFrozenColumns(
      key: const ValueKey('kpi/figs'),
      labelWidth: labelW,
      label: Column(children: [
        box(labelW, headH, Text('OBJECTIVE', style: caps), color: head, align: Alignment.centerLeft),
        for (var i = 0; i < lines.length; i++)
          box(
            labelW,
            rowH,
            Tooltip(
              message: graphLineName(lines[i]),
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Container(width: 14, height: 3, margin: const EdgeInsets.only(right: 6), decoration: BoxDecoration(color: kpiLineColors[i % kpiLineColors.length], borderRadius: BorderRadius.circular(2))),
                  Expanded(child: Text(kpiTitle(lines[i]), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, height: 1.15))),
                ]),
                Text([if (lines[i].departmentName.isNotEmpty) lines[i].departmentName, unitSuffix(unitOf(lines[i]))].where((x) => x.isNotEmpty).join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 10.5, color: s.onSurfaceVariant)),
              ]),
            ),
            color: label,
            align: Alignment.centerLeft,
            key: ValueKey('kpi/figs/row/${lines[i].id}'),
          ),
      ]),
      body: [
        for (var m = 1; m <= 12; m++)
          Column(children: [
            box(colW, headH, Text('${kpiMonths[m - 1]} ${widget.year}', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: m == widget.month ? AppColors.brand600 : null)), color: m == widget.month ? Color.alphaBlend(AppColors.brand600.withValues(alpha: .1), head) : head),
            for (final o in lines) box(colW, rowH, figure(o.months.length >= m && o.figure(o.months[m - 1]) != null ? fmtValue(o.figure(o.months[m - 1]), unitOf(o)) : '—'), color: m == widget.month ? AppColors.brand600.withValues(alpha: .05) : null),
          ]),
        Column(children: [
          box(yearW, headH, Text(_yearLabel.toUpperCase(), style: caps), color: head),
          for (final o in lines) box(yearW, rowH, figure(yearByText(o, _yearBy), bold: true), color: head, key: ValueKey('kpi/figs/year/${o.id}')),
        ]),
      ],
    );
  }
}

/// One objective's twelve months in its own colour, with its target as a dashed line.
/// The highlighted band over the "Figures by month" table (client
/// KpiGraphPanel.jsx .kpi-figs__header): an icon, a bold title, a short line
/// under it, and the Year figure switch (Total / Avg). On a narrow phone the
/// switch drops under the title.
class _FiguresHeader extends StatelessWidget {
  const _FiguresHeader({required this.count, required this.year, required this.yearBy, required this.onYearBy});
  final int count;
  final int year;
  final String yearBy;
  final ValueChanged<String> onYearBy;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    const accent = [Color(0xFF3B82F6), Color(0xFF6366F1)];
    final title = Row(mainAxisSize: MainAxisSize.min, children: [
      Container(
        width: 36,
        height: 36,
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: accent, begin: Alignment.topLeft, end: Alignment.bottomRight),
          borderRadius: BorderRadius.circular(10),
          boxShadow: [BoxShadow(color: const Color(0xFF4F46E5).withValues(alpha: .28), blurRadius: 8, offset: const Offset(0, 3))],
        ),
        child: const Icon(Icons.table_chart_outlined, color: Colors.white, size: 19),
      ),
      const SizedBox(width: 10),
      Flexible(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          Text('Figures by month', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: dark ? const Color(0xFFF3F4F6) : const Color(0xFF1E2A4A))),
          const SizedBox(height: 1),
          Text('$count objective${count == 1 ? '' : 's'} on the graph · $year', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w500, color: dark ? const Color(0xFFA1A7B8) : const Color(0xFF5B6B99))),
        ]),
      ),
    ]);
    final yearSwitch = Container(
      padding: const EdgeInsets.fromLTRB(12, 3, 3, 3),
      decoration: BoxDecoration(
        color: dark ? const Color(0xFF1C1C21) : Colors.white,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: dark ? const Color(0xFF3A3A40) : const Color(0xFFD3DBF1)),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Text('YEAR FIGURE', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: .6, color: dark ? const Color(0xFFA1A7B8) : const Color(0xFF5B6B99))),
        const SizedBox(width: 8),
        SegmentedButton<String>(
          key: const ValueKey('kpi/graph/yearBy'),
          segments: [for (final e in kpiYearBy.entries) ButtonSegment(value: e.key, label: Text(e.value), tooltip: e.key == 'avg' ? 'Average of the filled months' : 'Total of the filled months')],
          selected: {yearBy},
          onSelectionChanged: (v) => onYearBy(v.first),
          showSelectedIcon: false,
          style: ButtonStyle(
            visualDensity: VisualDensity.compact,
            textStyle: const WidgetStatePropertyAll(TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
            side: const WidgetStatePropertyAll(BorderSide.none),
            backgroundColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.selected) ? AppColors.brand500 : (dark ? const Color(0xFF2A2A31) : const Color(0xFFEEF2FB))),
            foregroundColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.selected) ? Colors.white : (dark ? const Color(0xFFC7CBE0) : const Color(0xFF46557F))),
          ),
        ),
      ]),
    );
    return Container(
      width: double.infinity,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(12),
        gradient: LinearGradient(colors: dark ? const [Color(0xFF262A40), Color(0xFF1F1F24)] : const [Color(0xFFE8EEFF), Color(0xFFF8FAFF)]),
        border: Border.all(color: dark ? const Color(0xFF3A3F5C) : const Color(0xFFC9D5F5)),
      ),
      child: Stack(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(17, 10, 10, 10),
          child: Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            runSpacing: 10,
            children: [title, yearSwitch],
          ),
        ),
        const Positioned(
          left: 0,
          top: 0,
          bottom: 0,
          width: 5,
          child: DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(colors: accent, begin: Alignment.topCenter, end: Alignment.bottomCenter))),
        ),
      ]),
    );
  }
}

class _SmallGraph extends StatelessWidget {
  const _SmallGraph({required this.objective, required this.color, required this.year, this.yearBy = 'total', this.onOpen});
  final KpiObjective objective;
  /// Opens it large; the whole card is the tap target (its chart passes taps through).
  final VoidCallback? onOpen;
  final String yearBy;
  final Color color;
  final int year;

  @override
  Widget build(BuildContext context) {
    final o = objective;
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 11, color: s.onSurfaceVariant);
    final unit = unitOf(o);
    final target = o.target.value;
    final values = [for (final m in o.months) if (o.figure(m) != null) o.figure(m)!];
    var top = values.fold<double>(0, (a, v) => v > a ? v : a);
    if (target != null && target > top) top = target;
    final maxY = top <= 0 ? 100.0 : top * 1.15;
    final kind = chartKindOf(unit);
    final card = Container(
      padding: const EdgeInsets.fromLTRB(10, 10, 10, 6),
      decoration: BoxDecoration(border: Border.all(color: s.outlineVariant), borderRadius: BorderRadius.circular(10)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.only(top: 4, right: 6), child: Container(width: 10, height: 10, decoration: BoxDecoration(color: color, shape: BoxShape.circle))),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(kpiTitle(o), style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13), maxLines: 2, overflow: TextOverflow.ellipsis),
              Text('${o.departmentName.isEmpty ? '' : '${o.departmentName} · '}${targetText(o)}', style: muted, maxLines: 1, overflow: TextOverflow.ellipsis),
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('${yearBy == 'avg' ? 'Year average' : 'Year total'} ${yearByText(o, yearBy)}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12)),
            if (o.yearPct != null)
              Row(mainAxisSize: MainAxisSize.min, children: [Text(fmtPct(o.yearPct), style: muted), const SizedBox(width: 4), StatusPill(o.yearStatus)])
            else
              Text(target == null ? 'No target' : 'No figure yet', style: muted),
          ]),
        ]),
        const SizedBox(height: 6),
        SizedBox(
          height: 170,
          child: IgnorePointer(ignoring: onOpen != null, child: kind == 'tiles'
              ? _YesNoTiles(objective: o, year: year)
              : kind == 'bar'
                  ? BarChart(
                      BarChartData(
                        minY: 0,
                        maxY: maxY,
                        alignment: BarChartAlignment.spaceAround,
                        gridData: FlGridData(show: true, drawVerticalLine: false, getDrawingHorizontalLine: (_) => FlLine(color: s.outlineVariant.withValues(alpha: .6), strokeWidth: 1)),
                        borderData: FlBorderData(show: false),
                        titlesData: FlTitlesData(
                          topTitles: const AxisTitles(),
                          rightTitles: const AxisTitles(),
                          bottomTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 18, getTitlesWidget: (v, _) => Text(kpiMonths[(v.toInt() - 1).clamp(0, 11)][0], style: const TextStyle(fontSize: 9)))),
                          leftTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 36, getTitlesWidget: (v, _) => Text(fmtQty(v), style: const TextStyle(fontSize: 9)))),
                        ),
                        extraLinesData: target == null
                            ? null
                            : ExtraLinesData(horizontalLines: [
                                HorizontalLine(
                                  y: target,
                                  color: s.onSurfaceVariant,
                                  strokeWidth: 1.2,
                                  dashArray: [6, 4],
                                  label: HorizontalLineLabel(show: true, alignment: Alignment.topRight, padding: const EdgeInsets.only(right: 4, bottom: 2), style: TextStyle(fontSize: 9, color: s.onSurfaceVariant), labelResolver: (_) => 'Target ${fmtValue(target, o.target.uom)}'),
                                ),
                              ]),
                        barTouchData: BarTouchData(touchTooltipData: BarTouchTooltipData(getTooltipItem: (g, _, rod, _) => BarTooltipItem('${kpiMonths[g.x - 1]} $year: ${fmtValue(rod.toY, unit)}', TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w600)))),
                        barGroups: [
                          for (final m in o.months)
                            BarChartGroupData(x: m.month, barRods: [
                              BarChartRodData(toY: o.figure(m) ?? 0, color: color, width: 10, borderRadius: const BorderRadius.vertical(top: Radius.circular(4))),
                            ]),
                        ],
                      ),
                    )
                  : LineChart(
            LineChartData(
              minX: 1,
              maxX: 12,
              minY: 0,
              maxY: maxY,
              gridData: FlGridData(show: true, drawVerticalLine: false, getDrawingHorizontalLine: (_) => FlLine(color: s.outlineVariant.withValues(alpha: .6), strokeWidth: 1)),
              borderData: FlBorderData(show: false),
              titlesData: FlTitlesData(
                topTitles: const AxisTitles(),
                rightTitles: const AxisTitles(),
                bottomTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, interval: 1, reservedSize: 18, getTitlesWidget: (v, _) => Text(kpiMonths[(v.toInt() - 1).clamp(0, 11)][0], style: const TextStyle(fontSize: 9)))),
                leftTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 36, getTitlesWidget: (v, _) => Text(fmtQty(v), style: const TextStyle(fontSize: 9)))),
              ),
              extraLinesData: target == null
                  ? null
                  : ExtraLinesData(horizontalLines: [
                      HorizontalLine(
                        y: target,
                        color: s.onSurfaceVariant,
                        strokeWidth: 1.2,
                        dashArray: [6, 4],
                        label: HorizontalLineLabel(show: true, alignment: Alignment.topRight, padding: const EdgeInsets.only(right: 4, bottom: 2), style: TextStyle(fontSize: 9, color: s.onSurfaceVariant), labelResolver: (_) => 'Target ${fmtValue(target, o.target.uom)}'),
                      ),
                    ]),
              lineTouchData: LineTouchData(touchTooltipData: LineTouchTooltipData(getTooltipItems: (spots) => [
                for (final sp in spots) LineTooltipItem('${kpiMonths[sp.x.toInt() - 1]} $year: ${fmtValue(sp.y, unit)}', TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w600)),
              ])),
              lineBarsData: [
                LineChartBarData(
                  spots: [for (final m in o.months) if (o.figure(m) != null) FlSpot(m.month.toDouble(), o.figure(m)!)],
                  color: color,
                  barWidth: 2.2,
                  isCurved: kind == 'area',
                  curveSmoothness: .25,
                  preventCurveOverShooting: true,
                  dotData: const FlDotData(show: true),
                  belowBarData: BarAreaData(show: kind == 'area', color: color.withValues(alpha: .22)),
                ),
              ],
            ),
          )),
        ),
        if (onOpen != null)
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
              Icon(Icons.open_in_full, size: 12, color: AppColors.brand500),
              const SizedBox(width: 4),
              Text('Open', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: AppColors.brand500)),
            ]),
          ),
      ]),
    );
    if (onOpen == null) return card;
    return Semantics(
      button: true,
      label: 'Open ${kpiTitle(o)} large',
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(key: ValueKey('kpi/graph/mini/${o.id}'), borderRadius: BorderRadius.circular(10), onTap: onOpen, child: card),
      ),
    );
  }
}

/// "+N more" / "Show less" under a long legend: a small pill that folds or opens it.
class _MoreChip extends StatelessWidget {
  const _MoreChip({super.key, required this.label, required this.onTap});
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final fg = dark ? const Color(0xFFA5B4FC) : const Color(0xFF3B4FD8);
    return Material(
      color: dark ? const Color(0xFF1E2340) : const Color(0xFFEEF2FF),
      shape: StadiumBorder(side: BorderSide(color: dark ? const Color(0xFF4B5694) : const Color(0xFF8FA0D6))),
      child: InkWell(
        customBorder: const StadiumBorder(),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          child: Text(label, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: fg)),
        ),
      ),
    );
  }
}

/// A Yes/No objective: twelve month tiles, green Yes, red No, grey not filled.
class _YesNoTiles extends StatelessWidget {
  const _YesNoTiles({required this.objective, required this.year});
  final KpiObjective objective;
  final int year;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return GridView.count(
      crossAxisCount: 6,
      mainAxisSpacing: 6,
      crossAxisSpacing: 6,
      childAspectRatio: 1.05,
      physics: const NeverScrollableScrollPhysics(),
      padding: const EdgeInsets.symmetric(vertical: 8),
      children: [
        for (final m in objective.months)
          Builder(builder: (_) {
            final v = objective.figure(m);
            final yes = v != null && v >= 1;
            final bg = v == null ? s.surfaceContainerHighest.withValues(alpha: .5) : yes ? const Color(0xFFE8F7EE) : const Color(0xFFFDECEE);
            final fg = v == null ? s.onSurfaceVariant : yes ? const Color(0xFF18794E) : const Color(0xFFB42339);
            return Tooltip(
              message: '${kpiMonths[m.month - 1]} $year: ${v == null ? '—' : yes ? 'Yes' : 'No'}',
              child: Container(
                key: ValueKey('kpi/tile/${m.month}'),
                decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(8), border: Border.all(color: fg.withValues(alpha: .25))),
                child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                  Text(kpiMonths[m.month - 1][0], style: TextStyle(fontSize: 10, color: fg)),
                  Text(v == null ? '—' : yes ? 'Yes' : 'No', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: fg)),
                ]),
              ),
            );
          }),
      ],
    );
  }
}

/// The picker: a search box and a checkbox per objective, "k/12" months with figures beside each.
class _LinePicker extends StatefulWidget {
  const _LinePicker({required this.objectives, required this.picked});
  final List<KpiObjective> objectives;
  final Set<String> picked;
  @override
  State<_LinePicker> createState() => _LinePickerState();
}

class _LinePickerState extends State<_LinePicker> {
  late final Set<String> _picked = {...widget.picked};
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final needle = _q.trim().toLowerCase();
    final shown = [for (final o in widget.objectives) if (needle.isEmpty || graphLineName(o).toLowerCase().contains(needle)) o];
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: .8,
      maxChildSize: .95,
      builder: (context, controller) => Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 8, 0),
          child: Row(children: [
            Expanded(child: Text('Lines on the graph · ${_picked.length} of ${widget.objectives.length}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))),
            TextButton(onPressed: () => setState(() => _picked.addAll(shown.map((o) => o.id))), child: const Text('All shown')),
            TextButton(onPressed: () => setState(_picked.clear), child: const Text('None')),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
          child: TextField(
            autofocus: false,
            decoration: const InputDecoration(isDense: true, prefixIcon: Icon(Icons.search, size: 18), hintText: 'Search department or objective…', contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8)),
            onChanged: (v) => setState(() => _q = v),
          ),
        ),
        Expanded(
          child: ListView.builder(
            controller: controller,
            itemCount: shown.length,
            itemBuilder: (_, i) {
              final o = shown[i];
              return CheckboxListTile(
                dense: true,
                controlAffinity: ListTileControlAffinity.leading,
                value: _picked.contains(o.id),
                onChanged: (on) => setState(() => on == true ? _picked.add(o.id) : _picked.remove(o.id)),
                title: Text(graphLineName(o), style: const TextStyle(fontSize: 13)),
                secondary: Text('${o.monthsWithData}/12', style: TextStyle(fontSize: 12, color: o.monthsWithData == 0 ? s.outline : s.onSurfaceVariant)),
              );
            },
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
            child: Row(children: [
              Expanded(child: OutlinedButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel'))),
              const SizedBox(width: 12),
              Expanded(child: FilledButton(onPressed: () => Navigator.pop(context, _picked), child: Text('Draw ${_picked.length} line${_picked.length == 1 ? '' : 's'}'))),
            ]),
          ),
        ),
      ]),
    );
  }
}
