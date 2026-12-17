"use strict";
/**
 * utils/kpiExport.js — the KPI downloads, built here so the website and the
 * app get the very same files (GET /kpi/objectives/export):
 *
 *   sheetWorkbook    KPI › Sheet "Download Excel": a designed workbook anyone can
 *                    read without the app —
 *                      1. Summary         a line per objective in plain words + tiles at the top
 *                      2. Month by month  the sheet as on screen: objectives down the left (under
 *                                         their KPI), months across the top, each figure tinted by
 *                                         how it did against target, then Average and the year
 *                      3. How to read     what every column and colour means
 *   figuresWorkbook  KPI graph "Download Excel · lines shown": a row per line on the
 *                    graph, a column per month, the Year total / average last
 *   figuresPdf       KPI graph "Download PDF": the bar chart and that same table
 *
 * The figures are worked out exactly as the screen does (client/src/utils/kpi.js
 * and kpiDashboard.js) from the objectives GET /kpi/objectives sends (each with
 * its 12 `months`, utils/kpiMonths.js).
 */
const fs = require("node:fs");
const path = require("node:path");
const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// The graph's bar colours, in order (client utils/kpi.js LINE_COLORS).
const LINE_COLORS = ["#2563eb", "#16a34a", "#dc2626", "#d97706", "#7c3aed", "#0891b2", "#be185d", "#4d7c0f", "#b45309", "#1d4ed8"];
const ASSETS = path.resolve(__dirname, "../assets");
const MARK = path.join(ASSETS, "indo-mark.png"); // the square mark beside the Excel titles
const LOGO = path.join(ASSETS, "indo-logo.png"); // the wide logo at the PDF's top right (448 × 110 px)
const FONT = path.join(ASSETS, "fonts/Roboto-Regular.ttf"); // Roboto has the ₹ sign; Helvetica doesn't
const FONT_BOLD = path.join(ASSETS, "fonts/Roboto-Bold.ttf");

// ── The figures, as the screen shows them ────────────────────────────────

const qtyFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const isNum = (n) => n !== null && n !== undefined && n !== "" && Number.isFinite(Number(n));
const fmtQty = (n) => (isNum(n) ? qtyFmt.format(Number(n)) : "—");
const fmtPct = (n) => (isNum(n) ? `${Number(n).toFixed(1)}%` : "—");
// A figure in its unit: "85.0%", "₹ 60,000", "1.25", "Yes", "12".
const fmtValue = (n, unit) => {
  if (!isNum(n)) return "—";
  const v = Number(n);
  if (unit === "%") return fmtPct(v);
  if (unit === "Rs") return `₹ ${qtyFmt.format(v)}`;
  if (unit === "Ratio") return v.toFixed(2);
  if (unit === "Yes/No") return v >= 1 ? "Yes" : "No";
  return qtyFmt.format(v);
};
const unitOf = (o) => (o?.source === "manual" ? o.unit || "Nos." : o?.okQtyUom === "%" ? "%" : "Qty");
const unitLabel = (unit) => (unit === "Rs" ? "₹" : unit || "");
// The KPI first ("Attendance Accuracy"), the objective under it; an older objective with no KPI shows its objective alone.
const kpiTitle = (o) => String(o?.kpi || "").trim() || o?.objective || "";
const kpiSub = (o) => {
  const kpi = String(o?.kpi || "").trim();
  const obj = String(o?.objective || "").trim();
  return kpi && obj && kpi.toLowerCase() !== obj.toLowerCase() ? obj : "";
};
// Objectives under their KPI, in the order each KPI first appears; no KPI = a group of its own (kpi "").
const kpiGroups = (objectives) => {
  const order = [];
  const byKey = new Map();
  (objectives || []).forEach((o) => {
    const kpi = String(o?.kpi || "").trim();
    const key = kpi ? `k:${kpi.toLowerCase()}` : `o:${o?._id ?? order.length}`;
    if (!byKey.has(key)) { byKey.set(key, { kpi, objectives: [] }); order.push(key); }
    byKey.get(key).objectives.push(o);
  });
  return order.map((k) => byKey.get(k));
};
// A month's figure as the Sheet shows it (an entries objective in % shows its Quality %). null = none.
const figureOf = (o, m) => {
  if (!m || m.value === null || m.value === undefined) return null;
  const v = o?.source !== "manual" && o?.okQtyUom === "%" ? m.qualityPct : m.value;
  return v === null || v === undefined ? null : v;
};
const yearHow = (o) => (o?.source !== "manual" ? "Total from the entries" : o?.rollup === "avg" ? "Average of filled months" : "Total of filled months");
const yearFigure = (o) => {
  const v = o?.source !== "manual" && o?.okQtyUom === "%" ? o.yearQualityPct : o?.yearValue;
  return v === null || v === undefined ? null : v;
};
// The Total or the Average of the filled months' figures (the graph's Year button, the sheet's Average).
const yearBy = (o, how = "total") => {
  const vals = (o?.months || []).map((m) => figureOf(o, m)).filter(isNum).map(Number);
  if (!vals.length) return null;
  const total = vals.reduce((a, b) => a + b, 0);
  return how === "avg" ? total / vals.length : total;
};
// Its text: Yes/No reads as a count of Yes (Total) or the share of Yes (Avg).
const yearByText = (o, how = "total") => {
  const v = yearBy(o, how);
  if (v === null) return "—";
  if (unitOf(o) === "Yes/No") return how === "avg" ? `${fmtValue(v * 100, "%")} Yes` : `${v} Yes`;
  return fmtValue(v, unitOf(o));
};
// "Stores · PO Compliance (%)" — a line's name on the graph.
const lineName = (o) => {
  const unit = unitLabel(unitOf(o));
  return `${o?.department?.departmentName ? `${o.department.departmentName} · ` : ""}${kpiTitle(o)}${unit ? ` (${unit})` : ""}`;
};

const RESULT_WORDS = { "On track": "Target met", Near: "Close to target", Behind: "Below target" };

// Everything the sheet workbook shows, worked out once: a line per objective in plain words.
const kpiReport = (objectives) => {
  const lines = (objectives || []).map((o, idx) => {
    const unit = unitOf(o);
    const down = o.source === "manual" && o.direction === "down";
    const figures = MONTHS.map((_, i) => figureOf(o, o.months?.[i]));
    const filled = figures.map((v, i) => ({ v, i })).filter((x) => x.v !== null);
    const hasTarget = !(o.target?.value === null || o.target?.value === undefined || o.target?.value === "");
    const pick = (better) => (filled.length < 2 || unit === "Yes/No" ? null : filled.reduce((a, b) => (better(b.v, a.v) ? b : a)));
    const best = pick((a, b) => (down ? a < b : a > b));
    const worst = pick((a, b) => (down ? a > b : a < b));
    const latest = filled.length ? filled[filled.length - 1] : null;
    const result = !hasTarget ? "No target set" : o.yearPct === null || o.yearPct === undefined ? "No figures yet" : RESULT_WORDS[o.yearStatus] || "No figures yet";
    return {
      no: idx + 1,
      objective: o.objective,
      kpi: kpiTitle(o),
      sub: kpiSub(o),
      unit,
      goodWhen: down ? "Lower is better" : "Higher is better",
      target: hasTarget ? Number(o.target.value) : null,
      targetFor: hasTarget ? (o.targetPeriod === "Yearly" ? "Whole year" : "Every month") : "",
      year: yearFigure(o),
      yearHow: yearHow(o),
      achieved: o.yearPct === null || o.yearPct === undefined ? null : Number(Number(o.yearPct).toFixed(1)),
      result,
      status: hasTarget ? o.yearStatus || null : null,
      monthsFilled: `${filled.length} of 12`,
      best: best ? `${MONTHS[best.i]}: ${fmtValue(best.v, unit)}` : "",
      worst: worst ? `${MONTHS[worst.i]}: ${fmtValue(worst.v, unit)}` : "",
      latest: latest ? `${MONTHS[latest.i]}: ${fmtValue(latest.v, unit)}` : "",
      months: figures.map((v, i) => ({ v, status: v === null ? null : o.months?.[i]?.status || null })),
    };
  });
  const count = (r) => lines.filter((l) => l.result === r).length;
  return {
    lines,
    counts: { total: lines.length, met: count("Target met"), close: count("Close to target"), below: count("Below target"), noTarget: count("No target set"), noFigures: lines.filter((l) => l.monthsFilled === "0 of 12").length },
  };
};

// ── File names ───────────────────────────────────────────────────────────

// KPI-2026-Accounts.xlsx (the sheet) / KPI-Graph-2026-Accounts.pdf (the graph).
const fileName = ({ kind, format, year, department }) => {
  const stem = kind === "sheet" ? `KPI-${year}-${department || "KPI"}` : `KPI-Graph-${year}${department ? `-${department}` : ""}`;
  return `${stem}.${format}`.replace(/\s+/g, "-");
};
// The Content-Disposition value: an ASCII name for old readers plus the exact UTF-8 one.
const disposition = (name) => {
  const ascii = name.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
};

const downloadedAt = (now) =>
  now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// ── The sheet workbook ───────────────────────────────────────────────────

const NAVY = "FF1F2A4D";
const BRAND = "FF4F5BD5";
const LINE = "FFD6DCEC";
const MUTED = "FF6B7699";
const SOFT = "FFF4F6FC";
const AVG_FILL = "FFEEF2FB"; // the screen's Average column
const GROUP_END = "FF8796C4"; // the screen's line under a KPI's last objective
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
const titleBand = (ws, logoId, title, sub, width) => {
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

const logoOf = (wb) => {
  try {
    return wb.addImage({ buffer: fs.readFileSync(MARK), extension: "png" });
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

// About how many lines a text takes in a column `chars` wide (a row's height follows it).
const linesFor = (text, chars) => Math.max(1, Math.ceil(String(text || "").length / chars));

/**
 * @param {object} args { objectives, year, department (its name), now }
 * @returns {Promise<Buffer>} the .xlsx file
 */
const sheetWorkbook = async ({ objectives = [], year, department, now = new Date() }) => {
  const name = department || "KPI";
  const report = kpiReport(objectives);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Indo OEE";
  wb.created = now;
  const logoId = logoOf(wb);
  const sub = `Department: ${name}    ·    Year: ${year}    ·    Downloaded: ${downloadedAt(now)}`;

  // ---------- 1. Summary ----------
  const sum = wb.addWorksheet("Summary", { views: [{ state: "frozen", ySplit: 7, showGridLines: false }], properties: { tabColor: { argb: BRAND } } });
  const cols = [
    ["#", 5], ["KPI / Objective", 42], ["Measured in", 11], ["Good when", 15], ["Target", 13], ["Target is for", 13],
    ["This year so far", 16], ["How the year is counted", 22], ["Target achieved", 13], ["Result", 17],
    ["Months filled", 12], ["Best month", 16], ["Weakest month", 16], ["Latest month", 16],
  ];
  sum.columns = cols.map(([, width]) => ({ width }));
  titleBand(sum, logoId, `KPI Report  ·  ${name}  ·  ${year}`, sub, cols.length);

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

  // ---------- 2. Month by month — like the sheet on screen ----------
  // KPI (when any objective has one, merged down its objectives) | Objective |
  // Measured in | Jan - 2026 … Dec - 2026 | Average | the year's figures.
  const groups = kpiGroups(objectives);
  const banded = groups.some((g) => g.kpi);
  const lineOf = new Map(objectives.map((o, i) => [o, report.lines[i]]));
  const lead = banded ? [["KPI", 22]] : [];
  const gcols = [
    ...lead, ["Objective", 40], ["Measured in", 16],
    ...MONTHS.map((m) => [`${m} - ${year}`, 12]),
    ["Average", 13], ["This year so far", 15], ["How it's counted", 11], ["Target", 13], ["Target is for", 13], ["Target achieved", 12], ["Result", 16],
  ];
  const OBJ = lead.length + 1; // the Objective column
  const JAN = OBJ + 2;
  const AVG = JAN + 12;
  const RESULT = gcols.length;
  const grid = wb.addWorksheet("Month by month", { views: [{ state: "frozen", xSplit: OBJ, ySplit: 4, showGridLines: false }] });
  grid.columns = gcols.map(([, width]) => ({ width }));
  titleBand(grid, logoId, `Month by month  ·  ${name}  ·  ${year}`, "A row per objective, a column per month. Colour = how the month did against its monthly target (green met · amber close · red below). Blank = not filled.", gcols.length);
  const gh = grid.getRow(4);
  gh.values = gcols.map(([h]) => h);
  headerRow(gh);
  gh.getCell(AVG).border = { ...box, left: { style: "medium", color: { argb: NAVY } } };
  gh.getCell(AVG - 1).border = { ...box, right: { style: "medium", color: { argb: NAVY } } };

  let r = 5;
  groups.forEach((g) => {
    const start = r;
    g.objectives.forEach((o, j) => {
      const l = lineOf.get(o);
      const avg = yearBy(o, "avg");
      const row = grid.getRow(r);
      const objective = banded && String(o.kpi || "").trim() ? o.objective : kpiTitle(o); // as the screen names it
      row.values = [
        ...(banded ? [j === 0 ? g.kpi || "—" : null] : []),
        objective,
        `${l.unit} · ${l.goodWhen.startsWith("Lower") ? "lower = better" : "higher = better"}`,
        ...l.months.map((m) => asCell(m.v, l.unit)),
        l.unit === "Yes/No" ? (avg === null ? null : yearByText(o, "avg")) : avg,
        asCell(l.year, l.unit),
        l.yearHow.startsWith("Average") ? "Average" : "Total",
        l.target === null ? "No target" : asCell(l.target, l.unit),
        l.targetFor || "—",
        l.achieved === null ? "—" : l.achieved / 100,
        l.result,
      ];
      row.height = Math.max(20, linesFor(objective, 36) * 14 + 6);
      for (let col = 1; col <= RESULT; col++) {
        const c = row.getCell(col);
        c.border = box;
        c.alignment = { horizontal: "center", vertical: "middle" };
        c.font = { size: 10, color: { argb: NAVY } };
        if (col < OBJ) {
          c.font = { size: 10, bold: true, color: { argb: NAVY } };
          c.fill = fill(SOFT);
          c.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
        } else if (col === OBJ) {
          c.font = { size: 10, bold: true, color: { argb: NAVY } };
          c.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
          c.border = { ...box, right: { style: "medium", color: { argb: NAVY } } };
        } else if (col === OBJ + 1) {
          c.font = { size: 9, italic: true, color: { argb: MUTED } };
          c.fill = fill(SOFT);
          c.border = { ...box, left: { style: "medium", color: { argb: NAVY } } }; // both sides of a firm line say so
        } else if (col < AVG) {
          const m = l.months[col - JAN];
          if (FORMAT[l.unit]) c.numFmt = FORMAT[l.unit];
          const look = STATUS_LOOK[m.status];
          if (look) { c.fill = fill(look.fill); c.font = { size: 10, color: { argb: look.font }, bold: true }; }
          if (col === AVG - 1) c.border = { ...box, right: { style: "medium", color: { argb: NAVY } } };
        } else if (col === AVG) {
          if (FORMAT[l.unit]) c.numFmt = FORMAT[l.unit];
          c.fill = fill(AVG_FILL);
          c.font = { size: 10, bold: true, color: { argb: NAVY } };
          c.border = { ...box, left: { style: "medium", color: { argb: NAVY } } };
        } else if (col === AVG + 1) {
          if (FORMAT[l.unit]) c.numFmt = FORMAT[l.unit];
          c.font = { size: 10, bold: true, color: { argb: NAVY } };
        } else if (col === AVG + 3) {
          if (l.target !== null && FORMAT[l.unit]) c.numFmt = FORMAT[l.unit];
        } else if (col === AVG + 2 || col === AVG + 4) {
          c.font = { size: 9, color: { argb: MUTED } };
        } else if (col === AVG + 5) {
          if (l.achieved !== null) c.numFmt = "0.0%";
        } else if (col === RESULT) {
          const look = LOOK[l.result] || GREY;
          c.fill = fill(look.fill);
          c.font = { size: 10, bold: true, color: { argb: look.font } };
        }
      }
      r++;
    });
    // The KPI box spans its objectives; a firmer line closes the group.
    if (banded && g.objectives.length > 1) grid.mergeCells(start, 1, r - 1, 1);
    if (banded) {
      const last = grid.getRow(r - 1);
      for (let col = 1; col <= RESULT; col++) {
        const c = last.getCell(col);
        c.border = { ...c.border, bottom: { style: "medium", color: { argb: GROUP_END } } };
      }
      // A long KPI name in a short group gets the room it needs.
      const need = linesFor(g.kpi, 20) * 14 + 6;
      let have = 0;
      for (let i = start; i < r; i++) have += grid.getRow(i).height || 20;
      if (need > have) last.height = (last.height || 20) + (need - have);
    }
  });
  if (!objectives.length) grid.getCell(5, OBJ).value = "No objectives in this department yet.";

  // ---------- 3. How to read ----------
  const help = wb.addWorksheet("How to read", { views: [{ showGridLines: false }] });
  help.columns = [{ width: 4 }, { width: 26 }, { width: 90 }];
  titleBand(help, logoId, "How to read this report", "Short meaning of every column and colour.", 3);
  const notes = [
    ["Measured in (MOU)", "The unit of the objective: Rs (₹ amount), % (0–100), Qty / Nos. (count), Days, Ratio, or Yes/No."],
    ["Good when", "Higher is better — a bigger figure is good (e.g. Sales). Lower is better — a smaller figure is good (e.g. No. of NCs)."],
    ["Target / Target is for", "The goal set for the objective. \"Every month\" = each month is compared with it. \"Whole year\" = the year's figure is compared with it."],
    ["Month by month", "Like the KPI sheet on screen: a row per objective (under its KPI), a column per month, then Average and the year's figures."],
    ["Average", "The average of the filled months — blank months are left out. Yes/No shows the share of Yes."],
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
  return Buffer.from(await wb.xlsx.writeBuffer());
};

// ── The graph's figures ──────────────────────────────────────────────────

const yearLabelOf = (how) => (how === "avg" ? "Year average" : "Year total");

/**
 * Figures by month as Excel: a row per line on the graph, a column per month, the Year figure last.
 * @param {object} args { objectives (the lines, in graph order), year, how: "total" | "avg" }
 * @returns {Promise<Buffer>}
 */
const figuresWorkbook = async ({ objectives = [], year, how = "total" }) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Indo OEE";
  const ws = wb.addWorksheet("By month", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
  const header = ["Objective", ...MONTHS.map((m) => `${m} ${year}`), yearLabelOf(how)];
  ws.addRow(header).font = { bold: true };
  objectives.forEach((o) => ws.addRow([lineName(o), ...MONTHS.map((_, i) => figureOf(o, o.months?.[i])), yearBy(o, how)]));
  const longest = objectives.reduce((n, o) => Math.max(n, lineName(o).length), "Objective".length);
  ws.columns = header.map((h, i) => ({ width: i === 0 ? Math.min(60, Math.max(20, longest + 2)) : Math.max(12, String(h).length + 2) }));
  return Buffer.from(await wb.xlsx.writeBuffer());
};

const PDF_INK = "#1e2a4a";
const PDF_MUTED = "#5b6b99";
const PDF_LINE = "#c9d1e4";
const PDF_HEAD = "#eef1f8";

// A round step for the chart's scale: 1, 2, 2.5 or 5 × 10ⁿ.
const niceStep = (raw) => {
  if (!(raw > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
};

/**
 * Figures by month as a PDF (A4 landscape): title, the lines' colour key, the
 * bar chart (a bar per line in every month, one scale), then the table — a
 * row per line, a column per month, the Year figure last.
 * @param {object} args { objectives (the lines, in graph order), year, department (its name), how, now }
 * @returns {Promise<Buffer>}
 */
const figuresPdf = ({ objectives = [], year, department, how = "total", now = new Date() }) =>
  new Promise((resolve, reject) => {
    const title = `KPI Graph — figures by month, ${year}${department ? ` · ${department}` : ""}`;
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30, bufferPages: true, info: { Title: title } });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      doc.registerFont("R", FONT);
      doc.registerFont("B", FONT_BOLD);
    } catch {
      doc.registerFont("R", "Helvetica");
      doc.registerFont("B", "Helvetica-Bold");
    }
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const bottom = () => doc.page.height - doc.page.margins.bottom - 14; // room for the footer
    const lines = objectives.map((o, i) => ({ o, name: lineName(o), unit: unitOf(o), color: LINE_COLORS[i % LINE_COLORS.length] }));
    const yearLabel = yearLabelOf(how);

    // ── header: title on the left, the logo on the right ──
    const logoH = 30;
    const logoW = Math.round((logoH * 448) / 110);
    try { doc.image(LOGO, left + width - logoW, doc.page.margins.top - 4, { height: logoH }); } catch { /* no logo, no problem */ }
    doc.font("B").fontSize(15).fillColor(PDF_INK).text(title, left, doc.page.margins.top, { width: width - logoW - 16 });
    doc.font("R").fontSize(9).fillColor(PDF_MUTED).text(`${lines.length} line${lines.length === 1 ? "" : "s"} · ${yearLabel} shown in the last column · Downloaded ${downloadedAt(now)}`, left, doc.y + 2, { width: width - logoW - 16 });
    doc.y = Math.max(doc.y, doc.page.margins.top + logoH) + 8;

    // ── colour key ──
    doc.font("R").fontSize(8);
    let kx = left;
    let ky = doc.y;
    lines.forEach((l) => {
      const w = 14 + doc.widthOfString(l.name) + 14;
      if (kx + w > left + width && kx > left) { kx = left; ky += 13; }
      doc.roundedRect(kx, ky + 3, 10, 4, 2).fill(l.color);
      doc.fillColor(PDF_INK).text(l.name, kx + 14, ky, { lineBreak: false });
      kx += w;
    });
    doc.y = ky + 18;

    // ── the bar chart ──
    const chartH = Math.min(220, Math.max(150, bottom() - doc.y - 120));
    const axisW = 46;
    const plotX = left + axisW;
    const plotW = width - axisW - 6;
    const plotTop = doc.y + 4;
    const plotBottom = plotTop + chartH - 16;
    const values = lines.flatMap((l) => MONTHS.map((_, i) => figureOf(l.o, l.o.months?.[i]))).filter(isNum).map(Number);
    const top = values.length ? Math.max(...values, 0) : 0;
    const step = niceStep((top > 0 ? top : 100) / 4); // no figure yet: keep a 0–100 scale, like the screen
    const max = Math.max(step, Math.ceil((top > 0 ? top : 100) / step) * step);
    const yOf = (v) => plotBottom - (Math.max(0, v) / max) * (plotBottom - plotTop);
    doc.font("R").fontSize(7);
    for (let t = 0; t <= max + step / 2; t += step) {
      const y = yOf(t);
      doc.moveTo(plotX, y).lineTo(plotX + plotW, y).dash(2, { space: 2 }).lineWidth(0.5).strokeColor("#e1e6f0").stroke().undash();
      doc.fillColor(PDF_MUTED).text(fmtQty(t), left, y - 3.5, { width: axisW - 6, align: "right", lineBreak: false });
    }
    doc.moveTo(plotX, plotBottom).lineTo(plotX + plotW, plotBottom).lineWidth(0.8).strokeColor("#9aa6c4").stroke();
    const groupW = plotW / 12;
    const gap = lines.length > 8 ? 0.75 : 1.5;
    const inner = groupW * 0.82;
    const barW = lines.length ? Math.min(13.5, Math.max(0.8, (inner - gap * (lines.length - 1)) / lines.length)) : 0;
    const used = lines.length * barW + Math.max(0, lines.length - 1) * gap;
    MONTHS.forEach((m, i) => {
      const gx = plotX + i * groupW;
      doc.fillColor(PDF_MUTED).font("R").fontSize(7.5).text(m, gx, plotBottom + 4, { width: groupW, align: "center", lineBreak: false });
      lines.forEach((l, k) => {
        const v = figureOf(l.o, l.o.months?.[i]);
        if (!isNum(v) || Number(v) <= 0) return;
        const x = gx + (groupW - used) / 2 + k * (barW + gap);
        const y = yOf(Number(v));
        const rad = Math.min(3, barW / 2, (plotBottom - y) / 2);
        doc.moveTo(x, plotBottom).lineTo(x, y + rad).quadraticCurveTo(x, y, x + rad, y).lineTo(x + barW - rad, y).quadraticCurveTo(x + barW, y, x + barW, y + rad).lineTo(x + barW, plotBottom).closePath().fill(l.color);
      });
    });
    if (!values.length) doc.fillColor(PDF_MUTED).font("R").fontSize(9).text("No figure yet for these lines.", plotX, (plotTop + plotBottom) / 2 - 5, { width: plotW, align: "center" });
    doc.y = plotBottom + 22;

    // ── the table: a row per line, a column per month, the Year figure last ──
    const nameW = 196;
    const colW = (width - nameW) / 13;
    const heads = [...MONTHS.map((m) => `${m} ${year}`), yearLabel];
    const cellFont = (text, w, font, size) => {
      let s = size;
      doc.font(font);
      while (s > 5.5 && doc.fontSize(s).widthOfString(text) > w - 6) s -= 0.25;
      return s;
    };
    const drawHead = () => {
      const y = doc.y;
      const h = 18;
      doc.rect(left, y, width, h).fill(PDF_HEAD);
      doc.font("B").fontSize(7.5).fillColor(PDF_INK).text("Objective", left + 6, y + 5, { width: nameW - 10, lineBreak: false });
      heads.forEach((t, i) => {
        const x = left + nameW + i * colW;
        doc.font("B").fontSize(cellFont(t, colW, "B", 7.5)).fillColor(PDF_INK).text(t, x + 2, y + 5, { width: colW - 4, align: "center", lineBreak: false });
      });
      doc.rect(left, y, width, h).lineWidth(0.6).strokeColor(PDF_LINE).stroke();
      doc.y = y + h;
    };
    if (doc.y + 18 + 20 > bottom()) doc.addPage();
    drawHead();
    lines.forEach((l) => {
      const meta = `${l.o.department?.departmentName ? `${l.o.department.departmentName} · ` : ""}${l.unit}`;
      doc.font("B").fontSize(7.5);
      const nameH = doc.heightOfString(kpiTitle(l.o), { width: nameW - 16 });
      const h = Math.max(20, nameH + 13);
      if (doc.y + h > bottom()) { doc.addPage(); drawHead(); }
      const y = doc.y;
      doc.rect(left + nameW + 12 * colW, y, colW, h).fill("#f2f4f8"); // the Year column
      doc.rect(left + 3, y + 4, 2.5, h - 8).fill(l.color);
      doc.font("B").fontSize(7.5).fillColor(PDF_INK).text(kpiTitle(l.o), left + 10, y + 3, { width: nameW - 16 });
      doc.font("R").fontSize(6.5).fillColor(PDF_MUTED).text(meta, left + 10, y + 3 + nameH, { width: nameW - 16, lineBreak: false });
      const cells = [...MONTHS.map((_, i) => {
        const v = figureOf(l.o, l.o.months?.[i]);
        return v === null ? "—" : fmtValue(v, l.unit);
      }), yearByText(l.o, how)];
      cells.forEach((t, i) => {
        const x = left + nameW + i * colW;
        const font = i === 12 ? "B" : "R";
        doc.font(font).fontSize(cellFont(t, colW, font, 7.5)).fillColor(t === "—" ? "#9aa3bd" : PDF_INK).text(t, x + 2, y + h / 2 - 3.5, { width: colW - 4, align: "center", lineBreak: false });
      });
      // grid lines
      doc.lineWidth(0.5).strokeColor(PDF_LINE);
      doc.rect(left, y, width, h).stroke();
      for (let i = 0; i <= 12; i++) {
        const x = left + nameW + i * colW;
        doc.moveTo(x, y).lineTo(x, y + h).lineWidth(i === 0 || i === 12 ? 1 : 0.5).strokeColor(i === 0 || i === 12 ? "#8796c4" : PDF_LINE).stroke();
      }
      doc.y = y + h;
    });

    // ── footer on every page ──
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      // Written inside the bottom margin, so lift the margin while writing (else pdfkit starts a new page).
      const keep = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const fy = doc.page.height - keep - 6;
      doc.font("R").fontSize(7).fillColor(PDF_MUTED).text(`Indo OEE · ${title}`, left, fy, { width: width / 2, lineBreak: false });
      doc.text(`Page ${i + 1} of ${range.count}`, left + width / 2, fy, { width: width / 2, align: "right", lineBreak: false });
      doc.page.margins.bottom = keep;
    }
    doc.end();
  });

module.exports = { MONTHS, LINE_COLORS, fmtValue, unitOf, kpiTitle, kpiSub, kpiGroups, figureOf, yearBy, yearByText, yearFigure, lineName, kpiReport, fileName, disposition, sheetWorkbook, figuresWorkbook, figuresPdf };
