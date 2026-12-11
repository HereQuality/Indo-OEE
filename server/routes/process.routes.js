const express = require("express");
const { getDashboardReportPdf, emailDashboardReport } = require("../controllers/dashboardReport.controller");
const { protect, authorize } = require("../middlewares/auth.middleware");
const { requireMenuPermission } = require("../middlewares/permission.middleware");
const { requireAdmin } = require("../utils/adminAccess");
const { DATA_ENTRY_PAGES } = require("../utils/processAccess");
const {
  createProcess,
  updateProcess,
  deleteProcess,
  getProcessById,
  listProcesses,
  listProcessByParams,
  getDashboardEntries,
  getShiftAccess,
  setShiftAccess,
} = require("../controllers/process.controller");

const router = express.Router();

const MENU_URL = "/production/processes";
const DASHBOARD_URL = "/production/dashboard";

router.use(protect);
router.use(authorize("SuperAdmin", "Operator"));

// The process list is read by the dashboard, every data-entry sheet (its
// machines, planned-shift lock and vendors), and the Parts / Machines /
// Operators / Vendors / Work Orders / KPI pages — so View on any of those
// opens it, not only the dashboard or the Processes master. A role with only a
// sheet ticked otherwise got a 403 here: its Machine picker then listed every
// machine in the plant and its planned-shift lookup came back empty.
const PROCESS_LIST_READERS = [
  DASHBOARD_URL,
  MENU_URL,
  ...DATA_ENTRY_PAGES,
  "/production/parts",
  "/production/items",
  "/production/machines",
  "/production/operators",
  "/production/vendors",
  "/production/work-orders",
  "/production/kpi",
];
router.get("/", requireMenuPermission(PROCESS_LIST_READERS, "read"), listProcesses);
router.get("/entries", requireMenuPermission(DASHBOARD_URL, "read"), getDashboardEntries);
// The dashboard's Efficiency Report as a PDF: download, or mail to the
// Company page's recipients (controllers/dashboardReport.controller.js).
router.get("/entries/report.pdf", requireMenuPermission(DASHBOARD_URL, "read"), getDashboardReportPdf);
// Emailing the report is for Super Admin / Full access only (downloading the PDF is open to the dashboard's readers).
router.post("/entries/report/email", requireMenuPermission(DASHBOARD_URL, "read"), requireAdmin, emailDashboardReport);

router.get("/shift-access", requireMenuPermission([DASHBOARD_URL, MENU_URL], "read"), getShiftAccess);
router.put("/shift-access", setShiftAccess);

router.post("/", requireMenuPermission(MENU_URL, "write"), createProcess);
router.post("/search", requireMenuPermission(MENU_URL, "read"), listProcessByParams);
router.get("/:processId", requireMenuPermission(MENU_URL, "read"), getProcessById);
router.put("/:processId", requireMenuPermission(MENU_URL, "write"), updateProcess);
router.delete("/:processId", requireMenuPermission(MENU_URL, "write"), deleteProcess);

module.exports = router;
