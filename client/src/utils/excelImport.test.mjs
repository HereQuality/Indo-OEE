import test from "node:test";
import assert from "node:assert/strict";
import { importFileProblem, previewSummary, resultSummary, addLabel, activeText, sequenceText, listText, IMPORT_MAX_BYTES } from "./excelImport.js";

test("only an Excel file under 5 MB may be sent", () => {
  assert.match(importFileProblem(null), /Pick the filled Excel/);
  assert.match(importFileProblem({ name: "machines.csv", size: 10 }), /Excel file/);
  assert.match(importFileProblem({ name: "big.xlsx", size: IMPORT_MAX_BYTES + 1 }), /over 5 MB/);
  assert.equal(importFileProblem({ name: "Machines-template.XLSX", size: 2000 }), null);
  assert.equal(importFileProblem({ name: "old.xls", size: 2000 }), null);
});

test("preview and result wording", () => {
  assert.equal(previewSummary({ ready: [], errors: [] }), "No filled rows found in this file.");
  assert.equal(previewSummary({ ready: [{}], errors: [] }), "1 machine ready to add");
  assert.equal(previewSummary({ ready: [{}, {}], errors: [{}] }), "2 machines ready to add, 1 row will be skipped");
  assert.equal(resultSummary({ imported: 3, errors: [] }), "3 machines added");
  assert.equal(resultSummary({ imported: 0, errors: [{}, {}] }), "No machines added, 2 rows skipped");
});

test("Is Active and Sequence as shown in the preview", () => {
  assert.equal(activeText(true), "Yes");
  assert.equal(activeText(false), "No");
  assert.equal(sequenceText(null), "Last");
  assert.equal(sequenceText(4), "4");
});

test("Operators use the same window, worded for operators", () => {
  assert.equal(previewSummary({ ready: [{}], errors: [] }, "operator"), "1 operator ready to add");
  assert.equal(previewSummary({ ready: [{}, {}, {}], errors: [{}, {}] }, "operator"), "3 operators ready to add, 2 rows will be skipped");
  assert.equal(resultSummary({ imported: 1, errors: [{}] }, "operator"), "1 operator added, 1 row skipped");
  assert.equal(resultSummary({ imported: 0, errors: [{}] }, "operator"), "No operators added, 1 row skipped");
  assert.equal(addLabel(1, "operator"), "Add 1 operator");
  assert.equal(addLabel(12, "operator"), "Add 12 operators");
  assert.equal(addLabel(2), "Add 2 machines");
  assert.equal(listText(["CNC", "VMC"]), "CNC, VMC");
  assert.equal(listText([]), "—");
  assert.equal(listText(undefined), "—");
});
