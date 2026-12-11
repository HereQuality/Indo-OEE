const express = require("express");
const { protect, authorize } = require("../middlewares/auth.middleware");
const { requireMenuPermission } = require("../middlewares/permission.middleware");
const {
  createEmployee,
  updateEmployee,
  deleteEmployee,
  getEmployeeById,
  listAllEmployees,
  listEmployeesByParams,
  listAllEmployeesByDepartment,
  resetPassword,
} = require("../controllers/operator.controller");

const { uploadProfilePic } = require("../middlewares/upload.middleware");
const { rewriteUploadPaths } = require("../utils/fileUrl");

const router = express.Router();

const MENU_URL = "/employee-management/employee";

router.use(protect);
router.use(authorize("SuperAdmin", "Operator"));

// ── Operator Management page endpoints ──────────────────────────────────────
router.post("/", requireMenuPermission(MENU_URL, "write"), uploadProfilePic.single("profilePic"), rewriteUploadPaths, createEmployee);
router.get("/", requireMenuPermission(MENU_URL, "read"), listAllEmployees);
router.post("/search", requireMenuPermission(MENU_URL, "read"), listEmployeesByParams);
router.post("/department/:departmentId", requireMenuPermission(MENU_URL, "read"), listAllEmployeesByDepartment);

// ── Dynamic employee ID routes ────────────────────────────────────────────
router.get("/:employeeId", requireMenuPermission(MENU_URL, "read"), getEmployeeById);
router.put("/:employeeId", requireMenuPermission(MENU_URL, "write"), uploadProfilePic.single("profilePic"), rewriteUploadPaths, updateEmployee);
router.delete("/:employeeId", requireMenuPermission(MENU_URL, "write"), deleteEmployee);
router.post("/:employeeId/reset-password", requireMenuPermission(MENU_URL, "write"), resetPassword);

module.exports = router;


