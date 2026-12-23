const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const { PRESS_OPERATIONS } = require("../models/Item");
const { OPERATIONS } = require("../models/PressEntry");

const ROOT = path.join(__dirname, "..", "..");
// Reads the first ["…", "…"] list after `marker` in another part of the repo.
const listIn = (file, marker) => {
  const src = fs.readFileSync(path.join(ROOT, file), "utf8");
  const at = src.indexOf(marker);
  assert.ok(at >= 0, `${marker} not found in ${file}`);
  const m = src.slice(at).match(/\[([^\]]*)\]/);
  return [...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]);
};

test("PRESS Operation choices include Flat, and every copy of the list is the same", () => {
  assert.ok(PRESS_OPERATIONS.includes("Flat"));
  assert.equal(PRESS_OPERATIONS.at(-1), "Flat");
  assert.deepEqual(OPERATIONS, PRESS_OPERATIONS);
  assert.deepEqual(listIn("client/src/utils/pressSheet.js", "PRESS_OPERATIONS ="), PRESS_OPERATIONS);
  assert.deepEqual(listIn("client/src/Components/Production/PressEntryForm.jsx", "const OPERATIONS ="), PRESS_OPERATIONS);
  assert.deepEqual(listIn("mobile/lib/features/production/processes/press/press_calc.dart", "pressOperations ="), PRESS_OPERATIONS);
});
