// The KPI sheet's Excel download — a designed workbook anyone can read
// without the app:
//   1. Summary         a line per objective in plain words + tiles at the top
//   2. Month by month  the sheet grid, each figure tinted by how it did against target
//   3. How to read     what every column and colour means
// The numbers come from kpiReport() (kpiDashboard.js); this file only lays them out.
import indoMark from "../assets/indo-mark.png";
import { MONTHS } from "./kpi";
import { kpiReport } from "./kpiDashboard";

const NAVY = "FF1F2A4D";
const BRAND = "FF4F5BD5";
const LINE = "FFD6DCEC";
const MUTED = "FF6B7699";
const SOFT = "FFF4F6FC";
const LOOK = {
  "Target met": { fill: "FFE3F4E8", font: "FF1E7B3A" },
  "Close to target": { fill: "FFFFF2D1", font: "FF8A5A00" },
  "Below target": { fill: "FFFDE4E4", font: "FFB42318" },
};
const STATUS_LOOK = { "On track": LOOK["Target met"], Near: LOOK["Close to target"], Behind: LOOK["Below target"] };
const GREY = { fill: "FFF2F4F8", font: MUTED };

// Excel number format per MOU — the figure stays a real number (sums/filters still work).
const FORMAT = { Rs: '"₹" #,##0.00', "%": '0.00"%"', Qty: "#,##0", "Nos.": "#,##0", Days: '0.0" days"', Ratio: "0.00" };
const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin = { style: "thin", color: { argb: LINE } };
const box = { top: thin, left: thin, bottom: thin, right: thin };
const yesNo = (v) => (v === null || v === undefined ? null : v >= 1 ? "Yes" : "No");
const asCell = (v, unit) => (unit === "Yes/No" ? yesNo(v) : v);

// Title band shared by the sheets: logo, big title, a muted line under it.
const titleBand = (ws, wb, logoId, title, sub, width) => {
  ws.mergeCells(1, 2, 1, width);
  ws.mergeCells(2, 2, 2, width);
  ws.getRow(1).height = 30;
  ws.getRow(2).height = 18;
  const t = ws.getCell(1, 2);
  t.value = title;
  t.font = { bold: true, size: 18, color: { argb: NAVY } };
  t.alignment = { vertical: "middle" };
  const s = ws.getCell(2, 2);
  s.value = sub;
  s.font = { size: 10, color: { argb: MUTED } };
  if (logoId !== null) ws.addImage(logoId, { tl: { col: 0.15, row: 0.1 }, ext: { width: 40, height: 40 } });
};

const logoOf = async (wb) => {
  try {
    const buf = await (await fetch(indoMark)).arrayBuffer();
    return wb.addImage({ buffer: buf, extension: "png" });
  } catch {
    return null; // the report still downloads without the logo
  }
};

const headerRow = (row) => {
  row.height = 34;
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    c.fill = fill(NAVY);
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    c.border = box;
  });
};

export const downloadKpiExcel = async ({ objectives, year, department }) => {
  const ExcelJS = (await import("exceljs")).default;
  const name = department || "KPI";
  const report = kpiReport(objectives, year);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Indo OEE";
  wb.created = new Date();
  const logoId = await logoOf(wb);
  const when = new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const sub = `Department: ${name}    ·    Year: ${year}    ·    Downloaded: ${when}`;

  // ---------- 1. Summary ----------
  const sum = wb.addWorksheet("Summary", { views: [{ state: "frozen", ySplit: 7, showGridLines: false }], properties: { tabColor: { argb: BRAND } } });
  const cols = [
    ["#", 5], ["KPI / Objective", 42], ["Measured in", 11], ["Good when", 15], ["Target", 13], ["Target is for", 13],
    ["This year so far", 16], ["How the year is counted", 22], ["Target achieved", 13], ["Result", 17],
    ["Months filled", 12], ["Best month", 16], ["Weakest month", 16], ["Latest month", 16],
  ];
  sum.columns = cols.map(([, width]) => ({ width }));
  titleBand(sum, wb, logoId, `KPI Report  ·  ${name}  ·  ${year}`, sub, cols.length);

  // Tiles: how many objectives in each result.
  const tiles = [
    ["Objectives", report.counts.total, { fill: SOFT, font: NAVY }],
    ["Target met", report.counts.met, LOOK["Target met"]],
    ["Close to target", report.counts.close, LOOK["Close to target"]],
    ["Below target", report.counts.below, LOOK["Below target"]],
    ["No target set", report.counts.noTarget, GREY],
    ["No figures yet", report.counts.noFigures, GREY],
  ];
  sum.getRow(4).height = 16;
  sum.getRow(5).height = 28;
  tiles.forEach(([label, n, look], i) => {
    const c0 = 2 + i * 2;
    const c1 = Math.min(c0 + 1, cols.length);
    sum.mergeCells(4, c0, 4, c1);
    sum.mergeCells(5, c0, 5, c1);
    const l = sum.getCell(4, c0);
    l.value = label.toUpperCase();
    l.font = { bold: true, size: 8, color: { argb: look.font } };
    const v = sum.getCell(5, c0);
    v.value = n;
    v.font = { bold: true, size: 18, color: { argb: look.font } };
    [l, v].forEach((c) => {
      c.fill = fill(look.fill);
      c.alignment = { horizontal: "center", vertical: "middle" };
    });
  });

  const head = sum.getRow(7);
  head.values = cols.map(([h]) => h);
  headerRow(head);
  sum.autoFilter = { from: { row: 7, column: 1 }, to: { row: 7, column: cols.length } };

  report.lines.forEach((l, i) => {
    const row = sum.getRow(8 + i);
    row.values = [l.no, l.sub ? `${l.kpi}\n${l.sub}` : l.kpi, l.unit, l.goodWhen, asCell(l.target, l.unit), l.targetFor, asCell(l.year, l.unit), l.yearHow, l.achieved === null ? null : l.achieved / 100, l.result, l.monthsFilled, l.best, l.worst, l.latest];
    row.height = l.sub ? 32 : 20;
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.border = box;
      c.font = { size: 10, color: { argb: NAVY } };
      c.alignment = { vertical: "middle", horizontal: col === 2 ? "left" : "center", wrapText: col === 2 };
      if (i % 2 === 1) c.fill = fill("FFFAFBFE");
    });
    if (FORMAT[l.unit]) {
      row.getCell(5).numFmt = FORMAT[l.unit];
      row.getCell(7).numFmt = FORMAT[l.unit];
    }
    row.getCell(9).numFmt = "0.0%";
    const look = LOOK[l.result] || GREY;
    const res = row.getCell(10);
    res.fill = fill(look.fill);
    res.font = { bold: true, size: 10, color: { argb: look.font } };
    row.getCell(2).font = { bold: true, size: 10, color: { argb: NAVY } };
    [6, 8].forEach((c) => (row.getCell(c).font = { size: 9, color: { argb: MUTED } }));
  });
  if (!report.lines.length) sum.getCell(8, 2).value = "No objectives in this department yet.";

  // ---------- 2. Month by month ----------
  const n = report.lines.length;
  const grid = wb.addWorksheet("Month by month", { views: [{ state: "frozen", xSplit: 1, ySplit: 5, showGridLines: false }] });
  grid.columns = [{ width: 16 }, ...report.lines.map(() => ({ width: 18 }))];
  titleBand(grid, wb, logoId, `Month by month  ·  ${name}  ·  ${year}`, "Each box is that month's figure. Colour = how the month did against its monthly target (green met · amber close · red below). Blank = not filled.", Math.max(n + 1, 6));
  const gh = grid.getRow(4);
  gh.values = ["Month", ...report.lines.map((l) => l.kpi)];
  headerRow(gh);
  gh.height = 48;
  const gs = grid.getRow(5);
  gs.values = ["Measured in", ...report.lines.map((l) => `${l.unit} · ${l.goodWhen.startsWith("Lower") ? "lower = better" : "higher = better"}`)];
  gs.eachCell((c) => {
    c.font = { size: 9, color: { argb: MUTED }, italic: true };
    c.fill = fill(SOFT);
    c.alignment = { horizontal: "center", vertical: "middle" };
    c.border = box;
  });
  MONTHS.forEach((m, mi) => {
    const row = grid.getRow(6 + mi);
    row.values = [`${m} ${year}`, ...report.lines.map((l) => asCell(l.months[mi].v, l.unit))];
    row.height = 18;
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.border = box;
      c.alignment = { horizontal: "center", vertical: "middle" };
      c.font = { size: 10, color: { argb: NAVY }, bold: col === 1 };
      if (col === 1) { c.fill = fill(SOFT); return; }
      const l = report.lines[col - 2];
      if (!l) return;
      if (FORMAT[l.unit]) c.numFmt = FORMAT[l.unit];
      const look = STATUS_LOOK[l.months[mi].status];
      if (look) { c.fill = fill(look.fill); c.font = { size: 10, color: { argb: look.font }, bold: true }; }
    });
  });
  const foot = [
    ["This year so far", (l) => asCell(l.year, l.unit), (l) => FORMAT[l.unit]],
    ["How it's counted", (l) => (l.yearHow.startsWith("Average") ? "Average" : "Total"), null],
    ["Target", (l) => (l.target === null ? "No target" : asCell(l.target, l.unit)), (l) => (l.target === null ? null : FORMAT[l.unit])],
    ["Target is for", (l) => l.targetFor || "—", null],
    ["Target achieved", (l) => (l.achieved === null ? "—" : l.achieved / 100), (l) => (l.achieved === null ? null : "0.0%")],
    ["Result", (l) => l.result, null],
  ];
  foot.forEach(([label, val, fmt], fi) => {
    const row = grid.getRow(19 + fi);
    row.values = [label, ...report.lines.map(val)];
    row.height = 19;
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.border = { ...box, ...(fi === 0 ? { top: { style: "medium", color: { argb: NAVY } } } : {}) };
      c.alignment = { horizontal: "center", vertical: "middle" };
      c.font = { size: 10, bold: col === 1 || fi === 0, color: { argb: NAVY } };
      c.fill = fill(col === 1 ? SOFT : "FFFFFFFF");
      const l = report.lines[col - 2];
      if (!l) return;
      const f = fmt && fmt(l);
      if (f) c.numFmt = f;
      if (fi === 5) {
        const look = LOOK[l.result] || GREY;
        c.fill = fill(look.fill);
        c.font = { size: 10, bold: true, color: { argb: look.font } };
      }
    });
  });

  // ---------- 3. How to read ----------
  const help = wb.addWorksheet("How to read", { views: [{ showGridLines: false }] });
  help.columns = [{ width: 4 }, { width: 26 }, { width: 90 }];
  titleBand(help, wb, logoId, "How to read this report", "Short meaning of every column and colour.", 3);
  const notes = [
    ["Measured in (MOU)", "The unit of the objective: Rs (₹ amount), % (0–100), Qty / Nos. (count), Days, Ratio, or Yes/No."],
    ["Good when", "Higher is better — a bigger figure is good (e.g. Sales). Lower is better — a smaller figure is good (e.g. No. of NCs)."],
    ["Target / Target is for", "The goal set for the objective. \"Every month\" = each month is compared with it. \"Whole year\" = the year's figure is compared with it."],
    ["This year so far", "Rs, Qty and Nos. are added up (total of filled months). %, Ratio, Days and Yes/No are averaged (average of filled months)."],
    ["Target achieved", "Monthly target: the average of each month's achievement. Yearly target: this year so far ÷ target. Over 100% = better than target."],
    ["Result", "Target met = 100% or more · Close to target = 80–99% · Below target = under 80% · No target set = nothing to compare with · No figures yet = no month filled."],
    ["Colours (Month by month)", "Green = month met its target · Amber = close (80–99%) · Red = below (under 80%) · No colour = no target or not filled."],
    ["Best / Weakest month", "The month with the best and the weakest figure, the right way round for \"Good when\". Needs at least 2 filled months."],
    ["Blank boxes", "The month has not been filled on the KPI page yet."],
  ];
  notes.forEach(([k, v], i) => {
    const row = help.getRow(4 + i);
    row.values = ["", k, v];
    row.height = 32;
    const a = row.getCell(2);
    a.font = { bold: true, size: 10, color: { argb: NAVY } };
    a.fill = fill(SOFT);
    const b = row.getCell(3);
    b.font = { size: 10, color: { argb: NAVY } };
    b.alignment = { wrapText: true, vertical: "middle" };
    a.alignment = { vertical: "middle" };
    [a, b].forEach((c) => (c.border = box));
  });

  [sum, grid, help].forEach((ws) => {
    ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  });

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `KPI-${year}-${name}.xlsx`.replace(/\s+/g, "-");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
