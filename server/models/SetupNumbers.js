const mongoose = require("mongoose");

/**
 * models/SetupNumbers.js
 * ────────────────────────
 * The Setup No. choices an entry form offers — one record per process sheet
 * (key "press", "rivet", "spm"), each one list for the whole company, so every
 * login sees the same. Added to and removed from with the "+ Add new" /
 * "Remove existing" buttons at the foot of the form's Setup No. list
 * (utils/setupNumbers.js). Until a sheet's list is first changed there is no
 * record and it is 1–5.
 *
 * Removing a number only stops it being offered: entries already saved with it
 * keep it.
 */
const SetupNumbersSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, trim: true },
    values: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] },
    updatedByName: { type: String, trim: true, default: "" },
  },
  { timestamps: true },
);

module.exports = mongoose.model("SetupNumbers", SetupNumbersSchema);
