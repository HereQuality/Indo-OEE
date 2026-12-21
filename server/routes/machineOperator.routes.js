const express = require("express");
const { protect, authorize } = require("../middlewares/auth.middleware");
const { requireMenuPermission } = require("../middlewares/permission.middleware");
const {
  createMachineOperator,
  updateMachineOperator,
  deleteMachineOperator,
  getMachineOperatorById,
  listMachineOperators,
  listMachineOperatorsByParams,
  operatorImportTemplate,
  importMachineOperators,
} = require("../controllers/machineOperator.controller");
const { uploadExcel } = require("../middlewares/excelUpload.middleware");

const router = express.Router();

const MENU_URL = "/production/operators";

router.use(protect);
router.use(authorize("SuperAdmin", "Operator"));

// Plain list stays open to every logged-in role — Production Data Entry's
// Operator dropdown uses it, same as Items does for its own plain list.
router.get("/", listMachineOperators);
router.post("/", requireMenuPermission(MENU_URL, "write"), createMachineOperator);
router.post("/search", requireMenuPermission(MENU_URL, "read"), listMachineOperatorsByParams);
// Excel upload, as on Machines: the template to fill, then the filled file (dryRun=true to preview).
router.get("/import/template", requireMenuPermission(MENU_URL, "write"), operatorImportTemplate);
router.post("/import", requireMenuPermission(MENU_URL, "write"), uploadExcel, importMachineOperators);
router.get("/:operatorId", requireMenuPermission(MENU_URL, "read"), getMachineOperatorById);
router.put("/:operatorId", requireMenuPermission(MENU_URL, "write"), updateMachineOperator);
router.delete("/:operatorId", requireMenuPermission(MENU_URL, "write"), deleteMachineOperator);

module.exports = router;
