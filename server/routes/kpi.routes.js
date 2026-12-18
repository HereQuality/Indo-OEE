const express = require("express");
const { protect, authorize } = require("../middlewares/auth.middleware");
const { requireMenuPermission } = require("../middlewares/permission.middleware");
const {
  listObjectives,
  exportObjectives,
  createObjective,
  bulkCreateObjectives,
  saveMonthlyValues,
  carryPlan,
  applyCarry,
  updateObjective,
  deleteObjective,
  importObjectives,
  importCompanyHistory,
  saveCompanyMonthly,
  companySummary,
  saveCompanyFigures,
  saveCompanyFigureUnit,
  createCompanyObjective,
  updateCompanyObjective,
  deleteCompanyObjective,
  getDepartmentAccess,
  saveDepartmentAccess,
  hideDepartment,
} = require("../controllers/kpi.controller");

const router = express.Router();

// The two Data Entry pages (seed/seedMenus.js).
const KPI_URL = "/production/kpi";
const COMPANY_URL = "/production/company-objective";

router.use(protect);
router.use(authorize("SuperAdmin", "Operator"));

router.get("/objectives", requireMenuPermission(KPI_URL, "read"), listObjectives);
// The KPI downloads (sheet Excel, Figures by month Excel / PDF) — the same file on the website and the app.
router.get("/objectives/export", requireMenuPermission(KPI_URL, "read"), exportObjectives);
router.post("/objectives", requireMenuPermission(KPI_URL, "write"), createObjective);
// Add many objectives of one department at once (KPI › Add Objective).
router.post("/objectives/bulk", requireMenuPermission(KPI_URL, "write"), bulkCreateObjectives);
// The figures typed on the KPI sheet grid.
router.put("/objectives/monthly", requireMenuPermission(KPI_URL, "write"), saveMonthlyValues);
// Copy last year's objectives (targets kept, no figures) into the year.
router.get("/objectives/carry", requireMenuPermission(KPI_URL, "read"), carryPlan);
router.post("/objectives/carry", requireMenuPermission(KPI_URL, "write"), applyCarry);
router.post("/objectives/import", requireMenuPermission(KPI_URL, "write"), importObjectives);
router.put("/objectives/:id", requireMenuPermission(KPI_URL, "write"), updateObjective);
router.delete("/objectives/:id", requireMenuPermission(KPI_URL, "write"), deleteObjective);
// KPI › Who can see: which logins see a department's KPI (Super Admin / Full access only).
router.get("/departments/:id/access", requireMenuPermission(KPI_URL, "read"), getDepartmentAccess);
router.put("/departments/:id/access", requireMenuPermission(KPI_URL, "read"), saveDepartmentAccess);
// Delete Department on the KPI page: off this login's page only.
router.post("/departments/:id/hide", requireMenuPermission(KPI_URL, "write"), hideDepartment);

router.get("/company", requireMenuPermission(COMPANY_URL, "read"), companySummary);
router.post("/company", requireMenuPermission(COMPANY_URL, "write"), createCompanyObjective);
router.post("/company/import", requireMenuPermission(COMPANY_URL, "write"), importCompanyHistory);
router.put("/company/monthly", requireMenuPermission(COMPANY_URL, "write"), saveCompanyMonthly);
router.put("/company/monthly/bulk", requireMenuPermission(COMPANY_URL, "write"), saveCompanyFigures);
router.put("/company/figures/:key", requireMenuPermission(COMPANY_URL, "write"), saveCompanyFigureUnit);
router.put("/company/:id", requireMenuPermission(COMPANY_URL, "write"), updateCompanyObjective);
router.delete("/company/:id", requireMenuPermission(COMPANY_URL, "write"), deleteCompanyObjective);

module.exports = router;
