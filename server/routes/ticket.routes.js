"use strict";

const express = require("express");
const {
  createTicket,
  getTickets,
  getTicketDetails,
  replyToTicket,
  forwardTicket,
  startProgress,
  askForConfirmation,
  verifyTicket,
  deleteTicket,
  markMessagesAsRead,
  getUnreadTicketCount,
} = require("../controllers/ticket.controller");
const { protect } = require("../middlewares/auth.middleware");
const { uploadTicketAttachments } = require("../middlewares/upload.middleware");
const { rewriteUploadPaths } = require("../utils/fileUrl");

const { requireMenuPermission } = require("../middlewares/permission.middleware");

const router = express.Router();

// Support is a page in Manage Role ("/hqepl/support"): a role without it has
// no business with tickets. Each ticket's own checks (raised by me / I'm the
// support agent) still apply on top. Super Admin always passes.
const SUPPORT_URL = "/support";
const supportAccess = requireMenuPermission(SUPPORT_URL, "read");
// The header asks for the unread count on every page — a role without
// Support simply has none, rather than an error each time.
const unreadOrZero = (req, res, next) => supportAccess(req, res, (err) => (err ? res.json({ isOk: true, unreadCount: 0 }) : next()));

router.use(protect);

router.get("/unread-count", unreadOrZero, getUnreadTicketCount);
router.use(supportAccess);
router.get("/", getTickets);
router.post("/", uploadTicketAttachments.array("attachments", 5), rewriteUploadPaths, createTicket);
router.get("/:id", getTicketDetails);
router.post("/:id/reply", uploadTicketAttachments.array("attachments", 5), rewriteUploadPaths, replyToTicket);
router.post("/:id/forward", forwardTicket);
router.post("/:id/start-progress", startProgress);
router.post("/:id/ask-confirmation", askForConfirmation);
router.post("/:id/verify", verifyTicket);
router.patch("/:id/read", markMessagesAsRead);
router.delete("/:id", deleteTicket);

module.exports = router;
