/// The data-entry page a process belongs to: the one it is linked to in
/// Process Master, or — while it isn't linked yet — the page its name points
/// at. Who may see a process's dashboard follows View on that page.
///
/// Mirrors server/utils/processAccess.js `pageOf` (and the web's
/// client/src/utils/processAccess.js); keep the three in step, in this order —
/// BEFORE POWDER COATING before AFTER POWDER COATING's pattern, which it also
/// matches; FINAL ASSEMBLY / MODULAR FRAME … by their whole names.
library;

final List<(RegExp, String)> _pageByName = [
  (RegExp(r'\bcnc\b', caseSensitive: false), '/production/cnc-data-entry'),
  (RegExp(r'\bvmc\b', caseSensitive: false), '/production/vmc-data-entry'),
  (RegExp(r'\bspm\b', caseSensitive: false), '/production/spm-data-entry'),
  (RegExp(r'\brivet\b', caseSensitive: false), '/production/rivet-data-entry'),
  (RegExp(r'\bpress\b', caseSensitive: false), '/production/press-data-entry'),
  (RegExp(r'\bcontact\b', caseSensitive: false), '/production/contact-data-entry'),
  (RegExp(r'\btrobe\b', caseSensitive: false), '/production/trobe-data-entry'),
  (RegExp(r'\bspring\b', caseSensitive: false), '/production/spring-data-entry'),
  (RegExp(r'before\s*powder\s*coating', caseSensitive: false), '/production/before-powder-coating-data-entry'),
  (RegExp(r'powder\s*coating', caseSensitive: false), '/production/powder-coating-data-entry'),
  (RegExp(r'\brubber\b', caseSensitive: false), '/production/rubber-data-entry'),
  (RegExp(r'\bfinal\s*assembly\b', caseSensitive: false), '/production/final-assembly-data-entry'),
  (RegExp(r'\bprinting\b', caseSensitive: false), '/production/printing-data-entry'),
  (RegExp(r'\binjection\b', caseSensitive: false), '/production/injection-moulding-data-entry'),
  (RegExp(r'\bembossing\b', caseSensitive: false), '/production/embossing-data-entry'),
  (RegExp(r'\braw\s*casting\b', caseSensitive: false), '/production/raw-casting-data-entry'),
  (RegExp(r'\bmodular\s*frame\s*drilling\b', caseSensitive: false), '/production/modular-frame-drilling-data-entry'),
  (RegExp(r'\bmodular\s*frame\s*assembly\b', caseSensitive: false), '/production/modular-frame-assembly-data-entry'),
];

/// [dataEntryMenu] when set (query and trailing slash dropped), else the page
/// [processName] points at, else ''.
String processPageOf({required String processName, required String dataEntryMenu}) {
  final linked = dataEntryMenu.split('?').first.replaceAll(RegExp(r'/+$'), '');
  if (linked.isNotEmpty) return linked;
  for (final (re, page) in _pageByName) {
    if (re.hasMatch(processName)) return page;
  }
  return '';
}
