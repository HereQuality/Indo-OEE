const ExcelJS = require("exceljs");

/**
 * utils/machineImport.js
 * ────────────────────────
 * Machine Master's Excel upload: the template people fill, and reading a
 * filled file back into rows. The columns are exactly the Add Machine form's
 * fields. Compulsory columns are marked with * and coloured red in the
 * template, with a legend and the list of valid process names on a second
 * sheet. Sequence is Super Admin's alone, so only their template has it.
 *
 * Checking each row against the database (duplicates, process names) is the
 * controller's job (controllers/machine.controller.js importMachines): this
 * file only knows the sheet's shape.
 */

const MAX_ROWS = 500;

// key, header, compulsory, what the How-to sheet says, column width, the
// yellow tip Excel shows when a cell of the column is picked, and an example.
const COLUMNS = [
  { key: "machineName", header: "Machine No.", required: true, hint: "Up to 20 characters. Must not already exist (see the Existing machines sheet) and must not be repeated.", tip: "Compulsory. Type the machine number, e.g. 7A. Up to 20 characters, not one that already exists.", example: "7A", width: 20 },
  { key: "process", header: "Process", required: false, hint: "Pick from the drop-down (the dashboard the machine appears on). Leave blank for none.", tip: "Optional. Click the arrow and pick the process.", example: "CNC", width: 26 },
  { key: "description", header: "Description", required: false, hint: "Up to 200 characters.", tip: "Optional. A short note about the machine, up to 200 characters.", example: "CNC lathe, bay 2", width: 36 },
  { key: "isActive", header: "Is Active", required: false, hint: "Yes or No. Blank means Yes.", tip: "Optional. Pick Yes or No. Leave blank for Yes.", example: "Yes", width: 12 },
  { key: "sequence", header: "Sequence (position)", required: false, hint: "A whole number, 1 or more: the machine's place in the sheet order. Blank adds it at the end.", tip: "Optional. A whole number like 1, 2, 3 for its place in the list. Leave blank to add it at the end.", example: "", width: 20, superAdminOnly: true },
];

const columnsFor = (superAdmin) => COLUMNS.filter((c) => superAdmin || !c.superAdminOnly);
const headerText = (c) => (c.required ? `${c.header} *` : c.header);

const RED = "FFDC2626";
const RED_LIGHT = "FFFEE2E2";
const GREY = "FFE5E7EB";
const GREEN_LIGHT = "FFDCFCE7";
const solid = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const letter = (n) => String.fromCharCode(64 + n); // 1 → A (at most 5 columns)

/**
 * The template workbook as a Buffer. `processNames` fills the Process
 * drop-down; `machineNames` (machines already in the software) is listed on
 * the Existing machines sheet so Excel itself refuses a number that is taken.
 *
 * Excel guides the person while they type: a yellow tip on every cell, the
 * Process / Is Active drop-downs, and pop-up refusals for a Machine No. that
 * is too long, repeated or already there, a Description over 200 characters
 * and a Sequence that isn't a whole number. A row filled without its Machine
 * No. turns that cell red. The upload still checks everything again.
 */
const buildTemplate = async ({ superAdmin, processNames, machineNames = [] }) => {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Indo Electricals OEE";
  const ws = wb.addWorksheet("Machines", { views: [{ state: "frozen", ySplit: 1 }] });
  const help = wb.addWorksheet("How to fill");
  const taken = wb.addWorksheet("Existing machines");
  const cols = columnsFor(superAdmin);
  const last = MAX_ROWS + 1;
  const colOf = (key) => cols.findIndex((c) => c.key === key) + 1;

  ws.columns = cols.map((c) => ({ header: headerText(c), key: c.key, width: c.width }));
  const head = ws.getRow(1);
  head.height = 24;
  cols.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.font = { bold: true, color: { argb: c.required ? "FFFFFFFF" : "FF111827" } };
    cell.fill = solid(c.required ? RED : GREY);
    cell.alignment = { vertical: "middle" };
    cell.note = c.required ? `Compulsory. ${c.hint}` : c.hint;
  });
  // Machine numbers stay text, so 007 stays 007.
  ws.getColumn(colOf("machineName")).numFmt = "@";

  // ── How to fill: what each column wants, an example row, the process list.
  help.columns = [{ width: 24 }, { width: 14 }, { width: 80 }];
  help.addRow(["Steps"]).font = { bold: true };
  [
    "1. Go to the Machines sheet. Fill one machine per row, starting on row 2.",
    "2. Only Machine No. (red heading with *) is compulsory. Grey headings can be left blank.",
    "3. Click a cell to see a yellow tip. Process and Is Active have a drop-down arrow.",
    "4. Save the file, then on the Machines page click Upload Excel and choose it. You see every row before anything is added.",
  ].forEach((t) => help.addRow([t]));
  help.addRow([]);
  help.addRow(["Column", "Compulsory?", "What to enter"]).font = { bold: true };
  cols.forEach((c) => {
    const row = help.addRow([c.header, c.required ? "Yes" : "No", c.hint]);
    if (c.required) row.eachCell((cell) => { cell.fill = solid(RED_LIGHT); });
  });
  help.addRow([]);
  help.addRow(["Example row (type yours on the Machines sheet)"]).font = { bold: true };
  const exHead = help.addRow(cols.map(headerText));
  exHead.font = { bold: true };
  help.addRow(cols.map((c) => c.example)).eachCell((cell) => { cell.fill = solid(GREEN_LIGHT); });
  help.addRow([]);
  help.addRow(["Process names"]).font = { bold: true };
  const listStart = help.rowCount + 1;
  (processNames.length ? processNames : ["(no processes yet)"]).forEach((n) => help.addRow([n]));
  const listEnd = help.rowCount;

  // ── Existing machines: what's already in the software.
  taken.columns = [{ header: "Machine No. already in the software (don't add these again)", width: 56 }];
  taken.getRow(1).font = { bold: true };
  machineNames.forEach((n) => taken.addRow([String(n)]));

  const tip = (c) => ({ showInputMessage: true, promptTitle: headerText(c), prompt: c.tip });
  const refuse = (title, error) => ({ showErrorMessage: true, errorStyle: "stop", errorTitle: title, error });

  const mc = cols.find((c) => c.key === "machineName");
  const pc = cols.find((c) => c.key === "process");
  const dc = cols.find((c) => c.key === "description");
  const ac = cols.find((c) => c.key === "isActive");
  const sc = cols.find((c) => c.key === "sequence");
  const M = letter(colOf("machineName"));

  // Machine No.'s rule names its own row, so it is set cell by cell.
  for (let r = 2; r <= last; r += 1) {
    ws.getCell(r, colOf("machineName")).dataValidation = {
      type: "custom",
      allowBlank: true,
      formulae: [`AND(LEN(${M}${r})<=20,COUNTIF($${M}$2:$${M}$${last},${M}${r})=1,COUNTIF('Existing machines'!$A$2:$A$${Math.max(2, machineNames.length + 1)},${M}${r})=0)`],
      ...tip(mc),
      ...refuse("Machine No.", "Use up to 20 characters, and a number that is not already on this sheet or on the Existing machines sheet."),
    };
  }
  // The rest are the same on every row: one rule per column, written as a
  // range. exceljs's own squeezing of per-cell rules writes overlapping ranges
  // (2–501 and 10–501), which Excel may "repair" when the file is opened.
  const column = (key) => `${letter(colOf(key))}2:${letter(colOf(key))}${last}`;
  ws.dataValidations.add(column("process"), processNames.length
    ? { type: "list", allowBlank: true, formulae: [`'How to fill'!$A$${listStart}:$A$${listEnd}`], ...tip(pc), ...refuse("Process", "Pick a process from the drop-down, or leave it blank.") }
    : { type: "any", allowBlank: true, ...tip(pc) });
  ws.dataValidations.add(column("description"), {
    type: "textLength", operator: "lessThanOrEqual", allowBlank: true, formulae: [200], ...tip(dc), ...refuse("Description", "Keep the description to 200 characters or fewer."),
  });
  ws.dataValidations.add(column("isActive"), {
    type: "list", allowBlank: true, formulae: ['"Yes,No"'], ...tip(ac), ...refuse("Is Active", "Pick Yes or No, or leave it blank for Yes."),
  });
  if (sc) {
    ws.dataValidations.add(column("sequence"), {
      type: "whole", operator: "greaterThanOrEqual", allowBlank: true, formulae: [1], ...tip(sc), ...refuse("Sequence", "Type a whole number, 1 or more, or leave it blank."),
    });
  }

  // A row with anything filled but no Machine No.: that cell turns red.
  const lastLetter = letter(cols.length);
  ws.addConditionalFormatting({
    ref: `${M}2:${M}${last}`,
    rules: [{ type: "expression", priority: 1, formulae: [`AND(LEN(TRIM(${M}2))=0,COUNTA($B2:$${lastLetter}2)>0)`], style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: RED_LIGHT } } } }],
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
};

// A cell's text, whatever exceljs hands back (rich text, formula, hyperlink, date…).
const cellText = (v) => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return cellText(v.result);
    if ("text" in v) return cellText(v.text);
    if ("error" in v) return "";
  }
  return String(v);
};

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
// Headings people may type instead of the template's.
const ALIASES = { machineName: ["machineno", "machine", "machinename", "machinenumber"], isActive: ["isactive", "active", "status"], sequence: ["sequenceposition", "sequence", "position"] };

/**
 * A filled file (Buffer) → { rows: [{ row, machineName, process, description,
 * isActive, sequence }], error }. `row` is the Excel row number. Blank lines
 * are skipped; every value is trimmed text. `error` is set when the file can't
 * be read or has no Machine No. column.
 */
const readUpload = async (buffer, { superAdmin }) => {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    return { rows: [], error: "That file couldn't be read. Save it as an Excel workbook (.xlsx) and try again." };
  }
  const ws = wb.getWorksheet("Machines") || wb.worksheets[0];
  if (!ws) return { rows: [], error: "The file has no sheets." };

  const index = {};
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
    const h = norm(cellText(cell.value));
    for (const c of columnsFor(superAdmin)) {
      if (index[c.key]) continue;
      if (h === norm(c.header) || (ALIASES[c.key] || []).includes(h)) index[c.key] = col;
    }
  });
  if (!index.machineName) return { rows: [], error: 'The first row has no "Machine No." heading. Download the template and keep its headings.' };

  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row, number) => {
    if (number === 1) return;
    const out = { row: number };
    for (const c of columnsFor(superAdmin)) out[c.key] = index[c.key] ? cellText(row.getCell(index[c.key]).value).trim() : "";
    if (columnsFor(superAdmin).some((c) => out[c.key] !== "")) rows.push(out);
  });
  if (rows.length > MAX_ROWS) return { rows: [], error: `The file has ${rows.length} machines; upload at most ${MAX_ROWS} at a time.` };
  return { rows, error: null };
};

// "Yes" / "No" (and the usual spellings) → true / false; blank → true; else null.
const parseActive = (s) => {
  const v = norm(s);
  if (!v) return true;
  if (["yes", "y", "true", "1", "active"].includes(v)) return true;
  if (["no", "n", "false", "0", "inactive"].includes(v)) return false;
  return null;
};

// The look and the cell reading are shared with the Operators upload (utils/operatorImport.js).
const COLORS = { RED, RED_LIGHT, GREY, GREEN_LIGHT };

module.exports = { COLUMNS, MAX_ROWS, columnsFor, headerText, buildTemplate, readUpload, parseActive, cellText, norm, solid, COLORS };
