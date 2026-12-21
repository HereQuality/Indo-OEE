// Operators › Upload Excel: the template (compulsory columns in red), reading a
// filled file back, and the row checks behind the preview — no database.
const test = require("node:test");
const assert = require("node:assert/strict");
const ExcelJS = require("exceljs");
const MachineOperator = require("../models/MachineOperator");
const Process = require("../models/Process");
const AuditLog = require("../models/AuditLog");
const { buildTemplate, readUpload, MAX_ROWS } = require("./operatorImport");
const { importMachineOperators, operatorImportTemplate } = require("../controllers/machineOperator.controller");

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
const filled = async (rows) => {
  const wb = await load(await buildTemplate({ processNames: ["CNC", "VMC", "PRESS"] }));
  const ws = wb.getWorksheet("Operators");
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

const response = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; }, setHeader(k, v) { this.headers[k] = v; }, send(b) { this.body = b; return this; } });
const lean = (v) => ({ select: () => ({ lean: async () => v, sort: () => ({ lean: async () => v }) }) });

test("template: the Add Operator fields as columns, Operator Name and Process red with a *, others grey", async () => {
  const wb = await load(await buildTemplate({ processNames: ["CNC", "VMC"] }));
  const ws = wb.getWorksheet("Operators");
  const h = headings(ws);
  assert.deepEqual(h.map((x) => x.text), ["Operator Name *", "Process *", "Process 2", "Process 3", "Is Active"]);
  assert.equal(h[0].fill, "FFDC2626");
  assert.equal(h[1].fill, "FFDC2626");
  assert.ok(h.slice(2).every((x) => x.fill === "FFE5E7EB"));
  assert.ok(ws.getCell("A1").note && ws.getCell("B1").note, "each heading explains itself");
  for (const ref of ["B2", "C2", "D2", "B501"]) assert.match(ws.getCell(ref).dataValidation.formulae[0], /How to fill/, `${ref} is a process drop-down`);
  assert.deepEqual(ws.getCell("E2").dataValidation.formulae, ['"Yes,No"']);
  const guide = [];
  wb.getWorksheet("How to fill").eachRow((r) => guide.push(r.values.slice(1).join("|")));
  assert.ok(guide.includes("CNC") && guide.includes("VMC"), "process names listed for the drop-down");
  assert.ok(guide.some((g) => g.startsWith("RAMESH PATEL|CNC|VMC||Yes")), "example row");
});

test("template guides the filler: tips on every cell, a long name refused, red for a missing name or process, yellow for a name already there", async () => {
  const wb = await load(await buildTemplate({ processNames: ["CNC"], operators: [{ name: "NITIN", processes: ["CNC", "VMC"], isActive: true }, { name: "Raju", processes: [], isActive: false }] }));
  const ws = wb.getWorksheet("Operators");
  for (const ref of ["A2", "B2", "C2", "D2", "E2", "A501"]) {
    const v = ws.getCell(ref).dataValidation;
    assert.ok(v.showInputMessage && v.prompt, `${ref} shows a tip`);
  }
  const nv = ws.getCell("A9").dataValidation;
  assert.equal(nv.type, "textLength");
  assert.deepEqual(nv.formulae, [100]);
  assert.equal(nv.errorStyle, "stop");
  const rules = ws.conditionalFormattings.flatMap((cf) => cf.rules.map((r) => `${cf.ref} ${r.formulae[0]}`));
  assert.ok(rules.some((r) => r.startsWith("A2:A501 AND(LEN(TRIM(A2))=0")), "a filled row without a name turns red");
  assert.ok(rules.some((r) => r.includes("COUNTIF(ExistingOperators,TRIM(A2))>0")), "a name already in the software turns yellow");
  assert.ok(rules.some((r) => r.startsWith("B2:B501") && r.includes("COUNTA($B2:$D2)=0")), "a name without any process turns red");
  const existing = [];
  wb.getWorksheet("Existing operators").eachRow((r, n) => { if (n > 1) existing.push(r.values.slice(1).join("|")); });
  assert.deepEqual(existing, ["NITIN|CNC, VMC|Yes", "Raju||No"]);
  // The example lives on the guide, so an untouched template uploads nothing.
  const { rows, error } = await readUpload(await wb.xlsx.writeBuffer());
  assert.equal(error, null);
  assert.deepEqual(rows, []);
});

test("reading a filled file: trimmed text, every Process column, comma lists split, blank rows skipped", async () => {
  const buf = await filled([[" Ramesh ", "cnc", "VMC", "", "No"], [], ["Suresh", "", "", "PRESS", ""], ["", "VMC"]]);
  const { rows, error } = await readUpload(buf);
  assert.equal(error, null);
  assert.deepEqual(rows, [
    { row: 2, name: "Ramesh", processes: ["cnc", "VMC"], isActive: "No" },
    { row: 4, name: "Suresh", processes: ["PRESS"], isActive: "" },
    { row: 5, name: "", processes: ["VMC"], isActive: "" },
  ]);
  // Someone's own sheet: other headings, processes typed in one cell.
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow(["Name", "Processes", "Active"]);
  ws.addRow(["Kalpesh", "CNC, VMC; press", "yes"]);
  const own = await readUpload(Buffer.from(await wb.xlsx.writeBuffer()));
  assert.deepEqual(own.rows, [{ row: 2, name: "Kalpesh", processes: ["CNC", "VMC", "press"], isActive: "yes" }]);
});

test("reading: a non-Excel file, missing headings and too many rows are refused", async () => {
  assert.match((await readUpload(Buffer.from("hello"))).error, /couldn't be read/);
  const noName = new ExcelJS.Workbook();
  noName.addWorksheet("Operators").getRow(1).values = ["Worker", "Process"];
  assert.match((await readUpload(Buffer.from(await noName.xlsx.writeBuffer()))).error, /no "Operator Name" heading/);
  const noProcess = new ExcelJS.Workbook();
  noProcess.addWorksheet("Operators").getRow(1).values = ["Operator Name", "Line"];
  assert.match((await readUpload(Buffer.from(await noProcess.xlsx.writeBuffer()))).error, /no "Process" heading/);
  const many = await filled(Array.from({ length: MAX_ROWS + 1 }, (_, i) => [`OP${i}`, "CNC"]));
  assert.match((await readUpload(many)).error, /at most 500/);
});

test("preview (dryRun): good rows listed, every problem named against its row, the same name allowed in another process, nothing saved", async (t) => {
  t.mock.method(Process, "find", () => lean([
    { _id: "p1", processName: "CNC", isActive: true },
    { _id: "p2", processName: "VMC", isActive: true },
    { _id: "p3", processName: "PRESS", isActive: true },
    { _id: "p4", processName: "SPM", isActive: false },
  ]));
  t.mock.method(MachineOperator, "find", () => lean([
    { name: "NITIN", processes: ["p1"], isActive: true },
    { name: "Raju", processes: ["p3"], isActive: false },
    { name: "Old Hand", processes: [], isActive: true },
  ]));
  const create = t.mock.method(MachineOperator, "create", async () => { throw new Error("must not save"); });
  const buf = await filled([
    ["Ramesh", "cnc", "VMC", "cnc", ""],
    ["nitin", "VMC", "", "", ""],
    ["Nitin", "CNC", "", "", ""],
    ["RAJU", "PRESS", "", "", ""],
    ["Ramesh", "VMC", "", "", ""],
    ["Ramesh", "PRESS", "", "", ""],
    ["", "CNC", "", "", ""],
    ["Mahesh", "", "", "", ""],
    ["Dinesh", "PAINT", "SPM", "", "maybe"],
    ["x".repeat(101), "CNC", "", "", ""],
    ["old hand", "CNC", "", "", ""],
  ]);
  const res = response();
  await importMachineOperators({ user: { roleType: "SuperAdmin" }, file: { buffer: buf }, body: { dryRun: "true" } }, res);
  assert.equal(res.statusCode, 200);
  const { ready, errors, total } = res.payload.data;
  assert.equal(total, 11);
  assert.deepEqual(ready, [
    { row: 2, name: "Ramesh", processes: ["p1", "p2"], processNames: ["CNC", "VMC"], isActive: true },
    { row: 3, name: "nitin", processes: ["p2"], processNames: ["VMC"], isActive: true },
    { row: 7, name: "Ramesh", processes: ["p3"], processNames: ["PRESS"], isActive: true },
  ]);
  assert.deepEqual(errors.map((e) => [e.row, e.message]), [
    [4, 'Operator "Nitin" already exists in CNC'],
    [5, 'Operator "RAJU" already exists in PRESS (inactive: switch "Active only" off to find it)'],
    [6, '"Ramesh" in VMC is also on row 2'],
    [8, "Operator Name is blank (compulsory)"],
    [9, "Process is blank (compulsory)"],
    [10, 'Process "PAINT" not found; Process "SPM" is not active; Is Active must be Yes or No (not "maybe")'],
    [11, "Operator Name must be 100 characters or fewer"],
    [12, 'Operator "old hand" already exists with no process set (offered in every process): set its process with the pencil instead'],
  ]);
  assert.equal(create.mock.callCount(), 0);
});

test("upload adds the good rows, re-checks each against the software, and skips the rest", async (t) => {
  t.mock.method(Process, "find", () => lean([{ _id: "p1", processName: "CNC", isActive: true }]));
  t.mock.method(MachineOperator, "find", () => lean([]));
  // Someone added "Suresh" in CNC between the preview and the upload.
  t.mock.method(MachineOperator, "findOne", (q) => ({ collation: () => ({ select: () => ({ lean: async () => (q.name === "Suresh" ? { _id: "x" } : null) }) }) }));
  const audits = t.mock.method(AuditLog, "create", async (row) => row);
  const saved = [];
  t.mock.method(MachineOperator, "create", async (doc) => { saved.push(doc); return { ...doc, _id: `id${saved.length}` }; });
  const buf = await filled([["Ramesh", "CNC", "", "", "No"], ["Suresh", "CNC"], ["", "CNC"]]);
  const res = response();
  await importMachineOperators({ user: { roleType: "SuperAdmin" }, file: { buffer: buf }, body: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(saved, [{ name: "Ramesh", processes: ["p1"], isActive: false }]);
  assert.equal(res.payload.data.imported, 1);
  assert.deepEqual(res.payload.data.errors.map((e) => e.row), [3, 4]);
  assert.equal(res.payload.message, "1 operator added, 2 rows skipped");
  assert.equal(audits.mock.callCount(), 1);
  assert.equal(audits.mock.calls[0].arguments[0].remark, "Added from the Excel upload");
});

test("upload without a file, or with only headings, is a 400 with a plain message", async () => {
  const call = async (req) => {
    const res = response();
    await importMachineOperators({ user: { roleType: "SuperAdmin" }, body: {}, ...req }, res);
    return res;
  };
  const none = await call({});
  assert.equal(none.statusCode, 400);
  assert.match(none.payload.message, /Choose an Excel file/);
  const empty = await call({ file: { buffer: await filled([]) } });
  assert.equal(empty.statusCode, 400);
  assert.match(empty.payload.message, /no operators below the headings/);
});

test("template download: active processes only in the drop-down, everyone already there listed", async (t) => {
  t.mock.method(Process, "find", () => ({ select: () => ({ sort: () => ({ lean: async () => [{ _id: "p1", processName: "CNC", isActive: true }, { _id: "p2", processName: "SPM", isActive: false }] }) }) }));
  t.mock.method(MachineOperator, "find", () => ({ collation: () => ({ sort: () => ({ populate: () => ({ lean: async () => [{ name: "NITIN", processes: [{ _id: "p1", processName: "CNC" }], isActive: true }] }) }) }) }));
  const res = response();
  await operatorImportTemplate({ user: { roleType: "Operator" } }, res);
  assert.match(res.headers["Content-Disposition"], /Operators-template\.xlsx/);
  const wb = await load(res.body);
  const guide = [];
  wb.getWorksheet("How to fill").eachRow((r) => guide.push(String(r.getCell(1).value)));
  assert.ok(guide.includes("CNC"));
  assert.ok(!guide.includes("SPM"), "a process that is turned off is not offered");
  assert.equal(wb.getWorksheet("Existing operators").getCell("A2").value, "NITIN");
  assert.equal(wb.getWorksheet("Existing operators").getCell("B2").value, "CNC");
});

test("template: one Excel rule per cell, rows 2 to 501, so Excel opens it without a repair message", async () => {
  const cells = await ruleCells(await buildTemplate({ processNames: ["CNC"], operators: [{ name: "A", processes: ["CNC"] }] }));
  assert.ok(cells.size > 0);
  assert.deepEqual([...cells].filter(([, n]) => n > 1), []);
  for (const ref of ["A2", "B2", "E501"]) assert.equal(cells.get(ref), 1, ref);
});
