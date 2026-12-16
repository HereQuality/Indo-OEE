const mongoose = require("mongoose");

const DepartmentSchema = new mongoose.Schema(
  {
    departmentName: {
      type: String,
      required: true,
      trim: true,
    },
    departmentCode: {
      type: String,
      required: false,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
    remark: {
      type: String,
      trim: true,
      maxlength: 200,
    },
    // KPI › Who can see: logins that see this department's KPI on top of the
    // people whose Employee record is in it. Super Admin / Full access see all.
    kpiViewerIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "Operator",
    }],
    // KPI › Who can edit: logins that may change its objectives and figures
    // (they see it too). Manage Role permissions still apply on top.
    kpiEditorIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "Operator",
    }],
    // KPI › Delete Department: the logins (User or Operator ids) that took it off
    // their own KPI page. Only theirs — everyone else still sees it.
    kpiHiddenFor: [{ type: mongoose.Schema.Types.ObjectId }],
  },
  { timestamps: true },
);

DepartmentSchema.index({ kpiViewerIds: 1 });
DepartmentSchema.index({ kpiEditorIds: 1 });

module.exports = mongoose.model("Department", DepartmentSchema);
