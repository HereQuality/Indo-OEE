import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../../core/api/api_client.dart';
import '../../core/api/endpoints.dart';
import '../../core/utils/alerts.dart';

/// The KPI downloads — the very files the website's buttons get, made by the
/// server (server utils/kpiExport.js, GET /kpi/objectives/export):
///  * the Sheet's "Download Excel": [sheetParams]
///  * Figures by month's "Download Excel · lines shown" / "Download PDF": [figuresParams]
/// The file goes to the phone's share sheet (Save to Files, WhatsApp, Mail, …).
class KpiDownload {
  KpiDownload._();

  /// The department's sheet as Excel: a row per objective, a column per month.
  static Map<String, String> sheetParams({required int year, required String departmentId}) =>
      {'year': '$year', 'department': departmentId, 'kind': 'sheet'};

  /// The lines on the graph (in their order) as Excel or PDF, the Year figure
  /// as the Year switch says ('total' / 'avg').
  static Map<String, String> figuresParams({required int year, required List<String> ids, required String format, required String how}) =>
      {'year': '$year', 'kind': 'figures', 'format': format, 'ids': ids.join(','), 'how': how == 'avg' ? 'avg' : 'total'};

  /// Downloads the file. Returns its bytes and the server's file name.
  static Future<({Uint8List bytes, String filename})> file(Map<String, String> params) async {
    try {
      final res = await Api.dio.get<List<int>>(
        Endpoints.kpiObjectivesExport,
        queryParameters: params,
        options: Options(responseType: ResponseType.bytes),
      );
      final disposition = res.headers.value('content-disposition') ?? '';
      final m = RegExp(r'filename="([^"]+)"').firstMatch(disposition);
      final fallback = params['kind'] == 'sheet' ? 'KPI-${params['year']}.xlsx' : 'KPI-Graph-${params['year']}.${params['format'] ?? 'xlsx'}';
      return (bytes: Uint8List.fromList(res.data ?? const []), filename: m?.group(1) ?? fallback);
    } on DioException catch (e) {
      // An error body comes back as JSON even though a file was asked for.
      final data = e.response?.data;
      if (data is List<int>) {
        try {
          e.response!.data = await Api.dio.transformer.transformResponse(
            e.requestOptions..responseType = ResponseType.json,
            ResponseBody.fromBytes(data, e.response!.statusCode ?? 500, headers: {Headers.contentTypeHeader: ['application/json']}),
          );
        } catch (_) {/* not JSON */}
      }
      throw Api.fromDio(e);
    }
  }
}

/// Hands a downloaded KPI file to the system share sheet. Tests replace
/// [shareKpiFile] (no platform there).
typedef ShareKpiFile = Future<void> Function(Uint8List bytes, String filename, {Rect? origin});

ShareKpiFile shareKpiFile = shareKpiFileWithSystem;

Future<void> shareKpiFileWithSystem(Uint8List bytes, String filename, {Rect? origin}) async {
  final dir = await getTemporaryDirectory();
  final file = File('${dir.path}/$filename');
  await file.writeAsBytes(bytes, flush: true);
  final pdf = filename.toLowerCase().endsWith('.pdf');
  await SharePlus.instance.share(ShareParams(
    files: [XFile(file.path, mimeType: pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name: filename)],
    subject: filename,
    sharePositionOrigin: origin,
  ));
}

/// A download button with a text label (Excel green / PDF red, like the
/// website's): reads "Downloading…" while the file comes, then opens the
/// share sheet; a failure shows the server's message.
class KpiDownloadButton extends StatefulWidget {
  const KpiDownloadButton({super.key, required this.label, required this.params, this.pdf = false, this.enabled = true});
  final String label;
  /// The query for [KpiDownload.file], read when tapped.
  final Map<String, String> Function() params;
  final bool pdf;
  final bool enabled;

  @override
  State<KpiDownloadButton> createState() => _KpiDownloadButtonState();
}

class _KpiDownloadButtonState extends State<KpiDownloadButton> {
  bool _busy = false;

  Future<void> _go() async {
    setState(() => _busy = true);
    try {
      final r = await KpiDownload.file(widget.params());
      if (!mounted) return;
      final box = context.findRenderObject() as RenderBox?;
      final origin = box == null ? null : box.localToGlobal(Offset.zero) & box.size;
      await shareKpiFile(r.bytes, r.filename, origin: origin);
    } catch (e) {
      Alerts.error(e is ApiException ? e.message : (widget.pdf ? "Couldn't download the PDF" : "Couldn't download the Excel file"));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final color = widget.pdf ? (dark ? const Color(0xFFF87171) : const Color(0xFFDC2626)) : (dark ? const Color(0xFF4ADE80) : const Color(0xFF15803D));
    return OutlinedButton.icon(
      onPressed: widget.enabled && !_busy ? _go : null,
      style: OutlinedButton.styleFrom(
        visualDensity: VisualDensity.compact,
        foregroundColor: color,
        side: BorderSide(color: widget.enabled && !_busy ? color.withValues(alpha: .7) : Theme.of(context).disabledColor),
      ),
      icon: _busy
          ? SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: color))
          : Icon(widget.pdf ? Icons.picture_as_pdf_outlined : Icons.table_view_outlined, size: 18),
      label: Text(_busy ? 'Downloading…' : widget.label),
    );
  }
}
