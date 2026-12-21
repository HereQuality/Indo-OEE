const ExcelJS = require("exceljs");
const { cellText, parseActive, norm, solid, COLORS } = require("./machineImport");

/**
 * utils/operatorImport.js
 * ────────────────────────
 * Operators' Excel upload, the same way as Machines' (utils/machineImport.js):
 * the template people fill, and reading a filled file back into rows. The
 * columns are the Add Operator form's fields: Operator Name (compulsory, red
 * with a *), Is Active, then one blue column per process: an operator may work
 * in any number of processes, as the form's process picker allows, so the
 * person puts Yes under each one. A second sheet explains the columns with
 * examples; a third lists the operators already in the software.
 *
 * The same name may belong to different people in different processes (the
 * list already has NITIN in CNC, VMC and PRESS), so a name is only a repeat
 * when it is already in the same process. Checking rows against the database
 * is the controller's job (controllers/machineOperator.controller.js).
 */

const MAX_ROWS = 500;
const NAME_MAX = 100;
const AMBER_LIGHT = "FFFEF3C7";
// The Operators page's process tags (badge bg-primary-subtle text-primary).
const BLUE = "FF1D4ED8";
const BLUE_LIGHT = "FFDBEAFE";
const FIRST_PROCESS_COL = 3;

const NAME = {
  header: "Operator Name *",
  hint: `Compulsory. Up to ${NAME_MAX} characters. The same name may be used again for a different person in another process (see the Existing operators sheet).`,
  tip: "Compulsory. Type the operator's name. It turns yellow when the name is already in the software: fine for a different person in another process, but don't add the same person again.",
};
const ACTIVE = {
  header: "Is Active",
  hint: "Yes or No. Blank means Yes.",
  tip: "Optional. Pick Yes or No. Leave blank for Yes.",
};
const PROCESS_HINT = "Put Yes under every process this operator works in: one, several or all. At least one is compulsory. The entry forms offer the operator only on those processes' machines.";

// 1 → A, 27 → AA: there is a column per process, so it can pass Z.
const letter = (n) => {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

/**
 * The template workbook as a Buffer. `processNames` (the active processes, in
 * the order the software lists them) become the blue Yes columns; `operators`
 * ([{ name, processes: [names], isActive }]) is listed on the Existing
 * operators sheet, and a name typed that is already there turns yellow.
 *
 * Excel guides the person while they type: a yellow tip on every cell, Yes /
 * No drop-downs, a Yes that turns blue like the page's process tags, a pop-up
 * refusal for a name over 100 characters, and red for a filled row with no
 * name or no process. The upload still checks everything again.
 */
const buildTemplate = async ({ processNames, operators = [] }) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Indo Electricals OEE";
  const ws = wb.addWorksheet("Operators", { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  const help = wb.addWorksheet("How to fill");
  const taken = wb.addWorksheet("Existing operators");
  const last = MAX_ROWS + 1;
  const P = letter(FIRST_PROCESS_COL);
  const PL = letter(FIRST_PROCESS_COL + processNames.length - 1);
  const hasProcesses = processNames.length > 0;

  ws.columns = [
    { header: NAME.header, width: 30 },
    { header: ACTIVE.header, width: 11 },
    ...processNames.map((n) => ({ header: n, width: 13 })),
  ];
  processNames.forEach((_, i) => { ws.getColumn(FIRST_PROCESS_COL + i).alignment = { horizontal: "center" }; });
  ws.getColumn(1).numFmt = "@";
  ws.getColumn(2).alignment = { horizontal: "center" };
  const head = ws.getRow(1);
  head.height = processNames.some((n) => n.length > 12) ? 48 : 30;
  const center = { vertical: "middle", horizontal: "center", wrapText: true };
  Object.assign(head.getCell(1), { font: { bold: true, color: { argb: "FFFFFFFF" } }, fill: solid(COLORS.RED), alignment: { vertical: "middle" }, note: NAME.hint });
  Object.assign(head.getCell(2), { font: { bold: true, color: { argb: "FF111827" } }, fill: solid(COLORS.GREY), alignment: center, note: ACTIVE.hint });
  processNames.forEach((n, i) => {
    Object.assign(head.getCell(FIRST_PROCESS_COL + i), { font: { bold: true, color: { argb: BLUE } }, fill: solid(BLUE_LIGHT), alignment: center, note: `${n}. ${PROCESS_HINT}` });
  });

  // ── How to fill: steps, what each column wants, two example rows.
  help.columns = [{ width: 30 }, { width: 11 }, ...processNames.map(() => ({ width: 13 }))];
  help.addRow(["Steps"]).font = { bold: true };
  [
    "1. Go to the Operators sheet. Fill one operator per row, starting on row 2.",
    "2. Type the Operator Name (red heading with *, compulsory). Is Active can be left blank for Yes.",
    "3. The blue headings are the processes. Put Yes under every process the operator works in: one, several or all (at least one). Each Yes turns blue; leave the rest blank.",
    "4. A name already in the software turns yellow. That's fine for a different person in another process; don't add the same person again (the Existing operators sheet lists who is there, and where).",
    "5. Save the file, then on the Operators page click Upload Excel and choose it. You see every row before anything is added.",
  ].forEach((t) => help.addRow([t]));
  help.addRow([]);
  help.addRow(["Column", "Compulsory?", "What to enter"]).font = { bold: true };
  help.addRow(["Operator Name", "Yes", NAME.hint]).eachCell((cell) => { cell.fill = solid(COLORS.RED_LIGHT); });
  help.addRow(["Is Active", "No", ACTIVE.hint]);
  help.addRow(["Process columns (blue)", "At least one", PROCESS_HINT]);
  if (hasProcesses) {
    help.addRow([]);
    help.addRow(["Examples (type yours on the Operators sheet)"]).font = { bold: true };
    const heads = help.addRow(["Operator Name", "Is Active", ...processNames]);
    heads.eachCell((cell, col) => {
      cell.font = { bold: true, color: { argb: col >= FIRST_PROCESS_COL ? BLUE : "FF111827" } };
      cell.alignment = center;
      if (col >= FIRST_PROCESS_COL) cell.fill = solid(BLUE_LIGHT);
    });
    heads.height = head.height;
    // One process, then several: the second ticks every third process, up to five.
    const several = processNames.map((_, i) => i).filter((i) => i % 3 === 0).slice(0, 5);
    [["RAMESH PATEL", "", [0]], ["SURESH KUMAR", "Yes", several]].forEach(([name, active, ticks]) => {
      const row = help.addRow([name, active, ...processNames.map((_, i) => (ticks.includes(i) ? "Yes" : ""))]);
      row.eachCell((cell, col) => {
        cell.alignment = { horizontal: col === 1 ? "left" : "center" };
        if (col >= FIRST_PROCESS_COL && cell.value === "Yes") Object.assign(cell, { fill: solid(BLUE_LIGHT), font: { bold: true, color: { argb: BLUE } } });
      });
    });
  }

  // ── Existing operators: who is already in the software, and where.
  taken.columns = [
    { header: "Operator Name (already in the software)", width: 40 },
    { header: "Processes", width: 60 },
    { header: "Is Active", width: 12 },
  ];
  taken.getRow(1).font = { bold: true };
  operators.forEach((o) => taken.addRow([String(o.name), (o.processes || []).join(", "), o.isActive === false ? "No" : "Yes"]));
  // A name, not a sheet reference, in the yellow rule below: every Excel
  // version accepts a named range in conditional formatting.
  wb.definedNames.add(`'Existing operators'!$A$2:$A$${Math.max(2, operators.length + 1)}`, "ExistingOperators");

  const tip = (promptTitle, prompt) => ({ showInputMessage: true, promptTitle, prompt });
  const refuse = (errorTitle, error) => ({ showErrorMessage: true, errorStyle: "stop", errorTitle, error });

  // One rule per range: exceljs's own squeezing of per-cell rules writes
  // overlapping ranges (2–501 and 10–501), which Excel may "repair" when the
  // file is opened.
  ws.dataValidations.add(`A2:A${last}`, {
    type: "textLength", operator: "lessThanOrEqual", allowBlank: true, formulae: [NAME_MAX], ...tip(NAME.header, NAME.tip), ...refuse("Operator Name", `Keep the name to ${NAME_MAX} characters or fewer.`),
  });
  ws.dataValidations.add(`B2:B${last}`, {
    type: "list", allowBlank: true, formulae: ['"Yes,No"'], ...tip(ACTIVE.header, ACTIVE.tip), ...refuse("Is Active", "Pick Yes or No, or leave it blank for Yes."),
  });
  if (hasProcesses) {
    ws.dataValidations.add(`${P}2:${PL}${last}`, {
      type: "list", allowBlank: true, formulae: ['"Yes"'],
      ...tip("Process", "Put Yes if this operator works in the process at the top of this column. Leave it blank if not. Several processes? Put Yes under each."),
      ...refuse("Process", "Pick Yes, or leave it blank."),
    });
  }

  // Red: a filled row with no name, or a name with no process. Yellow: a name
  // already in the software. Blue: a process ticked Yes.
  const style = (argb, font) => ({ fill: { type: "pattern", pattern: "solid", bgColor: { argb } }, ...(font ? { font } : {}) });
  ws.addConditionalFormatting({
    ref: `A2:A${last}`,
    rules: [
      { type: "expression", priority: 1, formulae: [`AND(LEN(TRIM(A2))=0,COUNTA($B2:$${hasProcesses ? PL : "B"}2)>0)`], style: style(COLORS.RED_LIGHT) },
      { type: "expression", priority: 2, formulae: ["AND(LEN(TRIM(A2))>0,COUNTIF(ExistingOperators,TRIM(A2))>0)"], style: style(AMBER_LIGHT) },
    ],
  });
  if (hasProcesses) {
    ws.addConditionalFormatting({
      ref: `${P}2:${PL}${last}`,
      rules: [
        { type: "expression", priority: 3, formulae: [`UPPER(TRIM(${P}2))="YES"`], style: style(BLUE_LIGHT, { bold: true, color: { argb: BLUE } }) },
        { type: "expression", priority: 4, formulae: [`AND(LEN(TRIM($A2))>0,COUNTIF($${P}2:$${PL}2,"Yes")=0)`], style: style(COLORS.RED_LIGHT) },
      ],
    });
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
};

// Headings people may type instead of the template's.
const NAME_HEADINGS = ["operatorname", "operator", "name", "operatorsname"];
const ACTIVE_HEADINGS = ["isactive", "active", "status"];

// A process cell: Yes (or a tick) → true, blank / No → false, anything else → null.
const parseTick = (s) => {
  const raw = String(s ?? "").trim();
  if (/^[✓✔☑✅]$/u.test(raw)) return true;
  const v = norm(raw);
  if (["yes", "y", "true", "1", "x", "tick"].includes(v)) return true;
  if (!v || ["no", "n", "false", "0"].includes(v)) return false;
  return null;
};

/**
 * A filled file (Buffer) → { rows: [{ row, name, processes: [names], isActive,
 * problems: [text] }], error }. `row` is the Excel row number.
 *
 * Process columns are found two ways: a heading that is a process name
 * (`processNames`, the template's blue columns) is ticked with Yes; a heading
 * starting with "Process" (an older template, or someone's own sheet) holds
 * process names, several split by commas. Blank lines are skipped; every value
 * is trimmed text. `problems` names a process cell that is neither Yes nor
 * blank. `error` is set when the file can't be read or lacks the Operator Name
 * heading or any process column.
 */
const readUpload = async (buffer, { processNames = [] } = {}) => {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    return { rows: [], error: "That file couldn't be read. Save it as an Excel workbook (.xlsx) and try again." };
  }
  const ws = wb.getWorksheet("Operators") || wb.worksheets[0];
  if (!ws) return { rows: [], error: "The file has no sheets." };

  const known = new Map(processNames.map((n) => [norm(n), n]));
  let nameCol = 0;
  let activeCol = 0;
  const tickCols = [];
  const listCols = [];
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
    const h = norm(cellText(cell.value));
    if (!nameCol && NAME_HEADINGS.includes(h)) nameCol = col;
    else if (!activeCol && ACTIVE_HEADINGS.includes(h)) activeCol = col;
    else if (known.has(h)) tickCols.push({ col, name: known.get(h) });
    else if (h.startsWith("process")) listCols.push(col);
  });
  if (!nameCol) return { rows: [], error: 'The first row has no "Operator Name" heading. Download the template and keep its headings.' };
  if (!tickCols.length && !listCols.length) return { rows: [], error: "The first row has no process columns (CNC, VMC, …). Download the template again and keep its headings." };

  const text = (row, col) => (col ? cellText(row.getCell(col).value).trim() : "");
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row, number) => {
    if (number === 1) return;
    const problems = [];
    const processes = listCols.flatMap((c) => text(row, c).split(/[,;\n]/)).map((s) => s.trim()).filter(Boolean);
    for (const { col, name } of tickCols) {
      const value = text(row, col);
      const ticked = parseTick(value);
      if (ticked) processes.push(name);
      else if (ticked === null) problems.push(`Under ${name} put Yes or leave it blank (not "${value}")`);
    }
    const out = { row: number, name: text(row, nameCol), processes, isActive: text(row, activeCol), problems };
    if (out.name || processes.length || out.isActive || problems.length) rows.push(out);
  });
  if (rows.length > MAX_ROWS) return { rows: [], error: `The file has ${rows.length} operators; upload at most ${MAX_ROWS} at a time.` };
  return { rows, error: null };
};

module.exports = { MAX_ROWS, NAME_MAX, buildTemplate, readUpload, parseActive, parseTick };
