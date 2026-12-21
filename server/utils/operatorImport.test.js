// Operators › Upload Excel: the template (Operator Name in red, a Yes column per
// process), reading a filled file back, and the row checks behind the preview —
// no database.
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
// A file filled the way someone would fill the template: Operator Name, Is
// Active, then Yes under CNC / VMC / PRESS. `extra` adds headings after those.
const filled = async (rows, extra = []) => {
  const wb = await load(await buildTemplate({ processNames: ["CNC", "VMC", "PRESS"] }));
  const ws = wb.getWorksheet("Operators");
  extra.forEach((h, i) => { ws.getRow(1).getCell(6 + i).value = h; });
  rows.forEach((v, i) => { ws.getRow(i + 2).values = v; });
  return Buffer.from(await wb.xlsx.writeBuffer());
};
const own = async (sheet) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  sheet.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
};
const NAMES = { processNames: ["CNC", "VMC", "PRESS"] };
// Every cell's Excel rule, straight from the file: a cell with two rules makes
// Excel offer to "repair" the template (exceljs once wrote 2–501 and 10–501).
const ruleCells = async (buffer) => {
  const JSZip = require("jszip");
  const xml = await (await JSZip.loadAsync(buffer)).file("xl/worksheets/sheet1.xml").async("string");
  const seen = new Map();
  for (const [, ref] of xml.matchAll(/<dataValidation [^>]*sqref="([^"]+)"/g)) {
    for (const part of ref.split(/\s+/)) {
      const [a, b = a] = part.split(":");
      const [, c1, r1] = a.match(/^([A-Z]+)(\d+)$/);
      const [, c2, r2] = b.match(/^([A-Z]+)(\d+)$/);
      // Single-letter columns: a template has well under 26 processes.
      for (let c = c1.charCodeAt(0); c <= c2.charCodeAt(0); c += 1) {
        for (let r = Number(r1); r <= Number(r2); r += 1) {
          const ref = `${String.fromCharCode(c)}${r}`;
          seen.set(ref, (seen.get(ref) || 0) + 1);
        }
      }
    }
  }
  return seen;
};

const response = () => ({ statusCode: 200, headers: {}, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; }, setHeader(k, v) { this.headers[k] = v; }, send(b) { this.body = b; return this; } });
const lean = (v) => ({ select: () => ({ lean: async () => v, sort: () => ({ lean: async () => v }) }) });

test("template: Operator Name red with a *, Is Active grey, then a blue Yes column for every process", async () => {
  const wb = await load(await buildTemplate({ processNames: ["CNC", "VMC", "MODULAR FRAME DRILLING"] }));
  const ws = wb.getWorksheet("Operators");
  const h = headings(ws);
  assert.deepEqual(h.map((x) => x.text), ["Operator Name *", "Is Active", "CNC", "VMC", "MODULAR FRAME DRILLING"]);
  assert.equal(h[0].fill, "FFDC2626");
  assert.equal(h[1].fill, "FFE5E7EB");
  assert.ok(h.slice(2).every((x) => x.fill === "FFDBEAFE"), "process headings are the page's blue");
  assert.ok(["A1", "B1", "C1", "E1"].every((r) => ws.getCell(r).note), "each heading explains itself");
  assert.equal(ws.getCell("E1").alignment.wrapText, true, "a long process name wraps");
  assert.deepEqual(ws.views[0], { ...ws.views[0], state: "frozen", xSplit: 2, ySplit: 1 });
  for (const ref of ["C2", "D2", "E2", "E501"]) assert.deepEqual(ws.getCell(ref).dataValidation.formulae, ['"Yes"'], `${ref} is a Yes drop-down`);
  assert.deepEqual(ws.getCell("B2").dataValidation.formulae, ['"Yes,No"']);
  const guide = [];
  wb.getWorksheet("How to fill").eachRow((r) => guide.push(r.values.slice(1).map((v) => v ?? "").join("|")));
  assert.ok(guide.some((g) => g.startsWith("Operator Name|Is Active|CNC|VMC|MODULAR FRAME DRILLING")), "examples use the real columns");
  assert.ok(guide.some((g) => g.startsWith("RAMESH PATEL||Yes")), "an example with one process");
  assert.ok(guide.some((g) => g.startsWith("SURESH KUMAR|Yes|Yes")), "an example with several");
});

test("template guides the filler: tips on every cell, a long name refused, Yes turns blue, red for a missing name or process, yellow for a name already there", async () => {
  const wb = await load(await buildTemplate({ processNames: ["CNC", "VMC"], operators: [{ name: "NITIN", processes: ["CNC", "VMC"], isActive: true }, { name: "Raju", processes: [], isActive: false }] }));
  const ws = wb.getWorksheet("Operators");
  for (const ref of ["A2", "B2", "C2", "D2", "A501", "D501"]) {
    const v = ws.getCell(ref).dataValidation;
    assert.ok(v.showInputMessage && v.prompt, `${ref} shows a tip`);
  }
  const nv = ws.getCell("A9").dataValidation;
  assert.equal(nv.type, "textLength");
  assert.deepEqual(nv.formulae, [100]);
  assert.equal(nv.errorStyle, "stop");
  const rules = ws.conditionalFormattings.flatMap((cf) => cf.rules.map((r) => `${cf.ref} ${r.formulae[0]}`));
  assert.ok(rules.includes("A2:A501 AND(LEN(TRIM(A2))=0,COUNTA($B2:$D2)>0)"), "a filled row without a name turns red");
  assert.ok(rules.some((r) => r.includes("COUNTIF(ExistingOperators,TRIM(A2))>0")), "a name already in the software turns yellow");
  assert.ok(rules.includes('C2:D501 UPPER(TRIM(C2))="YES"'), "a Yes turns blue");
  assert.ok(rules.includes('C2:D501 AND(LEN(TRIM($A2))>0,COUNTIF($C2:$D2,"Yes")=0)'), "a name without any process turns red");
  const existing = [];
  wb.getWorksheet("Existing operators").eachRow((r, n) => { if (n > 1) existing.push(r.values.slice(1).join("|")); });
  assert.deepEqual(existing, ["NITIN|CNC, VMC|Yes", "Raju||No"]);
  // The examples live on the guide, so an untouched template uploads nothing.
  const { rows, error } = await readUpload(await wb.xlsx.writeBuffer(), { processNames: ["CNC", "VMC"] });
  assert.equal(error, null);
  assert.deepEqual(rows, []);
});

test("reading: every process ticked Yes is the operator's, as many as they work in; blank rows skipped", async () => {
  const buf = await filled([
    [" Ramesh ", "No", "yes", "Y", ""],
    [],
    ["Suresh", "", "", "", "✓"],
    ["Chandrakant", "", "Yes", "Yes", "Yes"],
    ["", "", "", "Yes"],
    ["Kiran", "", "ok", "No", "Yes"],
  ]);
  const { rows, error } = await readUpload(buf, NAMES);
  assert.equal(error, null);
  assert.deepEqual(rows, [
    { row: 2, name: "Ramesh", processes: ["CNC", "VMC"], isActive: "No", problems: [] },
    { row: 4, name: "Suresh", processes: ["PRESS"], isActive: "", problems: [] },
    { row: 5, name: "Chandrakant", processes: ["CNC", "VMC", "PRESS"], isActive: "", problems: [] },
    { row: 6, name: "", processes: ["VMC"], isActive: "", problems: [] },
    { row: 7, name: "Kiran", processes: ["PRESS"], isActive: "", problems: ['Under CNC put Yes or leave it blank (not "ok")'] },
  ]);
});

test("reading still takes the earlier Process / Process 2 / Process 3 template and people's own sheets", async () => {
  const old = await own([["Operator Name *", "Process *", "Process 2", "Process 3", "Is Active"], ["Ramesh", "CNC", "VMC", "", "Yes"]]);
  assert.deepEqual((await readUpload(old, NAMES)).rows, [{ row: 2, name: "Ramesh", processes: ["CNC", "VMC"], isActive: "Yes", problems: [] }]);
  const typed = await own([["Name", "Processes", "Active"], ["Kalpesh", "CNC, VMC; press", "yes"]]);
  assert.deepEqual((await readUpload(typed, NAMES)).rows, [{ row: 2, name: "Kalpesh", processes: ["CNC", "VMC", "press"], isActive: "yes", problems: [] }]);
  // Their own tick sheet: headings in any case, any order.
  const ticks = await own([["press", "Name", "cnc", "Remarks"], ["Yes", "Mahesh", "yes", "night shift"]]);
  assert.deepEqual((await readUpload(ticks, NAMES)).rows, [{ row: 2, name: "Mahesh", processes: ["PRESS", "CNC"], isActive: "", problems: [] }]);
});

test("reading: a non-Excel file, missing headings and too many rows are refused", async () => {
  assert.match((await readUpload(Buffer.from("hello"))).error, /couldn't be read/);
  assert.match((await readUpload(await own([["Worker", "CNC"]]), NAMES)).error, /no "Operator Name" heading/);
  assert.match((await readUpload(await own([["Operator Name", "Line"]]), NAMES)).error, /no process columns/);
  const many = await filled(Array.from({ length: MAX_ROWS + 1 }, (_, i) => [`OP${i}`, "", "Yes"]));
  assert.match((await readUpload(many, NAMES)).error, /at most 500/);
});

test("preview (dryRun): good rows listed with all their processes, every problem named against its row, the same name allowed in another process, nothing saved", async (t) => {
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
  // Columns: Operator Name, Is Active, CNC, VMC, PRESS, then SPM (turned off) and a typed Process column.
  const buf = await filled([
    ["Ramesh", "", "Yes", "Yes"],
    ["nitin", "", "", "Yes"],
    ["Nitin", "", "Yes"],
    ["RAJU", "", "", "", "Yes"],
    ["Ramesh", "", "", "Yes"],
    ["Ramesh", "", "", "", "Yes"],
    ["", "", "Yes"],
    ["Mahesh"],
    ["Dinesh", "maybe", "", "", "", "Yes", "PAINT"],
    ["x".repeat(101), "", "Yes"],
    ["old hand", "", "Yes"],
    ["Kiran", "", "ok"],
    ["CHANDRAKANT", "", "Yes", "Yes", "Yes", "", "cnc"],
  ], ["SPM", "Process"]);
  const res = response();
  await importMachineOperators({ user: { roleType: "SuperAdmin" }, file: { buffer: buf }, body: { dryRun: "true" } }, res);
  assert.equal(res.statusCode, 200);
  const { ready, errors, total } = res.payload.data;
  assert.equal(total, 13);
  assert.deepEqual(ready, [
    { row: 2, name: "Ramesh", processes: ["p1", "p2"], processNames: ["CNC", "VMC"], isActive: true },
    { row: 3, name: "nitin", processes: ["p2"], processNames: ["VMC"], isActive: true },
    { row: 7, name: "Ramesh", processes: ["p3"], processNames: ["PRESS"], isActive: true },
    { row: 14, name: "CHANDRAKANT", processes: ["p1", "p2", "p3"], processNames: ["CNC", "VMC", "PRESS"], isActive: true },
  ]);
  assert.deepEqual(errors.map((e) => [e.row, e.message]), [
    [4, 'Operator "Nitin" already exists in CNC'],
    [5, 'Operator "RAJU" already exists in PRESS (inactive: switch "Active only" off to find it)'],
    [6, '"Ramesh" in VMC is also on row 2'],
    [8, "Operator Name is blank (compulsory)"],
    [9, "No process: put Yes under at least one process (compulsory)"],
    [10, 'Process "PAINT" not found; Process "SPM" is not active; Is Active must be Yes or No (not "maybe")'],
    [11, "Operator Name must be 100 characters or fewer"],
    [12, 'Operator "old hand" already exists with no process set (offered in every process): set its process with the pencil instead'],
    [13, 'Under CNC put Yes or leave it blank (not "ok")'],
  ]);
  assert.equal(create.mock.callCount(), 0);
});

test("upload saves every process ticked, re-checks each row against the software, and skips the rest", async (t) => {
  t.mock.method(Process, "find", () => lean([{ _id: "p1", processName: "CNC", isActive: true }, { _id: "p2", processName: "VMC", isActive: true }, { _id: "p3", processName: "PRESS", isActive: true }]));
  t.mock.method(MachineOperator, "find", () => lean([]));
  // Someone added "Suresh" in CNC between the preview and the upload.
  t.mock.method(MachineOperator, "findOne", (q) => ({ collation: () => ({ select: () => ({ lean: async () => (q.name === "Suresh" ? { _id: "x" } : null) }) }) }));
  const audits = t.mock.method(AuditLog, "create", async (row) => row);
  const saved = [];
  t.mock.method(MachineOperator, "create", async (doc) => { saved.push(doc); return { ...doc, _id: `id${saved.length}` }; });
  const buf = await filled([["Ramesh", "No", "Yes"], ["Suresh", "", "Yes"], ["", "", "Yes"], ["Chandrakant", "", "Yes", "Yes", "Yes"]]);
  const res = response();
  await importMachineOperators({ user: { roleType: "SuperAdmin" }, file: { buffer: buf }, body: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(saved, [
    { name: "Ramesh", processes: ["p1"], isActive: false },
    { name: "Chandrakant", processes: ["p1", "p2", "p3"], isActive: true },
  ]);
  assert.equal(res.payload.data.imported, 2);
  assert.deepEqual(res.payload.data.errors.map((e) => e.row), [3, 4]);
  assert.equal(res.payload.message, "2 operators added, 2 rows skipped");
  assert.equal(audits.mock.callCount(), 2);
  assert.equal(audits.mock.calls[0].arguments[0].remark, "Added from the Excel upload");
});

test("upload without a file, or with only headings, is a 400 with a plain message", async (t) => {
  t.mock.method(Process, "find", () => lean([{ _id: "p1", processName: "CNC", isActive: true }]));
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

test("template download: a column for each active process, in the software's order; everyone already there listed", async (t) => {
  let order;
  t.mock.method(Process, "find", () => ({ select: () => ({ sort: (o) => { order = o; return { lean: async () => [{ _id: "p1", processName: "CNC", isActive: true }, { _id: "p2", processName: "SPM", isActive: false }, { _id: "p3", processName: "RAW CASTING", isActive: true }] }; } }) }));
  t.mock.method(MachineOperator, "find", () => ({ collation: () => ({ sort: () => ({ populate: () => ({ lean: async () => [{ name: "NITIN", processes: [{ _id: "p1", processName: "CNC" }, { _id: "p3", processName: "RAW CASTING" }], isActive: true }] }) }) }) }));
  const res = response();
  await operatorImportTemplate({ user: { roleType: "Operator" } }, res);
  assert.match(res.headers["Content-Disposition"], /Operators-template\.xlsx/);
  assert.deepEqual(order, { createdAt: 1, _id: 1 });
  const wb = await load(res.body);
  assert.deepEqual(headings(wb.getWorksheet("Operators")).map((x) => x.text), ["Operator Name *", "Is Active", "CNC", "RAW CASTING"], "a process that is turned off is not offered");
  assert.equal(wb.getWorksheet("Existing operators").getCell("A2").value, "NITIN");
  assert.equal(wb.getWorksheet("Existing operators").getCell("B2").value, "CNC, RAW CASTING");
});

test("template: one Excel rule per cell, rows 2 to 501, so Excel opens it without a repair message", async () => {
  const cells = await ruleCells(await buildTemplate({ processNames: ["CNC", "VMC"], operators: [{ name: "A", processes: ["CNC"] }] }));
  assert.ok(cells.size > 0);
  assert.deepEqual([...cells].filter(([, n]) => n > 1), []);
  for (const ref of ["A2", "B2", "C2", "D501"]) assert.equal(cells.get(ref), 1, ref);
});
