import 'package:flutter_test/flutter_test.dart';
import 'package:indo/features/production/dashboard/data/process_page.dart';

/// Which data-entry page decides who sees a process — server/utils/processAccess.js `pageOf`.
void main() {
  String page(String name, [String menu = '']) => processPageOf(processName: name, dataEntryMenu: menu);

  test('a linked page wins (query and trailing slash dropped)', () {
    expect(page('RUBBER', '/hqepl/production/vmc-data-entry/?x=1'), '/hqepl/production/vmc-data-entry');
  });

  test('not linked yet: the name decides, like the web and the server', () {
    expect(page('CNC'), '/production/cnc-data-entry');
    expect(page('Spring for Pins'), '/production/spring-data-entry');
    expect(page('INJECTION MOULDING'), '/production/injection-moulding-data-entry');
    // BEFORE POWDER COATING also matches AFTER's pattern — it must win.
    expect(page('BEFORE POWDER COATING'), '/production/before-powder-coating-data-entry');
    expect(page('AFTER POWDER COATING'), '/production/powder-coating-data-entry');
    // Whole names: neither assembly sheet is taken for the other.
    expect(page('FINAL ASSEMBLY'), '/production/final-assembly-data-entry');
    expect(page('MODULAR FRAME ASSEMBLY'), '/production/modular-frame-assembly-data-entry');
    expect(page('MODULAR FRAME DRILLING'), '/production/modular-frame-drilling-data-entry');
    expect(page('Packing'), '');
  });
}
