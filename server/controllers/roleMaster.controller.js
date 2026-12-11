const RoleMaster = require("../models/RoleMaster");
const OperatorRoles = require("../models/OperatorRoles");
const Operator = require("../models/Operator");
const { slugify, RESERVED_SLUGS } = require("../utils/slugify");
const { sendError, pageParams } = require("../utils/httpErrors");
const { recordAudit, plain } = require("../utils/auditTrail");
const { isAdminUser } = require("../utils/adminAccess");

// A role coded "admin" counts as Full Access until its box is saved
// (utils/adminAccess.js), so giving a role that code is itself a Full Access
// power — otherwise the Role page alone would be a way to promote yourself.
const ADMIN_CODE_DENIED = { isOk: false, message: 'Only Super Admin or a Full Access user can give a role the code "admin"' };
const setsAdminCode = (code) => String(code || "").trim().toLowerCase() === "admin";

const ROLE_FIELDS = { roleName: "Role", roleCode: "Code", roleSlug: "URL slug", isActive: "Active", remark: "Remark" };
const auditRole = (req, action, before, after, remark) =>
  recordAudit({ req, entityType: "role", entity: (after || before)?._id, label: (after || before)?.roleName || "", action, before, after, fields: ROLE_FIELDS, remark });

// Create Role
exports.createRole = async (req, res) => {
  try {
    const { roleName, roleCode, isActive, remark } = req.body;
    if (setsAdminCode(roleCode) && !(await isAdminUser(req))) return res.status(403).json(ADMIN_CODE_DENIED);

    const roleSlug = slugify(roleCode);

    if (!roleSlug) {
      return res.status(400).json({
        isOk: false,
        message: "Role code must contain at least one letter or number.",
      });
    }

    if (RESERVED_SLUGS.has(roleSlug)) {
      return res.status(400).json({
        isOk: false,
        message: `"${roleCode}" is a reserved word and can't be used as a role code. Please choose a different one.`,
      });
    }

    const existing = await RoleMaster.findOne({ roleSlug });
    if (existing) {
      return res.status(409).json({
        isOk: false,
        message: `A role with code "${roleCode}" already exists (URL /${roleSlug} is taken). Please choose a different code.`,
      });
    }

    const newRole = await RoleMaster.create({
      roleName,
      roleCode,
      isActive,
      remark,
    });

    await auditRole(req, "create", null, newRole);
    res.status(201).json({
      isOk: true,
      data: newRole,
      message: "Role created successfully",
    });
  } catch (error) {
    console.error("Error creating role:", error);
    if (error.code === 11000) {
      return res.status(409).json({ isOk: false, message: "That role code is already taken. Please choose a different one." });
    }
    sendError(res, error);
  }
};

// Update Role
exports.updateRole = async (req, res) => {
  try {
    const { roleId } = req.params;

    if (req.body.roleCode !== undefined && setsAdminCode(req.body.roleCode) && !(await isAdminUser(req))) {
      const current = await RoleMaster.findById(roleId).select("roleCode").lean();
      if (!setsAdminCode(current?.roleCode)) return res.status(403).json(ADMIN_CODE_DENIED);
    }

    if (req.body.roleCode !== undefined) {
      const roleSlug = slugify(req.body.roleCode);

      if (!roleSlug) {
        return res.status(400).json({
          isOk: false,
          message: "Role code must contain at least one letter or number.",
        });
      }

      if (RESERVED_SLUGS.has(roleSlug)) {
        return res.status(400).json({
          isOk: false,
          message: `"${req.body.roleCode}" is a reserved word and can't be used as a role code. Please choose a different one.`,
        });
      }

      const existing = await RoleMaster.findOne({ roleSlug, _id: { $ne: roleId } });
      if (existing) {
        return res.status(409).json({
          isOk: false,
          message: `A role with code "${req.body.roleCode}" already exists (URL /${roleSlug} is taken). Please choose a different code.`,
        });
      }
      req.body.roleSlug = roleSlug;
    }

    const before = await RoleMaster.findById(roleId).lean();
    const role = await RoleMaster.findOneAndUpdate(
      { _id: roleId },
      req.body,
      { new: true, runValidators: true }
    );

    if (!role) {
      return res.status(404).json({ isOk: false, message: "Role not found" });
    }
    await auditRole(req, "update", before, role);

    res.status(200).json({
      isOk: true,
      data: role,
      message: "Role updated successfully",
    });
  } catch (error) {
    console.error("Error updating role:", error);
    if (error.code === 11000) {
      return res.status(409).json({ isOk: false, message: "That role code is already taken. Please choose a different one." });
    }
    sendError(res, error);
  }
};

exports.deleteRole = async (req, res) => {
  try {
    const { roleId } = req.params;

    const role = await RoleMaster.findById(roleId);
    if (!role) {
      return res.status(404).json({ isOk: false, message: "Role not found" });
    }

    const before = plain(role);
    if (role.isActive) {
      // Soft Delete
      role.isActive = false;
      await role.save();
      await auditRole(req, "delete", before, role, "Deactivated — the role is kept and its employees can't sign in; a second delete removes it");
      return res.status(200).json({
        isOk: true,
        message: "Role deactivated — its employees can't sign in until it is reactivated",
      });
    } else {
      // Every employee needs a role to log in and route under, so one that is
      // still given to anybody (active or not) stays. The Role page shows this
      // in its "Cannot Delete Role" box, listing who has it.
      const users = await Operator.find({ roleId }).select("employeeName").lean();
      if (users.length) {
        return res.status(409).json({
          isOk: false,
          message: `The ${role.roleName} role is still given to ${users.length} ${users.length === 1 ? "employee" : "employees"}. Move them to another role before deleting it.`,
          references: users.map((u) => ({ name: u.employeeName, type: "Employee" })),
        });
      }

      // Hard Delete
      await RoleMaster.findByIdAndDelete(roleId);
      // Also delete associated permissions
      await OperatorRoles.findOneAndDelete({ roleId });
      await auditRole(req, "delete", before, null, "Removed, with its Manage Role permissions");
      return res.status(200).json({
        isOk: true,
        message: "Role deleted successfully",
      });
    }
  } catch (error) {
    console.error("Error deleting role:", error);
    sendError(res, error);
  }
};

// Get Role By Id
exports.getRoleById = async (req, res) => {
  try {
    const { roleId } = req.params;

    const role = await RoleMaster.findOne({ _id: roleId }).lean();

    if (!role) {
      return res.status(404).json({ isOk: false, message: "Role not found" });
    }

    res.status(200).json({
      isOk: true,
      data: role,
    });
  } catch (error) {
    console.error("Error fetching role:", error);
    sendError(res, error);
  }
};

// List all Roles (no pagination)
exports.listAllRoles = async (req, res) => {
  try {
    const roles = await RoleMaster.find({}).lean();

    res.status(200).json({
      isOk: true,
      data: roles,
    });
  } catch (error) {
    console.error("Error listing roles:", error);
    sendError(res, error);
  }
};

// Search / List Roles By Params (Pagination)
exports.listRoleByParams = async (req, res) => {
  try {
    const { skip = 0, per_page = 10, sorton, sortdir, match, isActive } = req.body;
    const page = pageParams(skip, per_page);

    let query = {};
    if (match) {
      // Matched as plain text, so a "(" or "*" typed in can't break the search.
      const escaped = String(match).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { roleName: { $regex: escaped, $options: "i" } },
        { roleCode: { $regex: escaped, $options: "i" } },
      ];
    }

    if (isActive !== undefined) {
      query.isActive = isActive;
    }

    let sortQuery = { createdAt: -1 };
    if (sorton && sortdir) {
      sortQuery = { [sorton]: sortdir === "desc" ? -1 : 1 };
    }

    const [totalCount, roles] = await Promise.all([
      RoleMaster.countDocuments(query),
      RoleMaster.find(query)
        .sort(sortQuery)
        .skip(page.skip)
        .limit(page.limit)
        .lean(),
    ]);

    res.status(200).json({
      isOk: true,
      data: [
        {
          count: totalCount,
          data: roles,
        },
      ],
    });
  } catch (error) {
    console.error("Error searching roles:", error);
    sendError(res, error);
  }
};
