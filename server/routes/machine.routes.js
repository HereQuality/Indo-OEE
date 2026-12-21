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
const { uploadExcel } = require("../middlewares/excelUpload.middleware");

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
router.post("/import", requireMenuPermission(MENU_URL, "write"), uploadExcel, importMachines);
router.get("/:machineId", requireMenuPermission(MENU_URL, "read"), getMachineById);
router.put("/:machineId", requireMenuPermission(MENU_URL, "write"), updateMachine);
router.delete("/:machineId", requireMenuPermission(MENU_URL, "write"), deleteMachine);

module.exports = router;
