const express = require("express");
const { protect, authorize } = require("../middlewares/auth.middleware");
const { requireReviewer } = require("../utils/reviewAccess");
const { getAccess, myReminders, listReviews, decide, reopen, applyShift, listLogs } = require("../controllers/oeeReview.controller");

const router = express.Router();

router.use(protect);
router.use(authorize("SuperAdmin", "Operator"));

// Anyone logged in may ask whether they can review; everything else is for a
// reviewer — Admin / Super Admin, or a process's OEE review approver (who is
// then held to that process's entries inside each handler).
router.get("/access", getAccess);
// The "approval pending" reminders this person was sent, still waiting — the login pop-up.
router.get("/reminders", myReminders);
router.get("/", requireReviewer, listReviews);
router.get("/logs", requireReviewer, listLogs);
router.put("/:sheet/:id", requireReviewer, decide);
// Whoever saved a rejected entry (checked in the handler), or one of its reviewers.
router.put("/:sheet/:id/reopen", reopen);
// Bring one earlier entry onto the process's current Planned Operator Shift.
router.put("/:sheet/:id/shift", requireReviewer, applyShift);

module.exports = router;
