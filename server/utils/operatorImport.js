const ExcelJS = require("exceljs");
const { cellText, parseActive, norm, solid, COLORS } = require("./machineImport");

/**
 * utils/operatorImport.js
 * ────────────────────────
 * Operators' Excel upload, the same way as Machines' (utils/machineImport.js):
 * the template people fill, and reading a filled file back into rows. The
 * columns are the Add Operator form's fields: Operator Name and Process are
 * compulsory (red with a *); an operator who works in more than one process
 * gets Process 2 / Process 3. A second sheet explains each column, has an
 * example row and the process list; a third lists the operators already in the
 * software.
 *
 * The same name may belong to different people in different processes (the
 * list already has NITIN in CNC, VMC and PRESS), so a name is only a repeat
 * when it is already in the same process. Checking rows against the database
 * is the controller's job (controllers/machineOperator.controller.js).
 */

const MAX_ROWS = 500;
const NAME_MAX = 100;
const AMBER_LIGHT = "FFFEF3C7";

// key, header, compulsory, what the How-to sheet says, the yellow tip Excel
// shows when a cell of the column is picked, an example, and the column width.
const COLUMNS = [
  { key: "name", header: "Operator Name", required: true, hint: `Up to ${NAME_MAX} characters. The same name may be used again for a different person in another process (see the Existing operators sheet).`, tip: "Compulsory. Type the operator's name. It turns yellow when the name is already in the software: fine for a different person in another process, but don't add the same person again.", example: "RAMESH PATEL", width: 30 },
  { key: "process1", header: "Process", required: true, hint: "Pick from the drop-down: the process the operator works in. The entry forms offer them only on that process's machines.", tip: "Compulsory. Click the arrow and pick the process this operator works in.", example: "CNC", width: 26, process: true },
  { key: "process2", header: "Process 2", required: false, hint: "Only if they also work in a second process. Leave blank otherwise.", tip: "Optional. Pick a second process if they also work there.", example: "VMC", width: 26, process: true },
  { key: "process3", header: "Process 3", required: false, hint: "Only if they also work in a third process. More than three? Add the rest with the pencil on the Operators page.", tip: "Optional. Pick a third process if they also work there.", example: "", width: 26, process: true },
  { key: "isActive", header: "Is Active", required: false, hint: "Yes or No. Blank means Yes.", tip: "Optional. Pick Yes or No. Leave blank for Yes.", example: "Yes", width: 12 },
];

const headerText = (c) => (c.required ? `${c.header} *` : c.header);
const letter = (n) => String.fromCharCode(64 + n); // 1 → A (at most 5 columns)

/**
 * The template workbook as a Buffer. `processNames` (the active processes)
 * fills the Process drop-downs; `operators` ([{ name, processes: [names],
 * isActive }]) is listed on the Existing operators sheet, and a name typed that
 * is already there turns yellow.
 *
 * Excel guides the person while they type: a yellow tip on every cell, the
 * Process / Is Active drop-downs, a pop-up refusal for a name over 100
 * characters, and a red cell for a filled row with no name or no process. The
 * upload still checks everything again.
 */
const buildTemplate = async ({ processNames, operators = [] }) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Indo Electricals OEE";
  const ws = wb.addWorksheet("Operators", { views: [{ state: "frozen", ySplit: 1 }] });
  const help = wb.addWorksheet("How to fill");
  const taken = wb.addWorksheet("Existing operators");
  const last = MAX_ROWS + 1;
  const colOf = (key) => COLUMNS.findIndex((c) => c.key === key) + 1;

  ws.columns = COLUMNS.map((c) => ({ header: headerText(c), key: c.key, width: c.width }));
  const head = ws.getRow(1);
  head.height = 24;
  COLUMNS.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.font = { bold: true, color: { argb: c.required ? "FFFFFFFF" : "FF111827" } };
    cell.fill = solid(c.required ? COLORS.RED : COLORS.GREY);
    cell.alignment = { vertical: "middle" };
    cell.note = c.required ? `Compulsory. ${c.hint}` : c.hint;
  });
  ws.getColumn(colOf("name")).numFmt = "@";

  // ── How to fill: steps, what each column wants, an example row, the process list.
  help.columns = [{ width: 26 }, { width: 14 }, { width: 90 }];
  help.addRow(["Steps"]).font = { bold: true };
  [
    "1. Go to the Operators sheet. Fill one operator per row, starting on row 2.",
    "2. Operator Name and Process (red headings with *) are compulsory. Grey headings can be left blank.",
    "3. Click a cell to see a yellow tip. Process, Process 2, Process 3 and Is Active have a drop-down arrow.",
    "4. A name already in the software turns yellow. That's fine for a different person in another process; don't add the same person again (the Existing operators sheet lists who is there).",
    "5. Save the file, then on the Operators page click Upload Excel and choose it. You see every row before anything is added.",
  ].forEach((t) => help.addRow([t]));
  help.addRow([]);
  help.addRow(["Column", "Compulsory?", "What to enter"]).font = { bold: true };
  COLUMNS.forEach((c) => {
    const row = help.addRow([c.header, c.required ? "Yes" : "No", c.hint]);
    if (c.required) row.eachCell((cell) => { cell.fill = solid(COLORS.RED_LIGHT); });
  });
  help.addRow([]);
  help.addRow(["Example row (type yours on the Operators sheet)"]).font = { bold: true };
  help.addRow(COLUMNS.map(headerText)).font = { bold: true };
  help.addRow(COLUMNS.map((c) => c.example)).eachCell((cell) => { cell.fill = solid(COLORS.GREEN_LIGHT); });
  help.addRow([]);
  help.addRow(["Process names"]).font = { bold: true };
  const listStart = help.rowCount + 1;
  (processNames.length ? processNames : ["(no processes yet)"]).forEach((n) => help.addRow([n]));
  const listEnd = help.rowCount;

  // ── Existing operators: who is already in the software, and where.
  taken.columns = [
    { header: "Operator Name (already in the software)", width: 40 },
    { header: "Processes", width: 50 },
    { header: "Is Active", width: 12 },
  ];
  taken.getRow(1).font = { bold: true };
  operators.forEach((o) => taken.addRow([String(o.name), (o.processes || []).join(", "), o.isActive === false ? "No" : "Yes"]));
  // A name, not a sheet reference, in the yellow rule below: every Excel
  // version accepts a named range in conditional formatting.
  wb.definedNames.add(`'Existing operators'!$A$2:$A$${Math.max(2, operators.length + 1)}`, "ExistingOperators");

  const tip = (c) => ({ showInputMessage: true, promptTitle: headerText(c), prompt: c.tip });
  const refuse = (title, error) => ({ showErrorMessage: true, errorStyle: "stop", errorTitle: title, error });
  const nc = COLUMNS.find((c) => c.key === "name");
  const ac = COLUMNS.find((c) => c.key === "isActive");

  // One rule per column, written as a range: exceljs's own squeezing of
  // per-cell rules writes overlapping ranges (2–501 and 10–501), which Excel
  // may "repair" when the file is opened.
  const column = (key) => `${letter(colOf(key))}2:${letter(colOf(key))}${last}`;
  ws.dataValidations.add(column("name"), {
    type: "textLength", operator: "lessThanOrEqual", allowBlank: true, formulae: [NAME_MAX], ...tip(nc), ...refuse("Operator Name", `Keep the name to ${NAME_MAX} characters or fewer.`),
  });
  COLUMNS.filter((c) => c.process).forEach((c) => {
    ws.dataValidations.add(column(c.key), processNames.length
      ? { type: "list", allowBlank: true, formulae: [`'How to fill'!$A$${listStart}:$A$${listEnd}`], ...tip(c), ...refuse(c.header, "Pick a process from the drop-down.") }
      : { type: "any", allowBlank: true, ...tip(c) });
  });
  ws.dataValidations.add(column("isActive"), {
    type: "list", allowBlank: true, formulae: ['"Yes,No"'], ...tip(ac), ...refuse("Is Active", "Pick Yes or No, or leave it blank for Yes."),
  });

  // Red: a filled row with no name, or a name with no process. Yellow: a name
  // already in the software.
  const N = letter(colOf("name"));
  const P1 = letter(colOf("process1"));
  const P3 = letter(colOf("process3"));
  const lastLetter = letter(COLUMNS.length);
  const fill = (argb) => ({ fill: { type: "pattern", pattern: "solid", bgColor: { argb } } });
  ws.addConditionalFormatting({
    ref: `${N}2:${N}${last}`,
    rules: [
      { type: "expression", priority: 1, formulae: [`AND(LEN(TRIM(${N}2))=0,COUNTA($B2:$${lastLetter}2)>0)`], style: fill(COLORS.RED_LIGHT) },
      { type: "expression", priority: 2, formulae: [`AND(LEN(TRIM(${N}2))>0,COUNTIF(ExistingOperators,TRIM(${N}2))>0)`], style: fill(AMBER_LIGHT) },
    ],
  });
  ws.addConditionalFormatting({
    ref: `${P1}2:${P1}${last}`,
    rules: [{ type: "expression", priority: 3, formulae: [`AND(LEN(TRIM($${N}2))>0,COUNTA($${P1}2:$${P3}2)=0)`], style: fill(COLORS.RED_LIGHT) }],
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
};

// Headings people may type instead of the template's.
const NAME_HEADINGS = ["operatorname", "operator", "name", "operatorsname"];
const ACTIVE_HEADINGS = ["isactive", "active", "status"];

/**
 * A filled file (Buffer) → { rows: [{ row, name, processes: [names], isActive }],
 * error }. `row` is the Excel row number. Every column whose heading starts
 * with "Process" is read, and a cell may hold several names split by commas.
 * Blank lines are skipped; every value is trimmed text. `error` is set when the
 * file can't be read or lacks the Operator Name or Process heading.
 */
const readUpload = async (buffer) => {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    return { rows: [], error: "That file couldn't be read. Save it as an Excel workbook (.xlsx) and try again." };
  }
  const ws = wb.getWorksheet("Operators") || wb.worksheets[0];
  if (!ws) return { rows: [], error: "The file has no sheets." };

  let nameCol = 0;
  let activeCol = 0;
  const processCols = [];
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
    const h = norm(cellText(cell.value));
    if (!nameCol && NAME_HEADINGS.includes(h)) nameCol = col;
    else if (!activeCol && ACTIVE_HEADINGS.includes(h)) activeCol = col;
    else if (h.startsWith("process")) processCols.push(col);
  });
  if (!nameCol) return { rows: [], error: 'The first row has no "Operator Name" heading. Download the template and keep its headings.' };
  if (!processCols.length) return { rows: [], error: 'The first row has no "Process" heading. Download the template and keep its headings.' };

  const text = (row, col) => (col ? cellText(row.getCell(col).value).trim() : "");
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row, number) => {
    if (number === 1) return;
    const processes = processCols.flatMap((c) => text(row, c).split(/[,;\n]/)).map((s) => s.trim()).filter(Boolean);
    const out = { row: number, name: text(row, nameCol), processes, isActive: text(row, activeCol) };
    if (out.name || processes.length || out.isActive) rows.push(out);
  });
  if (rows.length > MAX_ROWS) return { rows: [], error: `The file has ${rows.length} operators; upload at most ${MAX_ROWS} at a time.` };
  return { rows, error: null };
};

module.exports = { COLUMNS, MAX_ROWS, NAME_MAX, headerText, buildTemplate, readUpload, parseActive };
