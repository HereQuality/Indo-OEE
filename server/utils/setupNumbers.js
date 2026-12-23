const SetupNumbers = require("../models/SetupNumbers");
const { recordAudit } = require("./auditTrail");
const { actorOf } = require("./adminAccess");

/**
 * utils/setupNumbers.js
 * ───────────────────────
 * The Setup No. list of the PRESS, RIVET and SPM entry forms
 * (models/SetupNumbers.js): read it, add a number, remove one. Each process has
 * its own list (keyed by its sheet: "press", "rivet", "spm"), one for the whole
 * company; until a list is first changed it is 1–5.
 *
 *  - A number is any short text (up to SETUP_NO_MAX characters, spaces tidied),
 *    so "6", "10" or "6A" all work. The same number twice — "6a" and "6A"
 *    count as the same — is refused.
 *  - A list always reads in number order: 1, 2, … 9, 10, 11 (not 1, 10, 11, 2).
 *  - Removing a number only stops it being offered; saved entries keep theirs
 *    (setupNoError lets an entry keep the number it was saved with).
 *
 * setupNumberRoutes(sheet, label) gives a sheet controller its three handlers
 * (GET / POST / DELETE …/setup-numbers) and the save-time check.
 */

const DEFAULT_SETUP_NUMBERS = ["1", "2", "3", "4", "5"];
const SETUP_NO_MAX = 40;
const MAX_SETUP_NUMBERS = 100;

// Number order, each once, blanks dropped.
const sortSetupNumbers = (list) =>
  [...new Set((list || []).map((s) => String(s ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }));

// What was typed, tidied: text or a number only, inner spaces collapsed.
const cleanSetupNo = (raw) => (typeof raw === "string" || typeof raw === "number" ? String(raw).replace(/\s+/g, " ").trim() : "");

const getSetupNumbers = async (sheet) => {
  const doc = await SetupNumbers.findOne({ key: sheet }).select("values").lean();
  return sortSetupNumbers(doc ? doc.values : DEFAULT_SETUP_NUMBERS);
};

// The record, made with 1–5 the first time the sheet's list changes. Two first
// changes at once both upsert; the loser's duplicate-key error is harmless.
const ensureList = async (sheet) => {
  try {
    await SetupNumbers.updateOne({ key: sheet }, { $setOnInsert: { values: DEFAULT_SETUP_NUMBERS } }, { upsert: true });
  } catch (error) {
    if (error?.code !== 11000) throw error;
  }
};

// → { value, before, list } or { error, status }.
const addSetupNumber = async (sheet, raw, byName = "") => {
  const value = cleanSetupNo(raw);
  if (!value) return { error: "Type the setup no. to add", status: 400 };
  if (value.length > SETUP_NO_MAX) return { error: `A setup no. can be at most ${SETUP_NO_MAX} characters`, status: 400 };
  const before = await getSetupNumbers(sheet);
  if (before.some((s) => s.toLowerCase() === value.toLowerCase())) return { error: `Setup No. ${value} is already in the list`, status: 400 };
  if (before.length >= MAX_SETUP_NUMBERS) return { error: `The list can hold at most ${MAX_SETUP_NUMBERS} setup numbers. Remove one first.`, status: 400 };
  await ensureList(sheet);
  const doc = await SetupNumbers.findOneAndUpdate({ key: sheet }, { $addToSet: { values: value }, $set: { updatedByName: byName } }, { new: true }).lean();
  return { value, before, list: sortSetupNumbers(doc?.values) };
};

// → { value, before, list } or { error, status }.
const removeSetupNumber = async (sheet, raw, byName = "") => {
  const value = cleanSetupNo(raw);
  if (!value) return { error: "Pick the setup no. to remove", status: 400 };
  const before = await getSetupNumbers(sheet);
  const match = before.find((s) => s === value) ?? before.find((s) => s.toLowerCase() === value.toLowerCase());
  if (!match) return { error: `Setup No. ${value} is not in the list`, status: 404 };
  await ensureList(sheet);
  const doc = await SetupNumbers.findOneAndUpdate({ key: sheet }, { $pull: { values: match }, $set: { updatedByName: byName } }, { new: true }).lean();
  return { value: match, before, list: sortSetupNumbers(doc?.values) };
};

// Setup No. on a save must be on the sheet's list — or be the number this entry
// already has, so an entry saved before its number was removed can still be
// edited and saved. Null = fine.
const setupNoError = async (sheet, raw, existing) => {
  if (raw === undefined || raw === null || typeof raw === "object") return null; // the sheet's buildFields reports a non-text value
  const value = String(raw).trim();
  if (!value || value === String(existing?.setupNo ?? "").trim()) return null;
  if ((await getSetupNumbers(sheet)).includes(value)) return null;
  return `Setup No. ${value} is not in the list. Pick one from the list, or add it with "+ Add new" at the foot of the list.`;
};

// A sheet controller's Setup No. handlers. `label` names the process in the
// audit log ("PRESS Setup No. list").
const setupNumberRoutes = (sheet, label) => {
  // The change, in the audit log: the list before and after.
  const log = (req, r, what) =>
    recordAudit({
      req,
      entityType: "entry",
      sheet,
      label: `${label} Setup No. list`,
      action: "setting",
      changes: [{ field: "setupNumbers", label: "Setup No. list", from: r.before.join(", ") || null, to: r.list.join(", ") || null }],
      remark: `Setup No. ${r.value} ${what}`,
    });

  const fail = (res, what, error) => {
    console.error(`Error ${what} a ${label} Setup No.:`, error);
    res.status(500).json({ isOk: false, message: error.message });
  };

  return {
    // GET …/setup-numbers — the list the form offers, in number order.
    getSetupNumbers: async (req, res) => {
      try {
        res.status(200).json({ isOk: true, data: await getSetupNumbers(sheet) });
      } catch (error) {
        fail(res, "reading", error);
      }
    },
    // POST …/setup-numbers { value } — "+ Add new" at the foot of the list.
    addSetupNumber: async (req, res) => {
      try {
        const who = await actorOf(req);
        const r = await addSetupNumber(sheet, req.body?.value, who.name);
        if (r.error) return res.status(r.status || 400).json({ isOk: false, message: r.error });
        await log(req, r, "added");
        res.status(201).json({ isOk: true, data: r.list, value: r.value, message: `Setup No. ${r.value} added` });
      } catch (error) {
        fail(res, "adding", error);
      }
    },
    // DELETE …/setup-numbers/:value — "Remove existing". Entries already saved
    // with the number keep it.
    removeSetupNumber: async (req, res) => {
      try {
        const who = await actorOf(req);
        const r = await removeSetupNumber(sheet, req.params.value, who.name);
        if (r.error) return res.status(r.status || 400).json({ isOk: false, message: r.error });
        await log(req, r, "removed");
        res.status(200).json({ isOk: true, data: r.list, value: r.value, message: `Setup No. ${r.value} removed` });
      } catch (error) {
        fail(res, "removing", error);
      }
    },
    setupNoError: (raw, existing) => setupNoError(sheet, raw, existing),
  };
};

module.exports = {
  DEFAULT_SETUP_NUMBERS,
  SETUP_NO_MAX,
  MAX_SETUP_NUMBERS,
  sortSetupNumbers,
  cleanSetupNo,
  getSetupNumbers,
  addSetupNumber,
  removeSetupNumber,
  setupNoError,
  setupNumberRoutes,
};
