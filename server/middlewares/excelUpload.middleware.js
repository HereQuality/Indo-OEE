const multer = require("multer");

/**
 * middlewares/excelUpload.middleware.js
 * ────────────────────────────
 * The master pages' Excel upload (Machines, Operators): one .xlsx (or .xls)
 * up to 5 MB in the "file" field, kept in memory. A wrong file or one that is
 * too big gets a 400 with a plain message instead of reaching the controller.
 */
const XLSX_TYPES = ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel", "application/octet-stream"];

const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    /\.xlsx?$/i.test(file.originalname || "") || XLSX_TYPES.includes(file.mimetype)
      ? cb(null, true)
      : cb(Object.assign(new Error("Upload an Excel file (.xlsx)"), { status: 400 })),
});

const uploadExcel = (req, res, next) =>
  excelUpload.single("file")(req, res, (err) => (err ? res.status(err.status || 400).json({ isOk: false, message: err.code === "LIMIT_FILE_SIZE" ? "The file is larger than 5 MB" : err.message }) : next()));

module.exports = { uploadExcel };
