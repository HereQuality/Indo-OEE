import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/theme/app_colors.dart';
import 'kpi_models.dart';

/// Pieces the KPI and Company Level Objective screens share — the same look as
/// the web pages (client/src/Components/Kpi/kpiBits.jsx): big figures, a year
/// stepper, month chips, status pills.

final _qty = NumberFormat('#,##,##0.##', 'en_IN');
String fmtQty(num? n) => n == null ? '—' : _qty.format(n);
String fmtPct(num? n) => n == null ? '—' : '${n.toStringAsFixed(1)}%';
String measureText(Measure m) => m.value == null ? '—' : (m.uom == '%' ? fmtPct(m.value) : fmtQty(m.value));

/// ₹ in the board's short form: 208.98M, 629.46K, 950.
String fmtMoneyShort(num? n) {
  if (n == null) return '—';
  final a = n.abs();
  if (a >= 1e9) return '${(n / 1e9).toStringAsFixed(2)}B';
  if (a >= 1e6) return '${(n / 1e6).toStringAsFixed(2)}M';
  if (a >= 1e3) return '${(n / 1e3).toStringAsFixed(2)}K';
  return fmtQty((n * 100).round() / 100);
}
String fmtMoneyFull(num? n) => n == null ? '—' : '₹ ${fmtQty(n.round())}';
String fmtRatio(num? n) => n == null ? '—' : n.toStringAsFixed(2);

/// A figure in its metric's unit, short (tiles) or full (tables).
String fmtMetric(CompanyMetric? m, num? n, {bool full = false}) {
  if (n == null) return '—';
  return switch (m?.unit) {
    '₹' => full ? fmtMoneyFull(n) : fmtMoneyShort(n),
    '%' => fmtPct(n),
    'ratio' => fmtRatio(n),
    _ => fmtQty(n),
  };
}

/// Series colours, one per entity (the same as the website's).
class SeriesColors {
  SeriesColors._();
  static const sales = Color(0xFF2563EB);
  static const orderBooking = Color(0xFFD97706);
  static const target = Color(0xFF64748B);
  static const electricity = Color(0xFF0891B2);
  static const fg = Color(0xFF2563EB);
  static const rm = Color(0xFFD97706);
  static const wip = Color(0xFF0891B2);
}

/// Jan … Dec with a first "Whole year" chip (value 0).
class MonthChipsWithYear extends StatelessWidget {
  const MonthChipsWithYear({super.key, required this.value, required this.onChanged, this.hasData = const []});
  final int value;
  final ValueChanged<int> onChanged;
  final List<bool> hasData;
  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(children: [
          Padding(
            padding: const EdgeInsets.only(right: 10),
            child: ChoiceChip(label: const Text('Whole year'), selected: value == 0, onSelected: (_) => onChanged(0), showCheckmark: false, visualDensity: VisualDensity.compact),
          ),
          for (var i = 0; i < 12; i++)
            Padding(
              padding: const EdgeInsets.only(right: 6),
              child: ChoiceChip(
                label: Text(kpiMonths[i]),
                selected: value == i + 1,
                onSelected: (_) => onChanged(i + 1),
                avatar: i < hasData.length && hasData[i] && value != i + 1 ? const Icon(Icons.circle, size: 6, color: AppColors.brand600) : null,
                showCheckmark: false,
                visualDensity: VisualDensity.compact,
              ),
            ),
        ]),
      );
}

/// A legend line under a chart with two or more series.
class ChartLegend extends StatelessWidget {
  const ChartLegend(this.items, {super.key});
  final List<(String, Color, bool)> items; // label, colour, dashed
  @override
  Widget build(BuildContext context) => Wrap(
        spacing: 14,
        runSpacing: 4,
        children: [
          for (final (label, c, dashed) in items)
            Row(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 10, height: dashed ? 2 : 10, decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(3))),
              const SizedBox(width: 5),
              Text(label, style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant)),
            ]),
        ],
      );
}

/// A half gauge for a 0–100 % figure.
class HalfGauge extends StatelessWidget {
  const HalfGauge({super.key, required this.value});
  final double? value;
  @override
  Widget build(BuildContext context) {
    final v = value?.clamp(0, 100).toDouble();
    final c = v == null ? AppColors.slate300 : v >= 95 ? AppColors.ok : v >= 85 ? AppColors.warn : AppColors.critical;
    return Column(children: [
      SizedBox(
        height: 96,
        width: 180,
        child: Stack(alignment: Alignment.bottomCenter, children: [
          CustomPaint(size: const Size(180, 96), painter: _GaugePainter(fraction: (v ?? 0) / 100, color: c, track: Theme.of(context).colorScheme.surfaceContainerHighest)),
          Padding(padding: const EdgeInsets.only(bottom: 2), child: Text(v == null ? '—' : fmtPct(v), style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: v == null ? AppColors.slate400 : null))),
        ]),
      ),
      SizedBox(width: 180, child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text('0%', style: TextStyle(fontSize: 11, color: Theme.of(context).colorScheme.onSurfaceVariant)), Text('100%', style: TextStyle(fontSize: 11, color: Theme.of(context).colorScheme.onSurfaceVariant))])),
    ]);
  }
}

class _GaugePainter extends CustomPainter {
  const _GaugePainter({required this.fraction, required this.color, required this.track});
  final double fraction;
  final Color color;
  final Color track;
  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 16.0;
    final rect = Rect.fromCircle(center: Offset(size.width / 2, size.height - 4), radius: size.width / 2 - stroke / 2 - 2);
    final p = Paint()..style = PaintingStyle.stroke..strokeWidth = stroke..strokeCap = StrokeCap.round;
    canvas.drawArc(rect, 3.14159, 3.14159, false, p..color = track);
    if (fraction > 0) canvas.drawArc(rect, 3.14159, 3.14159 * fraction, false, p..color = color);
  }
  @override
  bool shouldRepaint(_GaugePainter o) => o.fraction != fraction || o.color != color || o.track != track;
}

/// FG / RM / WIP as one segmented bar.
class InventoryBar extends StatelessWidget {
  const InventoryBar({super.key, required this.parts});
  final List<(String, Color, double?)> parts; // label, colour, value
  @override
  Widget build(BuildContext context) {
    final have = parts.where((p) => (p.$3 ?? 0) > 0).toList();
    final total = have.fold<double>(0, (a, p) => a + p.$3!);
    final muted = TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant);
    if (total <= 0) return Padding(padding: const EdgeInsets.all(16), child: Center(child: Text('No FG / RM / WIP figures yet.', style: muted)));
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: SizedBox(
          height: 84,
          child: Row(children: [
            for (final (label, c, v) in have)
              Expanded(
                flex: ((v! / total).clamp(0.12, 1) * 1000).round(),
                child: Container(
                  color: c,
                  margin: const EdgeInsets.only(right: 2),
                  padding: const EdgeInsets.all(8),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                    Text(label, style: const TextStyle(color: Colors.white, fontSize: 11), overflow: TextOverflow.ellipsis),
                    FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(fmtMoneyShort(v), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700))),
                  ]),
                ),
              ),
          ]),
        ),
      ),
      const SizedBox(height: 6),
      Wrap(spacing: 12, runSpacing: 4, children: [
        for (final (label, c, v) in have) ChartLegend([('$label · ${fmtPct(v! / total * 100)}', c, false)]),
        Text('Total ${fmtMoneyShort(total)}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
      ]),
    ]);
  }
}

Color statusColor(String? s) => switch (s) { 'On track' => AppColors.ok, 'Near' => AppColors.warn, 'Behind' => AppColors.critical, _ => Colors.grey };

class StatusPill extends StatelessWidget {
  const StatusPill(this.status, {super.key});
  final String? status;
  @override
  Widget build(BuildContext context) {
    if (status == null) return Text('—', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant));
    final c = statusColor(status);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: c.withValues(alpha: .12), borderRadius: BorderRadius.circular(999)),
      child: Text(status!, style: TextStyle(color: c, fontSize: 12, fontWeight: FontWeight.w600)),
    );
  }
}

class AchievementBar extends StatelessWidget {
  const AchievementBar({super.key, required this.pct, required this.status});
  final double? pct;
  final String? status;
  @override
  Widget build(BuildContext context) {
    if (pct == null) return const SizedBox.shrink();
    return ClipRRect(
      borderRadius: BorderRadius.circular(999),
      child: LinearProgressIndicator(value: (pct! / 100).clamp(0, 1), minHeight: 6, color: statusColor(status), backgroundColor: Theme.of(context).colorScheme.surfaceContainerHighest),
    );
  }
}

/// A headline figure tile; `delta` is a % change against the previous period.
class StatTile extends StatelessWidget {
  const StatTile({super.key, required this.label, required this.value, this.hint, this.icon, this.tone = AppColors.brand600, this.delta, this.deltaLabel});
  final String label;
  final String value;
  final String? hint;
  final IconData? icon;
  final Color tone;
  final double? delta;
  final String? deltaLabel;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final up = (delta ?? 0) >= 0;
    return Card(
      elevation: 0,
      margin: EdgeInsets.zero,
      color: s.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: s.outlineVariant)),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                Expanded(child: Text(label.toUpperCase(), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, letterSpacing: .5, color: s.onSurfaceVariant))),
                if (icon != null) CircleAvatar(radius: 14, backgroundColor: tone.withValues(alpha: .12), child: Icon(icon, size: 16, color: tone)),
              ],
            ),
            const SizedBox(height: 4),
            FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(value, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800))),
            if (delta != null || hint != null)
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Wrap(
                  spacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (delta != null)
                      Row(mainAxisSize: MainAxisSize.min, children: [
                        Icon(up ? Icons.trending_up : Icons.trending_down, size: 14, color: up ? AppColors.ok : AppColors.critical),
                        const SizedBox(width: 2),
                        Text('${up ? '+' : ''}${fmtPct(delta)}${deltaLabel == null ? '' : ' $deltaLabel'}', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: up ? AppColors.ok : AppColors.critical)),
                      ]),
                    if (hint != null) Text(hint!, style: TextStyle(fontSize: 12, color: s.onSurfaceVariant)),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Two tiles a row on a phone, four on a tablet.
class StatGrid extends StatelessWidget {
  const StatGrid({super.key, required this.tiles});
  final List<Widget> tiles;
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, c) {
        final cols = c.maxWidth >= 720 ? 4 : 2;
        final w = (c.maxWidth - 8 * (cols - 1)) / cols;
        return Wrap(spacing: 8, runSpacing: 8, children: [for (final t in tiles) SizedBox(width: w, child: t)]);
      });
}

/// The years a form's Year box offers: ten back, five ahead, plus [extra]
/// (the record's own year, so an old objective still shows its year).
List<int> yearRange([Iterable<int> extra = const []]) {
  final y = DateTime.now().year;
  return {...extra, for (var i = y - 10; i <= y + 5; i++) i}.toList()..sort((a, b) => b.compareTo(a));
}

/// The forms' Year box: a dropdown over [years].
class YearDropdown extends StatelessWidget {
  const YearDropdown({super.key, required this.years, required this.value, required this.onChanged, this.label = 'Year'});
  final List<int> years;
  final int value;
  final ValueChanged<int> onChanged;
  final String label;
  @override
  Widget build(BuildContext context) => DropdownButtonFormField<int>(
        initialValue: value,
        decoration: InputDecoration(labelText: label),
        items: [for (final y in years) DropdownMenuItem(value: y, child: Text('$y'))],
        onChanged: (y) => y == null ? null : onChanged(y),
      );
}

/// ‹ 2026 › through the given years.
class YearStepper extends StatelessWidget {
  const YearStepper({super.key, required this.years, required this.value, required this.onChanged});
  final List<int> years;
  final int value;
  final ValueChanged<int> onChanged;
  @override
  Widget build(BuildContext context) {
    final list = years.toSet().toList()..sort();
    final i = list.indexOf(value);
    final prev = i > 0 ? list[i - 1] : null;
    final next = i >= 0 && i < list.length - 1 ? list[i + 1] : null;
    final s = Theme.of(context).colorScheme;
    return Container(
      decoration: BoxDecoration(border: Border.all(color: s.outlineVariant), borderRadius: BorderRadius.circular(999)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        IconButton(tooltip: 'Previous year', visualDensity: VisualDensity.compact, onPressed: prev == null ? null : () => onChanged(prev), icon: const Icon(Icons.chevron_left)),
        SizedBox(width: 56, child: Text('$value', textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
        IconButton(tooltip: 'Next year', visualDensity: VisualDensity.compact, onPressed: next == null ? null : () => onChanged(next), icon: const Icon(Icons.chevron_right)),
      ]),
    );
  }
}

/// Jan … Dec as a scrolling row of chips; a dot marks months with a figure.
class MonthChips extends StatelessWidget {
  const MonthChips({super.key, required this.value, required this.onChanged, this.hasData = const []});
  final int value;
  final ValueChanged<int> onChanged;
  final List<bool> hasData;
  @override
  Widget build(BuildContext context) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(children: [
          for (var i = 0; i < 12; i++)
            Padding(
              padding: const EdgeInsets.only(right: 6),
              child: ChoiceChip(
                label: Text(kpiMonths[i]),
                selected: value == i + 1,
                onSelected: (_) => onChanged(i + 1),
                avatar: i < hasData.length && hasData[i] && value != i + 1 ? const Icon(Icons.circle, size: 6, color: AppColors.brand600) : null,
                showCheckmark: false,
                visualDensity: VisualDensity.compact,
              ),
            ),
        ]),
      );
}

/// Small uppercase caption over a control.
class FieldCaption extends StatelessWidget {
  const FieldCaption(this.text, {super.key});
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 4),
        child: Text(text.toUpperCase(), style: TextStyle(fontSize: 11, letterSpacing: .6, color: Theme.of(context).colorScheme.onSurfaceVariant)),
      );
}

/// A value with its own unit (Qty / %).
class MeasureField extends StatelessWidget {
  const MeasureField({super.key, required this.label, required this.controller, required this.uom, required this.onUom, this.hint, this.required = false});
  final String label;
  final TextEditingController controller;
  final String uom;
  final ValueChanged<String> onUom;
  final String? hint;
  final bool required;
  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Expanded(
              child: TextField(
                controller: controller,
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                decoration: InputDecoration(labelText: required ? '$label *' : label, isDense: true),
              ),
            ),
            const SizedBox(width: 8),
            SegmentedButton<String>(
              segments: [for (final u in kpiUoms) ButtonSegment(value: u, label: Text(u))],
              selected: {uom},
              onSelectionChanged: (v) => onUom(v.first),
              showSelectedIcon: false,
              style: const ButtonStyle(visualDensity: VisualDensity.compact),
            ),
          ]),
          if (hint != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(hint!, style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant))),
        ],
      );
}

/// A "how this works" line the person can open.
class HowItWorks extends StatelessWidget {
  const HowItWorks({super.key, required this.items});
  final List<String> items;
  @override
  Widget build(BuildContext context) => Theme(
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          tilePadding: EdgeInsets.zero,
          dense: true,
          leading: const Icon(Icons.info_outline, size: 18),
          title: const Text('How this page works', style: TextStyle(fontSize: 13)),
          children: [
            for (var i = 0; i < items.length; i++)
              ListTile(dense: true, visualDensity: VisualDensity.compact, leading: Text('${i + 1}.'), title: Text(items[i], style: const TextStyle(fontSize: 13))),
          ],
        ),
      );
}

/// A small unit / direction chip ("%", "Nos.", "↓ lower", "auto").
class UnitChip extends StatelessWidget {
  const UnitChip(this.text, {super.key, this.tone});
  final String text;
  final Color? tone;
  @override
  Widget build(BuildContext context) {
    final c = tone ?? Theme.of(context).colorScheme.onSurfaceVariant;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(color: c.withValues(alpha: .12), borderRadius: BorderRadius.circular(6)),
      child: Text(text, style: TextStyle(fontSize: 11, color: c, fontWeight: FontWeight.w600)),
    );
  }
}

/// The soft background of a sheet cell for its month's status (null = none).
Color? statusTint(String? status) => switch (status) {
      'On track' => AppColors.ok.withValues(alpha: .12),
      'Near' => AppColors.warn.withValues(alpha: .16),
      'Behind' => AppColors.critical.withValues(alpha: .12),
      _ => null,
    };

/// The Date filter's calendar (client kpiBits.jsx DatePicker): the year with ‹ ›
/// and its twelve months. Month: tap one. Range: two cards — From and To, side
/// by side (stacked on a phone), each with the twelve months, picked in either
/// order (To can't go before From nor From after To) — then "Show …" applies.
/// Pops `(year, from, to)` — `to == from` for one month. A dot marks the shown
/// year's months that have figures ([hasData], 12 booleans for [year]).
class MonthCalendarDialog extends StatefulWidget {
  const MonthCalendarDialog({super.key, required this.year, required this.month, this.to = 0, required this.years, this.hasData = const []});
  final int year;
  final int month;
  /// The page's range end (> [month]), or 0 for one month.
  final int to;
  final List<int> years;
  final List<bool> hasData;
  @override
  State<MonthCalendarDialog> createState() => _MonthCalendarDialogState();
}

class _MonthCalendarDialogState extends State<MonthCalendarDialog> {
  late int _view = widget.year;
  late bool _range = _ranged;
  // Range: the From and To cards' months (null = not picked yet); a range
  // already on opens with its own months.
  late int? _from = _ranged ? widget.month : null;
  late int? _until = _ranged ? widget.to : null;

  bool get _ranged => widget.to > widget.month;
  bool get _both => _from != null && _until != null;

  void _apply() {
    if (!_both) return;
    Navigator.pop(context, (_view, _from!, _until!));
  }

  String get _applyLabel {
    if (!_both) return _from == null && _until == null ? 'Pick From and To' : (_from == null ? 'Pick the From month' : 'Pick the To month');
    return _from == _until ? 'Show ${kpiMonths[_from! - 1]} $_view' : 'Show ${kpiMonths[_from! - 1]} – ${kpiMonths[_until! - 1]} $_view';
  }

  // One month button. kind: 'm' (Month mode), 'from' or 'to' (the Range cards).
  Widget _month(String kind, int m, {bool picked = false, bool between = false, bool disabled = false, required VoidCallback onTap}) {
    final s = Theme.of(context).colorScheme;
    final now = DateTime.now();
    final isNow = _view == now.year && m == now.month;
    final dot = _view == widget.year && widget.hasData.length >= m && widget.hasData[m - 1];
    return Opacity(
      opacity: disabled ? .35 : 1,
      child: Material(
        color: picked ? AppColors.brand600 : between ? AppColors.brand600.withValues(alpha: .18) : s.surfaceContainerHighest.withValues(alpha: .6),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8), side: isNow && !picked ? const BorderSide(color: AppColors.brand600) : BorderSide.none),
        child: InkWell(
          key: ValueKey(kind == 'm' ? 'kpi/date/m$m' : 'kpi/date/$kind/m$m'),
          borderRadius: BorderRadius.circular(8),
          onTap: disabled ? null : onTap,
          child: Stack(children: [
            Center(child: Text(kpiMonths[m - 1], style: TextStyle(fontWeight: FontWeight.w600, color: picked ? Colors.white : null))),
            if (dot) Positioned(top: 5, right: 6, child: Container(width: 6, height: 6, decoration: BoxDecoration(shape: BoxShape.circle, color: picked ? Colors.white : AppColors.ok))),
          ]),
        ),
      ),
    );
  }

  Widget _grid(int columns, List<Widget> cells) => GridView.count(
        crossAxisCount: columns,
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        mainAxisSpacing: 6,
        crossAxisSpacing: 6,
        childAspectRatio: columns == 4 ? 1.9 : 2.1,
        children: cells,
      );

  // A From / To card: its caption, the month picked (or "Pick a month") and the months.
  Widget _card(String kind, String caption, int? value, int columns, List<Widget> cells) {
    final s = Theme.of(context).colorScheme;
    return Container(
      key: ValueKey('kpi/date/$kind/card'),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(color: s.surfaceContainerHighest.withValues(alpha: .25), border: Border.all(color: s.outlineVariant), borderRadius: BorderRadius.circular(10)),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          Text(caption, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: .8, color: s.onSurfaceVariant)),
          const Spacer(),
          Text(value == null ? 'Pick a month' : '${kpiMonths[value - 1]} $_view', key: ValueKey('kpi/date/$kind'), style: TextStyle(fontSize: 14, fontWeight: value == null ? FontWeight.w500 : FontWeight.w700, color: value == null ? s.outline : null)),
        ]),
        const SizedBox(height: 8),
        _grid(columns, cells),
      ]),
    );
  }

  Widget _rangeBody(BoxConstraints c, DateTime now) {
    final wide = c.maxWidth >= 480;
    final cols = wide ? 3 : 4;
    final from = _card('from', 'FROM', _from, cols, [
      for (var m = 1; m <= 12; m++) _month('from', m, picked: m == _from, between: _both && m > _from! && m <= _until!, disabled: _until != null && m > _until!, onTap: () => setState(() => _from = m)),
    ]);
    final to = _card('to', 'TO', _until, cols, [
      for (var m = 1; m <= 12; m++) _month('to', m, picked: m == _until, between: _both && m >= _from! && m < _until!, disabled: _from != null && m < _from!, onTap: () => setState(() => _until = m)),
    ]);
    final quick = Wrap(alignment: wide ? WrapAlignment.start : WrapAlignment.center, children: [
      TextButton(onPressed: () => Navigator.pop(context, (now.year, 1, now.month)), child: Text(now.month > 1 ? 'Year so far (Jan – ${kpiMonths[now.month - 1]})' : 'This month')),
      TextButton(key: const ValueKey('kpi/date/all'), onPressed: () => Navigator.pop(context, (_view, 1, 12)), child: const Text('All 12 months')),
    ]);
    final apply = FilledButton(key: const ValueKey('kpi/date/apply'), onPressed: _both ? _apply : null, child: Text(_applyLabel));
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (wide)
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: from), const SizedBox(width: 10), Expanded(child: to)])
      else ...[from, const SizedBox(height: 10), to],
      const SizedBox(height: 8),
      if (wide) Row(children: [Expanded(child: quick), apply]) else ...[quick, apply],
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final lo = [...widget.years, widget.year].reduce((a, b) => a < b ? a : b);
    final hi = [...widget.years, widget.year].reduce((a, b) => a > b ? a : b);
    final now = DateTime.now();
    return Dialog(
      insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: _range ? 580 : 320),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(14),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            SegmentedButton<bool>(
              key: const ValueKey('kpi/date/mode'),
              segments: const [ButtonSegment(value: false, label: Text('Month')), ButtonSegment(value: true, label: Text('Range'))],
              selected: {_range},
              showSelectedIcon: false,
              onSelectionChanged: (v) => setState(() => _range = v.first),
            ),
            const SizedBox(height: 6),
            Row(children: [
              IconButton(key: const ValueKey('kpi/date/prev'), onPressed: _view > lo ? () => setState(() => _view--) : null, icon: const Icon(Icons.chevron_left)),
              Expanded(child: Text('$_view', key: const ValueKey('kpi/date/year'), textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))),
              IconButton(key: const ValueKey('kpi/date/next'), onPressed: _view < hi ? () => setState(() => _view++) : null, icon: const Icon(Icons.chevron_right)),
            ]),
            if (_range)
              LayoutBuilder(builder: (context, c) => _rangeBody(c, now))
            else ...[
              _grid(3, [for (var m = 1; m <= 12; m++) _month('m', m, picked: _view == widget.year && m == widget.month, onTap: () => Navigator.pop(context, (_view, m, m)))]),
              const SizedBox(height: 6),
              TextButton(onPressed: () => Navigator.pop(context, (now.year, now.month, now.month)), child: const Text('This month')),
            ],
          ]),
        ),
      ),
    );
  }
}

/// A wide KPI table that scrolls sideways under its label columns (client
/// .kpi-sheet__label / .kpi-figs__label, the sticky columns): [lead] (the KPI
/// column) and [label] (the Objective column) stay at the left edge while
/// [body] (a column per month) scrolls. With [leadScrolls] (a phone) the lead
/// column scrolls away and only [label] stays. The sideways scrollbar shows
/// over the table as well as under it (client TopScrollbar). Every column must
/// have the same height.
class KpiFrozenColumns extends StatefulWidget {
  const KpiFrozenColumns({super.key, this.lead, this.leadWidth = 0, required this.label, required this.labelWidth, this.leadScrolls = false, required this.body});
  final Widget? lead;
  final double leadWidth;
  final Widget label;
  final double labelWidth;
  final bool leadScrolls;
  final List<Widget> body;
  @override
  State<KpiFrozenColumns> createState() => _KpiFrozenColumnsState();
}

class _KpiFrozenColumnsState extends State<KpiFrozenColumns> {
  final _scroll = ScrollController();

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  double get _x => _scroll.hasClients && _scroll.offset > 0 ? _scroll.offset : 0.0;

  // A column held at the left edge: moved right by as much as the table has scrolled.
  Widget _pinned(Widget child, double Function() dx) => AnimatedBuilder(animation: _scroll, child: child, builder: (_, c) => Transform.translate(offset: Offset(dx(), 0), child: c));

  @override
  Widget build(BuildContext context) {
    final w = widget;
    return Scrollbar(
      key: const ValueKey('kpi/frozen/topbar'),
      controller: _scroll,
      thumbVisibility: true,
      scrollbarOrientation: ScrollbarOrientation.top,
      child: Scrollbar(
        controller: _scroll,
        thumbVisibility: true,
        child: SingleChildScrollView(
          key: const ValueKey('kpi/frozen/scroll'),
          controller: _scroll,
          scrollDirection: Axis.horizontal,
          // Room for the two scrollbars, so neither sits on a row.
          padding: const EdgeInsets.symmetric(vertical: 10),
          child: Stack(children: [
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [SizedBox(width: w.leadWidth + w.labelWidth), ...w.body]),
            if (w.lead != null) Positioned(left: 0, top: 0, child: _pinned(w.lead!, () => w.leadScrolls ? 0 : _x)),
            Positioned(left: w.leadWidth, top: 0, child: _pinned(w.label, () => w.leadScrolls ? (_x > w.leadWidth ? _x - w.leadWidth : 0) : _x)),
          ]),
        ),
      ),
    );
  }
}
