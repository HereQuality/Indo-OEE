"use strict";
// Setup No. list of the PRESS / RIVET / SPM forms: "+ Add new" / "Remove existing" at the foot of the list.
const test = require("node:test");
const assert = require("node:assert/strict");
const SetupNumbers = require("../models/SetupNumbers");
const AuditLog = require("../models/AuditLog");
const RivetEntry = require("../models/RivetEntry");
const SpmEntry = require("../models/SpmEntry");
const { sortSetupNumbers, cleanSetupNo, getSetupNumbers, addSetupNumber, removeSetupNumber, DEFAULT_SETUP_NUMBERS } = require("./setupNumbers");
const press = require("../controllers/pressSheet.controller");
const rivet = require("../controllers/rivetSheet.controller");
const spm = require("../controllers/spmSheet.controller");

const response = () => ({ statusCode: 200, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; return this; } });

// The list records, in memory, one per sheet: none until that list is first changed.
const store = (t, start = {}) => {
  const db = Object.fromEntries(Object.entries(start).map(([k, v]) => [k, { key: k, values: [...v] }]));
  const copy = (d) => (d ? { ...d, values: [...d.values] } : null);
  t.mock.method(SetupNumbers, "findOne", (q) => ({ select: () => ({ lean: async () => copy(db[q.key]) }) }));
  t.mock.method(SetupNumbers, "updateOne", async (q, u) => {
    if (!db[q.key]) db[q.key] = { key: q.key, values: [...u.$setOnInsert.values] };
  });
  t.mock.method(SetupNumbers, "findOneAndUpdate", (q, u) => {
    const d = db[q.key];
    if (u.$addToSet && !d.values.includes(u.$addToSet.values)) d.values.push(u.$addToSet.values);
    if (u.$pull) d.values = d.values.filter((v) => v !== u.$pull.values);
    d.updatedByName = u.$set?.updatedByName;
    return { lean: async () => copy(d) };
  });
  return db;
};

test("number order, each once: 1, 2 … 9, 10 (not 1, 10, 2); text is tidied", () => {
  assert.deepEqual(sortSetupNumbers(["10", "2", "1", "6A", "6", "2", " ", null]), ["1", "2", "6", "6A", "10"]);
  assert.equal(cleanSetupNo("  6   A "), "6 A");
  assert.equal(cleanSetupNo(7), "7");
  assert.equal(cleanSetupNo({ $gt: "" }), "");
  assert.equal(cleanSetupNo(undefined), "");
});

test("until it is first changed each list is 1–5", async (t) => {
  store(t);
  for (const sheet of ["press", "rivet", "spm"]) assert.deepEqual(await getSetupNumbers(sheet), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(DEFAULT_SETUP_NUMBERS, ["1", "2", "3", "4", "5"]);
});

test("add: joins the list (made from 1–5 the first time), in number order", async (t) => {
  const db = store(t);
  const r = await addSetupNumber("press", " 10 ", "Sanjay");
  assert.equal(r.value, "10");
  assert.deepEqual(r.before, ["1", "2", "3", "4", "5"]);
  assert.deepEqual(r.list, ["1", "2", "3", "4", "5", "10"]);
  assert.equal(db.press.updatedByName, "Sanjay");
  assert.deepEqual((await addSetupNumber("press", "6")).list, ["1", "2", "3", "4", "5", "6", "10"]);
});

test("each process keeps its own list: a RIVET change leaves PRESS and SPM as they were", async (t) => {
  store(t, { press: ["1", "2", "3"] });
  await addSetupNumber("rivet", "R7");
  await removeSetupNumber("spm", "5");
  assert.deepEqual(await getSetupNumbers("rivet"), ["1", "2", "3", "4", "5", "R7"]);
  assert.deepEqual(await getSetupNumbers("spm"), ["1", "2", "3", "4"]);
  assert.deepEqual(await getSetupNumbers("press"), ["1", "2", "3"]);
});

test("add: refuses a blank, a repeat (any case) and a number over 40 characters", async (t) => {
  store(t, { press: ["1", "6A"] });
  assert.deepEqual(await addSetupNumber("press", "  "), { error: "Type the setup no. to add", status: 400 });
  assert.equal((await addSetupNumber("press", "6a")).error, "Setup No. 6a is already in the list");
  assert.equal((await addSetupNumber("press", "1")).error, "Setup No. 1 is already in the list");
  assert.equal((await addSetupNumber("press", "x".repeat(41))).error, "A setup no. can be at most 40 characters");
  assert.equal(SetupNumbers.findOneAndUpdate.mock.callCount(), 0);
});

test("remove: leaves the list; one not on it is a 404; removing all leaves it empty (not back to 1–5)", async (t) => {
  store(t);
  const r = await removeSetupNumber("press", "3");
  assert.deepEqual(r.list, ["1", "2", "4", "5"]);
  assert.deepEqual(await removeSetupNumber("press", "99"), { error: "Setup No. 99 is not in the list", status: 404 });
  for (const s of ["1", "2", "4", "5"]) await removeSetupNumber("press", s);
  assert.deepEqual(await getSetupNumbers("press"), []);
});

for (const [name, ctl, sheet] of [["PRESS", press, "press"], ["RIVET", rivet, "rivet"], ["SPM", spm, "spm"]]) {
  test(`${name} routes: add answers 201 with the new list and logs the list before / after; remove the same`, async (t) => {
    const db = store(t);
    const audits = t.mock.method(AuditLog, "create", async (row) => row);
    const req = { user: { roleType: "SuperAdmin", name: "Admin" }, headers: {}, body: { value: "7" }, params: {} };
    let res = response();
    await ctl.addSetupNumber(req, res);
    assert.equal(res.statusCode, 201);
    assert.deepEqual(res.payload, { isOk: true, data: ["1", "2", "3", "4", "5", "7"], value: "7", message: "Setup No. 7 added" });
    assert.deepEqual(Object.keys(db), [sheet]);
    const row = audits.mock.calls[0].arguments[0];
    assert.equal(row.sheet, sheet);
    assert.equal(row.label, `${name} Setup No. list`);
    assert.equal(row.action, "setting");
    assert.equal(row.remark, "Setup No. 7 added");
    assert.deepEqual(row.changes, [{ field: "setupNumbers", label: "Setup No. list", from: "1, 2, 3, 4, 5", to: "1, 2, 3, 4, 5, 7" }]);

    res = response();
    await ctl.addSetupNumber({ ...req, body: { value: "7" } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.payload.message, "Setup No. 7 is already in the list");

    res = response();
    await ctl.removeSetupNumber({ ...req, body: {}, params: { value: "2" } }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.payload.data, ["1", "3", "4", "5", "7"]);
    assert.equal(audits.mock.calls[1].arguments[0].remark, "Setup No. 2 removed");

    res = response();
    await ctl.getSetupNumbers({}, res);
    assert.deepEqual(res.payload, { isOk: true, data: ["1", "3", "4", "5", "7"] });
  });

  test(`${name} save: Setup No. must be on its list — but an entry keeps the number it was saved with`, async (t) => {
    store(t, { [sheet]: ["1", "2", "6"] });
    assert.equal(await ctl.setupNoError("6", null), null);
    assert.equal(await ctl.setupNoError("", null), null);
    assert.equal(await ctl.setupNoError(undefined, null), null);
    assert.match(await ctl.setupNoError("3", null), /^Setup No\. 3 is not in the list/);
    // Saved with 3 before 3 was removed: editing it still saves.
    assert.equal(await ctl.setupNoError("3", { setupNo: "3" }), null);
    // …but changing it to another removed number does not.
    assert.match(await ctl.setupNoError("4", { setupNo: "3" }), /not in the list/);
  });
}

test("RIVET and SPM entries store a Setup No. (up to 40 characters)", () => {
  for (const Model of [RivetEntry, SpmEntry]) {
    const path = Model.schema.path("setupNo");
    assert.ok(path, `${Model.modelName} has setupNo`);
    assert.equal(path.options.maxlength, 40);
    assert.equal(path.options.default, "");
  }
});
