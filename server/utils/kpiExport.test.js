// The KPI downloads (2026-12-17): one builder for the website and the app, and
// both tables read like the screen — objectives down the left, months across the top.
const test = require("node:test");
const assert = require("node:assert/strict");
const ExcelJS = require("exceljs");
const { kpiReport, yearBy, yearByText, lineName, fileName, disposition, sheetWorkbook, figuresWorkbook, figuresPdf } = require("./kpiExport");

const months = (vals, status = []) => vals.map((v, i) => ({ month: i + 1, value: v, status: status[i] || null }));
const blank = () => Array(12).fill(null);
const filled = (pairs) => { const a = blank(); Object.entries(pairs).forEach(([i, v]) => { a[Number(i)] = v; }); return a; };
const dept = { _id: "d1", departmentName: "Store" };
// Two objectives under one KPI, then one with no KPI.
const erp = { _id: "a", kpi: "ERP Compliance", objective: "To increase ERP use", department: dept, source: "manual", unit: "%", direction: "up", rollup: "avg", target: { value: 80 }, targetPeriod: "Monthly", yearValue: 70, yearPct: 87.5, yearStatus: "Near",
  months: months(filled({ 3: 60, 4: 70, 5: 80 }), { 3: "Behind", 4: "Near", 5: "On track" }) };
const erp2 = { _id: "b", kpi: "erp compliance ", objective: "To train the team on ERP", department: dept, source: "manual", unit: "Nos.", direction: "down", rollup: "sum", target: null, yearValue: 5, yearPct: null, months: months(filled({ 0: 2, 1: 3 })) };
const fivS = { _id: "c", kpi: "", objective: "5S score", department: dept, source: "manual", unit: "Yes/No", direction: "up", rollup: "avg", target: null, yearValue: 0.5, yearPct: null, months: months(filled({ 0: 1, 1: 0 })) };

const read = async (buf) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); return wb; };
const rowValues = (ws, r, n) => Array.from({ length: n }, (_, i) => { const v = ws.getRow(r).getCell(i + 1).value; return v === undefined ? null : v; });

test("kpiReport: plain words, best/weakest the right way round, counts", () => {
  const sales = { _id: "a", objective: "Sales", source: "manual", unit: "Rs", direction: "up", rollup: "sum", target: { value: 111, uom: "Rs" }, targetPeriod: "Monthly", yearValue: 377, yearPct: 169.8, yearStatus: "On track",
    months: months([null, null, null, null, null, null, null, null, null, 333, 44, null], { 9: "On track", 10: "Behind" }) };
  const ncs = { _id: "b", objective: "NCs", source: "manual", unit: "Nos.", direction: "down", rollup: "sum", target: null, yearValue: 142, yearPct: null, months: months([null, null, null, null, null, null, null, null, null, 55, 87, null]) };
  const empty = { _id: "c", objective: "5S", source: "manual", unit: "%", direction: "up", target: { value: 90 }, yearValue: null, yearPct: null, months: months(blank()) };
  const r = kpiReport([sales, ncs, empty]);
  const [a, b, c] = r.lines;
  assert.equal(a.result, "Target met");
  assert.equal(a.targetFor, "Every month");
  assert.equal(a.yearHow, "Total of filled months");
  assert.equal(a.best, "Oct: ₹ 333");
  assert.equal(a.worst, "Nov: ₹ 44");
  assert.equal(a.latest, "Nov: ₹ 44");
  assert.equal(a.months[10].status, "Behind");
  assert.equal(b.goodWhen, "Lower is better");
  assert.equal(b.best, "Oct: 55"); // fewer NCs is better
  assert.equal(b.result, "No target set");
  assert.equal(c.result, "No figures yet");
  assert.equal(c.monthsFilled, "0 of 12");
  assert.deepEqual(r.counts, { total: 3, met: 1, close: 0, below: 0, noTarget: 1, noFigures: 1 });
});

test("the Year figure: Total or Average of the filled months, Yes/No as a count / share of Yes", () => {
  assert.equal(yearBy(erp, "total"), 210);
  assert.equal(yearBy(erp, "avg"), 70);
  assert.equal(yearByText(erp, "avg"), "70.0%");
  assert.equal(yearByText(fivS, "avg"), "50.0% Yes");
  assert.equal(yearByText(fivS, "total"), "1 Yes");
  assert.equal(yearBy({ months: months(blank()) }, "avg"), null);
  // An entries objective in % reads its Quality %.
  const q = { source: "entries", okQtyUom: "%", months: [{ month: 1, value: 900, qualityPct: 90 }, { month: 2, value: 800, qualityPct: 80 }] };
  assert.equal(yearBy(q, "avg"), 85);
  assert.equal(lineName(erp), "Store · ERP Compliance (%)");
  assert.equal(lineName({ ...erp, unit: "Rs", department: null }), "ERP Compliance (₹)");
});

test("file names match the website's, and the header carries an ASCII and a UTF-8 name", () => {
  assert.equal(fileName({ kind: "sheet", format: "xlsx", year: 2026, department: "Sales & Marketing" }), "KPI-2026-Sales-&-Marketing.xlsx");
  assert.equal(fileName({ kind: "figures", format: "pdf", year: 2026, department: "Production (Casting)" }), "KPI-Graph-2026-Production-(Casting).pdf");
  assert.equal(fileName({ kind: "figures", format: "xlsx", year: 2026, department: "" }), "KPI-Graph-2026.xlsx");
  assert.equal(disposition("KPI-2026-Störe.xlsx"), "attachment; filename=\"KPI-2026-St_re.xlsx\"; filename*=UTF-8''KPI-2026-St%C3%B6re.xlsx");
});

test("sheet Excel: Month by month is the screen's sheet — KPI | Objective | months | Average | the year", async () => {
  const wb = await read(await sheetWorkbook({ objectives: [erp, erp2, fivS], year: 2026, department: "Store", now: new Date("2026-12-17T07:00:00Z") }));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ["Summary", "Month by month", "How to read"]);
  const ws = wb.getWorksheet("Month by month");
  const head = rowValues(ws, 4, 22);
  assert.deepEqual(head.slice(0, 4), ["KPI", "Objective", "Measured in", "Jan - 2026"]);
  assert.equal(head[14], "Dec - 2026");
  assert.deepEqual(head.slice(15), ["Average", "This year so far", "How it's counted", "Target", "Target is for", "Target achieved", "Result"]);
  // The KPI and Objective columns stay put while the months scroll.
  assert.equal(ws.views[0].xSplit, 2);
  assert.equal(ws.views[0].ySplit, 4);
  // A row per objective: the KPI merged down its objectives (case and spaces ignored), its objective beside it.
  assert.ok(ws.model.merges.includes("A5:A6"));
  const r5 = rowValues(ws, 5, 22);
  assert.deepEqual(r5.slice(0, 3), ["ERP Compliance", "To increase ERP use", "% · higher = better"]);
  assert.deepEqual(r5.slice(3, 15), [null, null, null, 60, 70, 80, null, null, null, null, null, null]);
  assert.equal(r5[15], 70); // the average of the filled months
  assert.deepEqual(r5.slice(16), [70, "Average", 80, "Every month", 0.875, "Close to target"]);
  // Each month tinted by how it did: Apr below (red), May close (amber), Jun met (green).
  assert.equal(ws.getRow(5).getCell(7).fill.fgColor.argb, "FFFDE4E4");
  assert.equal(ws.getRow(5).getCell(8).fill.fgColor.argb, "FFFFF2D1");
  assert.equal(ws.getRow(5).getCell(9).fill.fgColor.argb, "FFE3F4E8");
  const r6 = rowValues(ws, 6, 22);
  assert.equal(r6[1], "To train the team on ERP");
  assert.equal(r6[2], "Nos. · lower = better");
  assert.equal(r6[15], 2.5);
  assert.equal(r6[18], "No target");
  // No KPI: "—" in the KPI column, the objective's own name beside it; Yes/No reads as Yes / No.
  const r7 = rowValues(ws, 7, 22);
  assert.deepEqual(r7.slice(0, 2), ["—", "5S score"]);
  assert.deepEqual(r7.slice(3, 5), ["Yes", "No"]);
  assert.equal(r7[15], "50.0% Yes");
  // The Summary still has a line per objective.
  assert.equal(wb.getWorksheet("Summary").getRow(8).getCell(2).value, "ERP Compliance\nTo increase ERP use");
  assert.equal(wb.getWorksheet("Summary").getRow(10).getCell(2).value, "5S score");
});

test("sheet Excel: with no KPI anywhere there's no KPI column", async () => {
  const plain = [{ ...erp, kpi: "" }, { ...fivS }];
  const ws = (await read(await sheetWorkbook({ objectives: plain, year: 2026, department: "Store" }))).getWorksheet("Month by month");
  assert.deepEqual(rowValues(ws, 4, 3), ["Objective", "Measured in", "Jan - 2026"]);
  assert.equal(ws.views[0].xSplit, 1);
  assert.equal(ws.getRow(5).getCell(1).value, "To increase ERP use");
  assert.deepEqual(ws.model.merges.filter((m) => !/^B[12]:/.test(m)), []);
});

test("Figures by month Excel: a row per line on the graph, a column per month, the Year figure last", async () => {
  const ws = (await read(await figuresWorkbook({ objectives: [erp, fivS], year: 2026, how: "avg" }))).getWorksheet("By month");
  assert.deepEqual(rowValues(ws, 1, 14), ["Objective", "Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026", "Jun 2026", "Jul 2026", "Aug 2026", "Sep 2026", "Oct 2026", "Nov 2026", "Dec 2026", "Year average"]);
  assert.deepEqual(rowValues(ws, 2, 14), ["Store · ERP Compliance (%)", null, null, null, 60, 70, 80, null, null, null, null, null, null, 70]);
  assert.deepEqual(rowValues(ws, 3, 3), ["Store · 5S score (Yes/No)", 1, 0]);
  assert.equal(ws.views[0].xSplit, 1);
  const total = (await read(await figuresWorkbook({ objectives: [erp], year: 2026 }))).getWorksheet("By month");
  assert.equal(total.getRow(1).getCell(14).value, "Year total");
  assert.equal(total.getRow(2).getCell(14).value, 210);
});

test("Figures by month PDF: a real PDF, more pages when the lines don't fit on one", async () => {
  const one = await figuresPdf({ objectives: [erp, erp2, fivS], year: 2026, department: "Store", how: "total" });
  assert.equal(one.subarray(0, 5).toString(), "%PDF-");
  const pages = (buf) => (buf.toString("latin1").match(/\/Type \/Page\b(?!s)/g) || []).length;
  assert.equal(pages(one), 1);
  const many = Array.from({ length: 30 }, (_, i) => ({ ...erp, _id: `x${i}`, kpi: `KPI number ${i}` }));
  assert.ok(pages(await figuresPdf({ objectives: many, year: 2026, department: "Store", how: "avg" })) >= 2);
  // No figure at all still draws (an empty 0–100 chart).
  const empty = await figuresPdf({ objectives: [{ ...erp, months: months(blank()) }], year: 2026 });
  assert.equal(pages(empty), 1);
});
