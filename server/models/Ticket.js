const mongoose = require("mongoose");

/**
 * models/Ticket.js
 * ─────────────────
 * Two-tier support escalation, routed by each role's "Ticket level" (Manage
 * Role — see server/utils/supportLevel.js):
 *   - A low-level person raises a ticket → tier = "agent": it waits for the
 *     approvers (high level), who close it (solved internally) or forward it.
 *   - An approver or an owner raises their OWN ticket → tier = "admin"
 *     straight away (nobody is above them except Super Admin).
 *   - An approver FORWARDS an "agent" tier ticket up to "admin".
 *   - Super Admin only ever sees "admin" tier tickets; owners see every ticket.
 *
 * `raisedByModel`/`raisedById` and each message's `senderModel`/`senderId`
 * use Mongoose's dynamic ref (refPath) since the sender can be either an
 * Operator or the SuperAdmin (User model) — two different collections.
 */

const messageSchema = new mongoose.Schema(
  {
    senderModel: {
      type: String,
      enum: ["Operator", "User"],
      required: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      refPath: "messages.senderModel",
    },
    // Denormalized at write time so the chat thread never has to chase a
    // populate across two different collections just to show a name.
    senderName: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    attachments: [{ type: String }],
    isRead: {
      type: Boolean,
      default: false,
    },
    isSystem: {
      // Auto-generated messages ("Forwarded to Admin by X", status-change
      // notes) — styled differently in the UI, don't count toward unread.
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

const ticketSchema = new mongoose.Schema(
  {
    ticketId: {
      type: String,
      unique: true,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ["Pending", "In Progress", "Confirmation", "Resolved", "Closed"],
      default: "Pending",
    },
    priority: {
      type: String,
      enum: ["Low", "Medium", "High"],
      default: "Medium",
    },
    platform: {
      type: String,
      enum: ["Web", "App"],
      default: "Web",
    },
    tier: {
      // "agent"  -> sits in the support-agent queue
      // "admin"  -> escalated / agent-raised, SuperAdmin's queue
      type: String,
      enum: ["agent", "admin"],
      required: true,
      index: true,
    },
    attachments: [{ type: String }],

    raisedByModel: {
      type: String,
      enum: ["Operator", "User"],
      required: true,
    },
    raisedById: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      refPath: "raisedByModel",
      index: true,
    },
    raisedByName: {
      type: String,
      required: true,
      trim: true,
    },

    // Only set once an agent escalates someone else's ticket up to admin.
    forwardedByEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Operator",
      default: null,
    },
    forwardedByName: {
      type: String,
      default: null,
    },
    forwardedAt: {
      type: Date,
      default: null,
    },

    messages: [messageSchema],

    // The raiser did not accept the fix and reopened it (verifyTicket
    // "Reject"): when, who, why and how many times. The people handling it get
    // a notification and see it again in their "tickets for you" pop-up,
    // marked Reopened.
    reopenedAt: { type: Date, default: null },
    reopenedByName: { type: String, default: null },
    reopenReason: { type: String, default: "" },
    reopenCount: { type: Number, default: 0 },

    // Everyone who has opened this ticket or dismissed it in the "new tickets"
    // pop-up (Operator or User ids). The pop-up lists only tickets you're not
    // in yet, so each one is announced to you once.
    seenBy: [{ type: mongoose.Schema.Types.ObjectId }],
  },
  { timestamps: true }
);

const { getNextSequence } = require("./Counter");

// Auto-generate ticketId before saving — TKT-1001, TKT-1002, ... via an
// atomic counter (see models/Counter.js) so numbers never collide or get
// reused after a ticket is deleted.
ticketSchema.pre("save", async function () {
  if (this.isNew) {
    const seq = await getNextSequence("ticketId");
    this.ticketId = `TKT-${seq}`;
  }
});

ticketSchema.index({ tier: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model("Ticket", ticketSchema);
