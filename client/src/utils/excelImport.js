/**
 * The master pages' Upload Excel (Machines, Operators) — the small rules the
 * upload window follows, kept apart from the window so they can be tested
 * (excelImport.test.mjs). The server (server/utils/machineImport.js,
 * operatorImport.js) does the real checking; these only catch a wrong file
 * early and word the results. `noun` is what the page adds: "machine",
 * "operator".
 */
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_ACCEPT = ".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel";

// null when the file can be sent, otherwise the reason it can't.
export const importFileProblem = (file) => {
  if (!file) return "Pick the filled Excel file first.";
  if (!/\.xlsx?$/i.test(file.name || "")) return "Pick an Excel file (.xlsx). Save the template as Excel, not CSV.";
  if (file.size > IMPORT_MAX_BYTES) return "That file is over 5 MB. Split it into smaller files.";
  return null;
};

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// "3 machines ready to add, 2 rows will be skipped" for the preview.
export const previewSummary = ({ ready = [], errors = [] } = {}, noun = "machine") => {
  if (!ready.length && !errors.length) return "No filled rows found in this file.";
  const parts = [`${plural(ready.length, noun)} ready to add`];
  if (errors.length) parts.push(`${plural(errors.length, "row")} will be skipped`);
  return parts.join(", ");
};

// Toast after the real upload.
export const resultSummary = ({ imported = 0, errors = [] } = {}, noun = "machine") => {
  const added = imported ? `${plural(imported, noun)} added` : `No ${noun}s added`;
  return errors.length ? `${added}, ${plural(errors.length, "row")} skipped` : added;
};

// "Add 1 operator" / "Add 12 operators" on the window's save button.
export const addLabel = (n, noun = "machine") => `Add ${plural(n, noun)}`;

// Is Active / Sequence / Processes as the preview table shows them.
export const activeText = (v) => (v === false ? "No" : "Yes");
export const sequenceText = (v) => (v == null || v === "" ? "Last" : String(v));
export const listText = (names) => (Array.isArray(names) && names.length ? names.join(", ") : "—");
