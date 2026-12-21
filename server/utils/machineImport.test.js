// Machines › Upload Excel: the template (compulsory columns in red), reading a
// filled file back, and the row checks behind the preview — no database.
const test = require("node:test");
const assert = require("node:assert/strict");
const ExcelJS = require("exceljs");
const Machine = require("../models/Machine");
const Process = require("../models/Process");
const { buildTemplate, readUpload, parseActive, cellText, MAX_ROWS } = require("./machineImport");
const { importMachines } = require("../controllers/machine.controller");

const load = async (buffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
};
const headings = (ws) => {
  const out = [];
  ws.getRow(1).eachCell((c) => out.push({ text: c.value, fill: c.fill?.fgColor?.argb }));
  return out;
};
// A file filled the way someone would fill the template.
const filled = async (rows, { superAdmin = true } = {}) => {
  const wb = await load(await buildTemplate({ superAdmin, processNames: ["CNC", "VMC"] }));
  const ws = wb.getWorksheet("Machines");
  rows.forEach((v, i) => { ws.getRow(i + 2).values = v; });
  return Buffer.from(await wb.xlsx.writeBuffer());
};

// Every cell's Excel rule, straight from the file: a cell with two rules makes
// Excel offer to "repair" the template (exceljs once wrote 2–501 and 10–501).
const ruleCells = async (buffer) => {
  const JSZip = require("jszip");
  const xml = await (await JSZip.loadAsync(buffer)).file("xl/worksheets/sheet1.xml").async("string");
  const seen = new Map();
  for (const [, ref] of xml.matchAll(/<dataValidation [^>]*sqref="([^"]+)"/g)) {
    for (const part of ref.split(/\s+/)) {
      const [a, b = a] = part.split(":");
      const [, col, r1] = a.match(/^([A-Z]+)(\d+)$/);
      const r2 = Number(b.match(/(\d+)$/)[1]);
      for (let r = Number(r1); r <= r2; r += 1) seen.set(`${col}${r}`, (seen.get(`${col}${r}`) || 0) + 1);
    }
  }
  return seen;
};

test("template: the Add Machine fields as columns, Machine No. red with a *, others grey", async () => {
  const wb = await load(await buildTemplate({ superAdmin: true, processNames: ["CNC", "VMC"] }));
  const ws = wb.getWorksheet("Machines");
  const h = headings(ws);
  assert.deepEqual(h.map((x) => x.text), ["Machine No. *", "Process", "Description", "Is Active", "Sequence (position)"]);
  assert.equal(h[0].fill, "FFDC2626");
  assert.ok(h.slice(1).every((x) => x.fill === "FFE5E7EB"));
  assert.ok(ws.getCell("A1").note, "each heading explains itself");
  assert.deepEqual(ws.getCell("D2").dataValidation.formulae, ['"Yes,No"']);
  assert.match(ws.getCell("B2").dataValidation.formulae[0], /How to fill/);
  const guide = wb.getWorksheet("How to fill");
  const text = [];
  guide.eachRow((r) => r.eachCell((c) => text.push(String(c.value))));
  assert.ok(text.includes("CNC") && text.includes("VMC"), "process names listed for the dropdown");
});

test("template guides the filler: tips on every cell, Excel refuses bad input, existing machines listed, example row", async () => {
  const wb = await load(await buildTemplate({ superAdmin: true, processNames: ["CNC"], machineNames: ["1A", "2B"] }));
  const ws = wb.getWorksheet("Machines");
  for (const ref of ["A2", "B2", "C2", "D2", "E2", "A501"]) {
    const v = ws.getCell(ref).dataValidation;
    assert.ok(v.showInputMessage && v.prompt, `${ref} shows a tip`);
  }
  const mn = ws.getCell("A7").dataValidation;
  assert.equal(mn.type, "custom");
  assert.match(mn.formulae[0], /LEN\(A7\)<=20/);
  assert.match(mn.formulae[0], /COUNTIF\(\$A\$2:\$A\$501,A7\)=1/, "no repeats on the sheet");
  assert.match(mn.formulae[0], /'Existing machines'!\$A\$2:\$A\$3,A7\)=0/, "not already in the software");
  assert.equal(mn.errorStyle, "stop");
  assert.equal(ws.getCell("C2").dataValidation.type, "textLength");
  assert.equal(ws.getCell("E2").dataValidation.type, "whole");
  assert.equal(ws.getColumn(1).numFmt, "@", "machine numbers stay text");
  const taken = [];
  wb.getWorksheet("Existing machines").eachRow((r, n) => { if (n > 1) taken.push(r.getCell(1).value); });
  assert.deepEqual(taken, ["1A", "2B"]);
  const guide = [];
  wb.getWorksheet("How to fill").eachRow((r) => guide.push(r.values.slice(1).join("|")));
  assert.ok(guide.some((g) => g.startsWith("7A|CNC|CNC lathe, bay 2|Yes")), "example row");
  // The example lives on the guide, so an untouched template uploads nothing.
  const { rows } = await readUpload(await wb.xlsx.writeBuffer(), { superAdmin: true });
  assert.deepEqual(rows, []);
});

test("template: Sequence is Super Admin's alone", async () => {
  const ws = (await load(await buildTemplate({ superAdmin: false, processNames: [] }))).getWorksheet("Machines");
  assert.deepEqual(headings(ws).map((x) => x.text), ["Machine No. *", "Process", "Description", "Is Active"]);
});

test("reading a filled file: trimmed text per row, blank rows skipped, Excel row numbers kept", async () => {
  const buf = await filled([[" 9A ", "cnc", "Lathe", "No", 3], [], [101, "", "", "", ""]]);
  const { rows, error } = await readUpload(buf, { superAdmin: true });
  assert.equal(error, null);
  assert.deepEqual(rows, [
    { row: 2, machineName: "9A", process: "cnc", description: "Lathe", isActive: "No", sequence: "3" },
    { row: 4, machineName: "101", process: "", description: "", isActive: "", sequence: "" },
  ]);
  // Someone else's file: Sequence ignored even if filled.
  const other = await readUpload(buf, { superAdmin: false });
  assert.equal(other.rows[0].sequence, undefined);
});

test("reading: a non-Excel file, a missing Machine No. heading and too many rows are refused", async () => {
  assert.match((await readUpload(Buffer.from("hello"), { superAdmin: true })).error, /couldn't be read/);
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("Machines").getRow(1).values = ["Name", "Line"];
  assert.match((await readUpload(Buffer.from(await wb.xlsx.writeBuffer()), { superAdmin: true })).error, /no "Machine No." heading/);
  const many = await filled(Array.from({ length: MAX_ROWS + 1 }, (_, i) => [`M${i}`]));
  assert.match((await readUpload(many, { superAdmin: true })).error, /at most 500/);
});

test("Is Active: Yes/No in the usual spellings, blank = Yes, anything else rejected", () => {
  for (const v of ["Yes", "y", "TRUE", "1", "Active", ""]) assert.equal(parseActive(v), true, v);
  for (const v of ["No", "n", "false", "0", "Inactive"]) assert.equal(parseActive(v), false, v);
  assert.equal(parseActive("maybe"), null);
  assert.equal(cellText({ richText: [{ text: "7" }, { text: "A" }] }), "7A");
  assert.equal(cellText({ formula: "A1", result: 5 }), "5");
});

test("preview (dryRun): good rows listed, every problem named against its row, nothing saved", async (t) => {
  const lean = (v) => ({ select: () => ({ lean: async () => v }) });
  t.mock.method(Process, "find", () => lean([{ _id: "p1", processName: "CNC" }]));
  t.mock.method(Machine, "find", () => lean([{ machineName: "7A" }]));
  const create = t.mock.method(Machine, "create", async () => { throw new Error("must not save"); });
  const buf = await filled([
    ["9A", "cnc", "Lathe", "", ""],
    ["", "CNC", "", "", ""],
    ["7a", "", "", "", ""],
    ["9A", "", "", "", ""],
    ["9B", "PAINT", "x".repeat(201), "maybe", "0"],
    ["9C-THIS-IS-MORE-THAN-20", "", "", "", ""],
  ]);
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; } };
  await importMachines({ user: { roleType: "SuperAdmin" }, file: { buffer: buf }, body: { dryRun: "true" } }, res);
  assert.equal(res.statusCode, 200);
  const { ready, errors, total } = res.payload.data;
  assert.equal(total, 6);
  assert.deepEqual(ready, [{ row: 2, machineName: "9A", process: "p1", processName: "CNC", description: "Lathe", isActive: true, sequence: null }]);
  assert.deepEqual(errors.map((e) => [e.row, e.message]), [
    [3, "Machine No. is blank (compulsory)"],
    [4, 'Machine "7a" already exists'],
    [5, 'Machine "9A" is also on row 2'],
    [6, 'Process "PAINT" not found; Description must be 200 characters or fewer; Is Active must be Yes or No (not "maybe"); Sequence must be a whole number, 1 or more'],
    [7, "Machine No. must be 20 characters or fewer"],
  ]);
  assert.equal(create.mock.callCount(), 0);
});

test("upload without a file, or with only headings, is a 400 with a plain message", async () => {
  const call = async (req) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; } };
    await importMachines({ user: { roleType: "SuperAdmin" }, body: {}, ...req }, res);
    return res;
  };
  const none = await call({});
  assert.equal(none.statusCode, 400);
  assert.match(none.payload.message, /Choose an Excel file/);
  const empty = await call({ file: { buffer: await filled([]) } });
  assert.equal(empty.statusCode, 400);
  assert.match(empty.payload.message, /no machines below the headings/);
});

test("template: one Excel rule per cell, rows 2 to 501, so Excel opens it without a repair message", async () => {
  const cells = await ruleCells(await buildTemplate({ superAdmin: true, processNames: ["CNC"], machineNames: ["1A"] }));
  assert.ok(cells.size > 0);
  assert.deepEqual([...cells].filter(([, n]) => n > 1), []);
  for (const ref of ["A2", "B2", "E501"]) assert.equal(cells.get(ref), 1, ref);
});
