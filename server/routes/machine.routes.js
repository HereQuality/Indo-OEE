const express = require("express");
const { protect, authorize } = require("../middlewares/auth.middleware");
const { requireMenuPermission } = require("../middlewares/permission.middleware");
const {
  createMachine,
  updateMachine,
  deleteMachine,
  getMachineById,
  listMachines,
  listMachineByParams,
  machineImportTemplate,
  importMachines,
} = require("../controllers/machine.controller");
const multer = require("multer");

// The Excel upload: one .xlsx (or .xls) up to 5 MB, kept in memory.
const XLSX_TYPES = ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel", "application/octet-stream"];
const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    /\.xlsx?$/i.test(file.originalname || "") || XLSX_TYPES.includes(file.mimetype)
      ? cb(null, true)
      : cb(Object.assign(new Error("Upload an Excel file (.xlsx)"), { status: 400 })),
});
const uploadOne = (req, res, next) =>
  excelUpload.single("file")(req, res, (err) => (err ? res.status(err.status || 400).json({ isOk: false, message: err.code === "LIMIT_FILE_SIZE" ? "The file is larger than 5 MB" : err.message }) : next()));

const router = express.Router();

const MENU_URL = "/production/machines";

router.use(protect);
router.use(authorize("SuperAdmin", "Operator"));

// Plain list stays open to every logged-in role — the data entry sheet
// needs it to lay out its rows.
router.get("/", listMachines);
router.post("/", requireMenuPermission(MENU_URL, "write"), createMachine);
router.post("/search", requireMenuPermission(MENU_URL, "read"), listMachineByParams);
// Excel upload: the template to fill, then the filled file (dryRun=true to preview).
router.get("/import/template", requireMenuPermission(MENU_URL, "write"), machineImportTemplate);
router.post("/import", requireMenuPermission(MENU_URL, "write"), uploadOne, importMachines);
router.get("/:machineId", requireMenuPermission(MENU_URL, "read"), getMachineById);
router.put("/:machineId", requireMenuPermission(MENU_URL, "write"), updateMachine);
router.delete("/:machineId", requireMenuPermission(MENU_URL, "write"), deleteMachine);

module.exports = router;
