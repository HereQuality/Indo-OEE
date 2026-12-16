import 'dart:math' as math;

import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/theme/app_colors.dart';
import 'kpi_logic.dart';
import 'kpi_models.dart';
import 'kpi_widgets.dart';

/// One objective, large (client KpiGraphDetail.jsx): opens when a small graph
/// is tapped. On top its Target, Baseline, Year figure, Achievement, Latest and
/// Best month; under them a Graph | Cards switch — the twelve months as a big
/// chart with each figure written on it, or one card per month (figure, % of
/// target, status, where the figure came from). The Close buttons, Esc or a tap
/// outside close it; Previous / Next step through the objectives on the graph.
/// Full screen on a phone, a large dialog on a tablet.
Future<void> showKpiGraphDetail(
  BuildContext context, {
  required List<KpiObjective> objectives,
  required int index,
  required Color Function(int) colorOf,
  required int year,
  required String yearBy,
}) {
  final fullScreen = MediaQuery.sizeOf(context).width < 600;
  return showDialog<void>(
    context: context,
    barrierDismissible: true,
    builder: (_) => KpiGraphDetail(objectives: objectives, index: index, colorOf: colorOf, year: year, yearBy: yearBy, fullScreen: fullScreen),
  );
}

const _fullMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const _sourceText = {'manual': 'Typed on the sheet', 'auto': 'From the software', 'excel': 'From Excel', 'entries': 'From the data entries'};

/// A round step for the y-axis (1, 2, 2.5 or 5 × a power of ten) so about
/// five lines cover [top] — the axis reads 0, 20, 40 … never 0 … 118.
double niceStep(double top) {
  if (top <= 0) return 20;
  final raw = top / 5;
  final p = math.pow(10, (math.log(raw) / math.ln10).floor()).toDouble();
  final f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/// The figure written over each point / bar: short, in the objective's unit.
String _short(double v, String unit) => unit == '%' ? '${v.toStringAsFixed(1)}%' : unit == 'Rs' ? '₹${fmtQty(v)}' : fmtValue(v, unit);

class KpiGraphDetail extends StatefulWidget {
  const KpiGraphDetail({super.key, required this.objectives, required this.index, required this.colorOf, required this.year, required this.yearBy, this.fullScreen = false});
  final List<KpiObjective> objectives;
  final int index;
  final Color Function(int) colorOf;
  final int year;
  final String yearBy;
  final bool fullScreen;

  @override
  State<KpiGraphDetail> createState() => _KpiGraphDetailState();
}

class _KpiGraphDetailState extends State<KpiGraphDetail> {
  late int _at = widget.index.clamp(0, widget.objectives.length - 1);
  bool _cards = false;

  void _close() => Navigator.of(context).maybePop();

  @override
  Widget build(BuildContext context) {
    final o = widget.objectives[_at];
    final color = widget.colorOf(_at);
    final dark = Theme.of(context).brightness == Brightness.dark;
    final s = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: s.onSurfaceVariant);
    final unit = unitOf(o);
    final meta = [o.departmentName, 'MOU ${unitSuffix(unit)}', '${widget.year}', if (o.owner.trim().isNotEmpty) 'Owner ${o.owner.trim()}'].where((x) => x.trim().isNotEmpty).join(' · ');
    final sub = o.kpi.trim().isNotEmpty && o.objective.trim().isNotEmpty && o.kpi.trim().toLowerCase() != o.objective.trim().toLowerCase() ? o.objective.trim() : '';

    final header = Container(
      decoration: BoxDecoration(
        gradient: LinearGradient(colors: dark ? const [Color(0xFF262A40), Color(0xFF1F1F24)] : const [Color(0xFFEEF2FF), Color(0xFFF8FAFF)]),
        border: Border(bottom: BorderSide(color: dark ? const Color(0xFF3A3F5C) : const Color(0xFFDFE5F5))),
      ),
      child: Stack(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 12, 12),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Padding(padding: const EdgeInsets.only(top: 5, right: 10), child: Container(width: 13, height: 13, decoration: BoxDecoration(color: color, shape: BoxShape.circle))),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(kpiTitle(o), key: const ValueKey('kpi/detail/title'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: dark ? const Color(0xFFF3F4F6) : const Color(0xFF1E2A4A))),
                if (sub.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 2), child: Text(sub, style: TextStyle(fontSize: 13, color: dark ? const Color(0xFFC7CBE0) : const Color(0xFF46557F)))),
                Padding(padding: const EdgeInsets.only(top: 3), child: Text(meta, style: muted)),
              ]),
            ),
            const SizedBox(width: 8),
            TextButton.icon(
              key: const ValueKey('kpi/detail/close'),
              onPressed: _close,
              icon: const Icon(Icons.close, size: 18),
              label: const Text('Close'),
            ),
          ]),
        ),
        Positioned(left: 0, top: 0, bottom: 0, width: 6, child: ColoredBox(color: color)),
      ]),
    );

    final viewSwitch = SegmentedButton<bool>(
      key: const ValueKey('kpi/detail/view'),
      segments: const [
        ButtonSegment(value: false, label: Text('Graph'), icon: Icon(Icons.bar_chart, size: 16)),
        ButtonSegment(value: true, label: Text('Cards'), icon: Icon(Icons.grid_view, size: 16)),
      ],
      selected: {_cards},
      onSelectionChanged: (v) => setState(() => _cards = v.first),
      showSelectedIcon: false,
      style: ButtonStyle(
        visualDensity: VisualDensity.compact,
        backgroundColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.selected) ? AppColors.brand500 : null),
        foregroundColor: WidgetStateProperty.resolveWith((st) => st.contains(WidgetState.selected) ? Colors.white : null),
      ),
    );

    final body = SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _Stats(objective: o, year: widget.year, yearBy: widget.yearBy),
        if (o.remarks.trim().isNotEmpty)
          Container(
            width: double.infinity,
            margin: const EdgeInsets.only(top: 10),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: dark ? const Color(0xFF3A2F12) : const Color(0xFFFFFBEB),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: dark ? const Color(0xFF6B5417) : const Color(0xFFFDE68A)),
            ),
            child: Text('Remarks: ${o.remarks.trim()}', style: TextStyle(fontSize: 13, color: dark ? const Color(0xFFFDE68A) : const Color(0xFF78591A))),
          ),
        const SizedBox(height: 14),
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 12,
          runSpacing: 8,
          children: [
            Text('MONTH BY MONTH · ${widget.year}', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, letterSpacing: .6, color: dark ? const Color(0xFFC7CBE0) : const Color(0xFF46557F))),
            viewSwitch,
          ],
        ),
        const SizedBox(height: 10),
        if (_cards) _MonthCards(objective: o, year: widget.year) else _DetailChart(objective: o, color: color, year: widget.year),
      ]),
    );

    final n = widget.objectives.length;
    final footer = Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
      decoration: BoxDecoration(
        color: dark ? const Color(0xFF1F1F24) : const Color(0xFFFAFBFF),
        border: Border(top: BorderSide(color: s.outlineVariant)),
      ),
      child: Row(children: [
        Expanded(
          child: Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
            OutlinedButton.icon(
              key: const ValueKey('kpi/detail/prev'),
              onPressed: _at > 0 ? () => setState(() => _at--) : null,
              style: OutlinedButton.styleFrom(visualDensity: VisualDensity.compact),
              icon: const Icon(Icons.chevron_left, size: 18),
              label: const Text('Previous'),
            ),
            OutlinedButton.icon(
              key: const ValueKey('kpi/detail/next'),
              onPressed: _at < n - 1 ? () => setState(() => _at++) : null,
              style: OutlinedButton.styleFrom(visualDensity: VisualDensity.compact),
              iconAlignment: IconAlignment.end,
              icon: const Icon(Icons.chevron_right, size: 18),
              label: const Text('Next'),
            ),
            Text('${_at + 1} of $n', style: muted),
          ]),
        ),
        const SizedBox(width: 8),
        FilledButton.icon(
          key: const ValueKey('kpi/detail/closeFoot'),
          onPressed: _close,
          style: FilledButton.styleFrom(visualDensity: VisualDensity.compact),
          icon: const Icon(Icons.close, size: 18),
          label: const Text('Close'),
        ),
      ]),
    );

    final content = Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      header,
      Flexible(child: body),
      footer,
    ]);

    final framed = widget.fullScreen
        ? Dialog.fullscreen(child: SafeArea(child: content))
        : Dialog(
            insetPadding: const EdgeInsets.all(24),
            clipBehavior: Clip.antiAlias,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
            child: ConstrainedBox(constraints: BoxConstraints(maxWidth: 980, maxHeight: MediaQuery.sizeOf(context).height * .9), child: content),
          );
    // Esc closes it (a hardware keyboard on a tablet, or the app on a desktop).
    return CallbackShortcuts(
      bindings: {const SingleActivator(LogicalKeyboardKey.escape): _close},
      child: Focus(autofocus: true, child: framed),
    );
  }
}

/// The headline tiles: Target, Baseline, Year figure, Achievement, Latest, Best.
class _Stats extends StatelessWidget {
  const _Stats({required this.objective, required this.year, required this.yearBy});
  final KpiObjective objective;
  final int year;
  final String yearBy;

  @override
  Widget build(BuildContext context) {
    final o = objective;
    final unit = unitOf(o);
    final filled = [for (final m in o.months) if (o.figure(m) != null) m];
    final latest = latestMonth(o);
    KpiMonth? best;
    if (chartKindOf(unit) != 'tiles') {
      for (final m in filled) {
        if (best == null || (o.lowerIsBetter ? o.figure(m)! < o.figure(best)! : o.figure(m)! > o.figure(best)!)) best = m;
      }
    }
    final target = o.target.value;
    final baseline = sheetExtraRowsAll.firstWhere((r) => r.key == 'baseline').text(o);
    final tiles = <_Stat>[
      _Stat('Target', target == null ? 'No target' : targetText(o).replaceFirst('Target ', ''), target == null ? 'Set it on the KPI sheet' : o.yearly ? 'For the whole year' : 'For each month'),
      _Stat('Baseline', baseline.isEmpty ? '—' : baseline, baseline.isEmpty ? 'Not set' : 'Where it started'),
      _Stat(yearBy == 'avg' ? 'Year average' : 'Year total', yearByText(o, yearBy), filled.isEmpty ? 'No month filled yet' : '${yearBy == 'avg' ? 'Average' : 'Total'} of ${filled.length} filled month${filled.length == 1 ? '' : 's'}'),
      _Stat('Achievement', o.yearPct == null ? '—' : fmtPct(o.yearPct), o.yearPct == null ? (target == null ? 'Needs a target' : 'Needs a figure') : null, status: o.yearStatus, pct: o.yearPct),
      _Stat('Latest month', latest == null ? '—' : fmtValue(o.figure(latest), unit), latest == null ? 'No figure yet' : '${_fullMonths[latest.month - 1]} $year'),
      if (best != null) _Stat('Best month', fmtValue(o.figure(best), unit), '${_fullMonths[best.month - 1]} $year${o.lowerIsBetter ? ' · lowest' : ''}'),
    ];
    return LayoutBuilder(builder: (context, c) {
      final cols = c.maxWidth >= 860 ? 6 : c.maxWidth >= 520 ? 3 : 2;
      final w = (c.maxWidth - (cols - 1) * 10) / cols;
      return Wrap(
        key: const ValueKey('kpi/detail/stats'),
        spacing: 10,
        runSpacing: 10,
        children: [for (final t in tiles) SizedBox(width: w, child: _StatTile(t))],
      );
    });
  }
}

class _Stat {
  const _Stat(this.label, this.value, this.sub, {this.status, this.pct});
  final String label;
  final String value;
  final String? sub;
  final String? status;
  final double? pct;
}

class _StatTile extends StatelessWidget {
  const _StatTile(this.t);
  final _Stat t;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final s = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: BoxDecoration(
        color: dark ? const Color(0xFF232328) : const Color(0xFFF7F9FE),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: dark ? const Color(0xFF36363D) : const Color(0xFFE3E8F5)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(t.label.toUpperCase(), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, letterSpacing: .6, color: s.onSurfaceVariant)),
        const SizedBox(height: 3),
        Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
          Text(t.value, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: dark ? const Color(0xFFF3F4F6) : const Color(0xFF1E2A4A))),
          if (t.status != null) StatusPill(t.status),
        ]),
        if (t.pct != null) Padding(padding: const EdgeInsets.only(top: 6), child: AchievementBar(pct: t.pct, status: t.status)),
        if (t.sub != null) Padding(padding: const EdgeInsets.only(top: 3), child: Text(t.sub!, style: TextStyle(fontSize: 11, color: s.onSurfaceVariant))),
      ]),
    );
  }
}

/// The big chart: bars / area / line by the MOU, each figure written over its
/// month, the target (and baseline) as dashed lines. Narrow screens scroll it
/// sideways so the written figures never overlap. Yes/No: twelve big tiles.
class _DetailChart extends StatelessWidget {
  const _DetailChart({required this.objective, required this.color, required this.year});
  final KpiObjective objective;
  final Color color;
  final int year;

  @override
  Widget build(BuildContext context) {
    final o = objective;
    final s = Theme.of(context).colorScheme;
    final dark = Theme.of(context).brightness == Brightness.dark;
    final unit = unitOf(o);
    final kind = chartKindOf(unit);
    if (kind == 'tiles') return _BigYesNo(objective: o, year: year);
    final target = o.target.value;
    final baseline = o.baseline.value;
    final values = [for (final m in o.months) if (o.figure(m) != null) o.figure(m)!];
    var top = values.fold<double>(0, (a, v) => v > a ? v : a);
    if (target != null && target > top) top = target;
    if (baseline != null && baseline > top) top = baseline;
    if (unit == '%' && top < 100) top = 100;
    // Room over the highest figure for the number written on it, up to a round step.
    final step = niceStep(top <= 0 ? 100 : top * 1.12);
    final maxY = top <= 0 ? 100.0 : (top * 1.12 / step).ceil() * step;
    final labelStyle = TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: dark ? const Color(0xFFE5E7EB) : const Color(0xFF33406B));
    final axis = TextStyle(fontSize: 10.5, color: s.onSurfaceVariant);
    final grid = FlGridData(show: true, drawVerticalLine: false, horizontalInterval: step, getDrawingHorizontalLine: (_) => FlLine(color: s.outlineVariant.withValues(alpha: .7), strokeWidth: 1, dashArray: [4, 4]));
    final titles = FlTitlesData(
      topTitles: const AxisTitles(),
      rightTitles: const AxisTitles(),
      bottomTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, interval: 1, reservedSize: 24, getTitlesWidget: (v, _) => Padding(padding: const EdgeInsets.only(top: 6), child: Text(kpiMonths[(v.toInt() - 1).clamp(0, 11)], style: axis)))),
      leftTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, interval: step, reservedSize: 52, getTitlesWidget: (v, _) => Text(fmtQty(v), style: axis))),
    );
    final lines = ExtraLinesData(horizontalLines: [
      if (baseline != null)
        HorizontalLine(
          y: baseline,
          color: s.onSurfaceVariant.withValues(alpha: .6),
          strokeWidth: 1,
          dashArray: [3, 4],
          label: HorizontalLineLabel(show: true, alignment: Alignment.bottomLeft, padding: const EdgeInsets.only(left: 4, top: 2), style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: s.onSurfaceVariant), labelResolver: (_) => 'Baseline ${fmtValue(baseline, unit)}'),
        ),
      if (target != null)
        HorizontalLine(
          y: target,
          color: color,
          strokeWidth: 1.5,
          dashArray: [6, 4],
          label: HorizontalLineLabel(show: true, alignment: Alignment.topRight, padding: const EdgeInsets.only(right: 4, bottom: 2), style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: color), labelResolver: (_) => 'Target ${fmtValue(target, unit)}'),
        ),
    ]);

    return LayoutBuilder(builder: (context, c) {
      // About 52px a month keeps every written figure clear of its neighbour.
      final w = math.max(c.maxWidth, 48 + 12 * 52.0);
      final Widget chart;
      if (kind == 'bar') {
        chart = BarChart(BarChartData(
          minY: 0,
          maxY: maxY,
          alignment: BarChartAlignment.spaceAround,
          gridData: grid,
          borderData: FlBorderData(show: false),
          titlesData: titles,
          extraLinesData: lines,
          barTouchData: BarTouchData(
            enabled: false,
            touchTooltipData: BarTouchTooltipData(
              getTooltipColor: (_) => Colors.transparent,
              tooltipPadding: EdgeInsets.zero,
              tooltipMargin: 3,
              getTooltipItem: (g, _, rod, _) => BarTooltipItem(_short(rod.toY, unit), labelStyle),
            ),
          ),
          barGroups: [
            for (final m in o.months)
              BarChartGroupData(
                x: m.month,
                showingTooltipIndicators: o.figure(m) != null ? const [0] : const [],
                barRods: [BarChartRodData(toY: o.figure(m) ?? 0, color: color, width: math.min(28, (w - 48) / 12 * .5), borderRadius: const BorderRadius.vertical(top: Radius.circular(6)))],
              ),
          ],
        ));
      } else {
        final bar = LineChartBarData(
          spots: [for (final m in o.months) if (o.figure(m) != null) FlSpot(m.month.toDouble(), o.figure(m)!)],
          color: color,
          barWidth: 3,
          isCurved: kind == 'area',
          curveSmoothness: .25,
          preventCurveOverShooting: true,
          dotData: FlDotData(show: true, getDotPainter: (spot, _, _, _) => FlDotCirclePainter(radius: 5, color: kind == 'line' ? Colors.white : color, strokeWidth: 2.5, strokeColor: kind == 'line' ? color : Colors.white)),
          belowBarData: BarAreaData(show: kind == 'area', gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [color.withValues(alpha: .32), color.withValues(alpha: .03)])),
        );
        chart = LineChart(LineChartData(
          minX: 1,
          maxX: 12,
          minY: 0,
          maxY: maxY,
          gridData: grid,
          borderData: FlBorderData(show: false),
          titlesData: titles,
          extraLinesData: lines,
          showingTooltipIndicators: [for (final sp in bar.spots) ShowingTooltipIndicators([LineBarSpot(bar, 0, sp)])],
          lineTouchData: LineTouchData(
            enabled: false,
            touchTooltipData: LineTouchTooltipData(
              getTooltipColor: (_) => Colors.transparent,
              tooltipPadding: EdgeInsets.zero,
              tooltipMargin: 10,
              getTooltipItems: (spots) => [for (final sp in spots) LineTooltipItem(_short(sp.y, unit), labelStyle)],
            ),
          ),
          lineBarsData: [bar],
        ));
      }
      final framed = SizedBox(width: w, height: 300, child: Padding(padding: const EdgeInsets.only(top: 18, right: 12), child: chart));
      return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (values.isEmpty) Padding(padding: const EdgeInsets.only(bottom: 6), child: Text('No figure typed yet for $year — the graph fills in as the months are typed on the Dashboard or the Sheet.', style: TextStyle(fontSize: 12, color: s.onSurfaceVariant))),
        if (w <= c.maxWidth) SizedBox(key: const ValueKey('kpi/detail/chart'), child: framed) else SingleChildScrollView(key: const ValueKey('kpi/detail/chart'), scrollDirection: Axis.horizontal, child: framed),
      ]);
    });
  }
}

/// A Yes/No objective, large: twelve month tiles, green Yes, red No, grey not filled.
class _BigYesNo extends StatelessWidget {
  const _BigYesNo({required this.objective, required this.year});
  final KpiObjective objective;
  final int year;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final dark = Theme.of(context).brightness == Brightness.dark;
    return LayoutBuilder(builder: (context, c) {
      final cols = c.maxWidth >= 700 ? 6 : 4;
      final w = (c.maxWidth - (cols - 1) * 8) / cols;
      return Wrap(key: const ValueKey('kpi/detail/chart'), spacing: 8, runSpacing: 8, children: [
        for (final m in objective.months)
          Builder(builder: (_) {
            final v = objective.figure(m);
            final yes = v != null && v >= 1;
            final bg = v == null ? s.surfaceContainerHighest.withValues(alpha: .5) : yes ? (dark ? const Color(0xFF15301F) : const Color(0xFFE8F7EE)) : (dark ? const Color(0xFF3A1A1F) : const Color(0xFFFDECEE));
            final fg = v == null ? s.onSurfaceVariant : yes ? (dark ? const Color(0xFF86EFAC) : const Color(0xFF18794E)) : (dark ? const Color(0xFFFCA5A5) : const Color(0xFFB42339));
            return Container(
              width: w,
              padding: const EdgeInsets.symmetric(vertical: 14),
              decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(10), border: Border.all(color: fg.withValues(alpha: .3))),
              child: Column(children: [
                Text(kpiMonths[m.month - 1], style: TextStyle(fontSize: 12, color: fg)),
                const SizedBox(height: 2),
                Text(v == null ? '—' : yes ? 'Yes' : 'No', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: fg)),
              ]),
            );
          }),
      ]);
    });
  }
}

/// One card per month: the figure, its % of the target and status, where it came from.
class _MonthCards extends StatelessWidget {
  const _MonthCards({required this.objective, required this.year});
  final KpiObjective objective;
  final int year;

  @override
  Widget build(BuildContext context) {
    final o = objective;
    final s = Theme.of(context).colorScheme;
    final dark = Theme.of(context).brightness == Brightness.dark;
    final unit = unitOf(o);
    final now = DateTime.now();
    final nowMonth = year == now.year ? now.month : null;
    return LayoutBuilder(builder: (context, c) {
      final cols = c.maxWidth >= 860 ? 4 : c.maxWidth >= 520 ? 3 : 2;
      final w = (c.maxWidth - (cols - 1) * 10) / cols;
      return Wrap(key: const ValueKey('kpi/detail/cards'), spacing: 10, runSpacing: 10, children: [
        for (final m in o.months)
          Builder(builder: (_) {
            final v = o.figure(m);
            final has = v != null;
            final stripe = !has ? s.outlineVariant : m.status == null ? const Color(0xFF6366F1) : statusColor(m.status);
            final isNow = nowMonth == m.month;
            return SizedBox(
              key: ValueKey('kpi/detail/month/${m.month}'),
              width: w,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: Container(
                  decoration: BoxDecoration(
                    color: has ? (dark ? const Color(0xFF232328) : Colors.white) : (dark ? const Color(0xFF1C1C20) : const Color(0xFFF8FAFC)),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: isNow ? const Color(0xFF93A5FF) : (dark ? const Color(0xFF36363D) : const Color(0xFFE3E8F5)), width: isNow ? 1.6 : 1),
                  ),
                  child: Stack(children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(14, 10, 10, 10),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Expanded(child: Text(_fullMonths[m.month - 1], maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: dark ? const Color(0xFFC7CBE0) : const Color(0xFF46557F)))),
                          if (isNow)
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                              decoration: BoxDecoration(color: dark ? const Color(0xFF2A2B4A) : const Color(0xFFE0E7FF), borderRadius: BorderRadius.circular(999)),
                              child: Text('THIS MONTH', style: TextStyle(fontSize: 9, fontWeight: FontWeight.w800, letterSpacing: .4, color: dark ? const Color(0xFFC7D2FE) : const Color(0xFF4338CA))),
                            ),
                        ]),
                        const SizedBox(height: 3),
                        Text(has ? fmtValue(v, unit) : 'No figure', style: has ? TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: dark ? const Color(0xFFF3F4F6) : const Color(0xFF1E2A4A)) : TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: s.onSurfaceVariant.withValues(alpha: .7))),
                        if (has) ...[
                          const SizedBox(height: 4),
                          Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                            Text(m.pctOfTarget != null ? '${fmtPct(m.pctOfTarget)} of target' : (o.target.value == null ? 'No target' : '—'), style: TextStyle(fontSize: 11.5, color: s.onSurfaceVariant)),
                            if (m.status != null) StatusPill(m.status),
                          ]),
                          if (!o.manual) Padding(padding: const EdgeInsets.only(top: 3), child: Text('${fmtQty(m.okQty)} OK · ${fmtQty(m.rejectedQty)} rejected', style: TextStyle(fontSize: 10.5, color: s.onSurfaceVariant))),
                          if (_sourceText[m.source] != null) Padding(padding: const EdgeInsets.only(top: 3), child: Text(_sourceText[m.source]!, style: TextStyle(fontSize: 10.5, color: s.onSurfaceVariant))),
                        ],
                      ]),
                    ),
                    Positioned(left: 0, top: 0, bottom: 0, width: 4, child: ColoredBox(color: stripe)),
                  ]),
                ),
              ),
            );
          }),
      ]);
    });
  }
}
