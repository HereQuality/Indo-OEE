const MenuMaster = require("../models/MenuMaster");
const MenuGroupMaster = require("../models/MenuGroupMaster");
const OperatorRoles = require("../models/OperatorRoles");
const { recordAudit, nameMap, plain } = require("../utils/auditTrail");
const { reviewScopeOf } = require("../utils/reviewAccess");

// The audit trail's view of a menu: its group and parent by name.
const MENU_FIELDS = { menuName: "Menu", menuGroup: "Menu Group", menuUrl: "URL", sequence: "Sequence", isActive: "Active", isParent: "Is a parent", parentMenu: "Parent menu", icon: "Icon" };
const menuView = async (m) => {
  if (!m) return {};
  const o = plain(m);
  const [groups, parents] = await Promise.all([nameMap(MenuGroupMaster, [o.menuGroup], "menuGroupName"), nameMap(MenuMaster, [o.parentMenu], "menuName")]);
  return { ...o, menuGroup: o.menuGroup ? groups[String(o.menuGroup)] || String(o.menuGroup) : null, parentMenu: o.parentMenu ? parents[String(o.parentMenu)] || String(o.parentMenu) : null };
};
const auditMenu = async (req, action, before, after, remark) =>
  recordAudit({ req, entityType: "menu", entity: (after || before)?._id, label: (after || before)?.menuName || "", action, before: await menuView(before), after: await menuView(after), fields: MENU_FIELDS, remark });

exports.createMenuMaster = async (req, res) => {
  try {
    const { menuName, menuGroup, menuUrl, sequence, isActive, isParent, parentMenu, icon } = req.body;
    console.log("Received createMenuMaster data:", req.body);

    const menuMaster = await MenuMaster.create({
      menuName,
      menuGroup,
      menuUrl,
      sequence,
      isActive,
      isParent: isParent || false,
      parentMenu: parentMenu || null,
      icon: icon || "",
    });

    await auditMenu(req, "create", null, menuMaster);
    res.status(201).json({
      isOk: true,
      message: "Menu master created successfully",
      data: menuMaster,
    });
  } catch (error) {
    console.log("Error in createMenuMaster:", error);
    res.status(500).json({
      isOk: false,
      message: "Error creating menu master",
      error: error.message,
    });
  }
};

exports.getAllMenuMasters = async (req, res) => {
  try {
    const menuMasters = await MenuMaster.find({ isActive: true }).lean();
    res.status(200).json({
      isOk: true,
      message: "Menu masters fetched successfully",
      data: menuMasters,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({
      isOk: false,
      message: "Error fetching menu masters",
      error: error.message,
    });
  }
};

exports.updateMenuMaster = async (req, res) => {
  try {
    const { menuMasterId } = req.params;
    const { menuName, menuGroup, menuUrl, sequence, isActive, isParent, parentMenu, icon } = req.body;
    console.log("Received updateMenuMaster data:", req.body);

    const before = await MenuMaster.findById(menuMasterId).lean();
    const menuMaster = await MenuMaster.findByIdAndUpdate(
      menuMasterId,
      {
        menuName,
        menuGroup,
        menuUrl,
        sequence,
        isActive,
        isParent: isParent || false,
        parentMenu: parentMenu || null,
        icon: icon || "",
      },
      { new: true }
    );
    if (menuMaster) await auditMenu(req, "update", before, menuMaster);

    res.status(200).json({
      isOk: true,
      message: "Menu master updated successfully",
      data: menuMaster,
    });
  } catch (error) {
    console.log("Error in updateMenuMaster:", error);
    res.status(500).json({
      isOk: false,
      message: "Error updating menu master",
      error: error.message,
    });
  }
};

exports.deleteMenuMaster = async (req, res) => {
  try {
    const { menuMasterId } = req.params;
    console.log("Deleting menu master with ID:", menuMasterId);

    const menuMaster = await MenuMaster.findById(menuMasterId);
    if (!menuMaster) {
      return res.status(404).json({ isOk: false, message: "Menu master not found" });
    }

    const before = menuMaster.toObject();
    if (menuMaster.isActive) {
      // Soft Delete
      menuMaster.isActive = false;
      await menuMaster.save();
      await auditMenu(req, "delete", before, menuMaster, "Deactivated — the menu is kept; a second delete removes it");
      return res.status(200).json({
        isOk: true,
        message: "Menu master deactivated successfully",
        data: menuMaster,
      });
    } else {
      // Hard Delete
      await MenuMaster.findByIdAndDelete(menuMasterId);
      await auditMenu(req, "delete", before, null, "Removed");
      return res.status(200).json({
        isOk: true,
        message: "Menu master deleted successfully",
      });
    }
  } catch (error) {
    console.log("Error in deleteMenuMaster:", error);
    res.status(500).json({
      isOk: false,
      message: "Error deleting menu master",
      error: error.message,
    });
  }
};

exports.getMenuMasterById = async (req, res) => {
  try {
    const { menuMasterId } = req.params;
    const menuMaster = await MenuMaster.findById(menuMasterId).populate("menuGroup").lean();
    res.status(200).json({
      isOk: true,
      message: "Menu master fetched successfully",
      data: menuMaster,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({
      isOk: false,
      message: "Error fetching menu master",
      error: error.message,
    });
  }
};

exports.listMenuMasterByParams = async (req, res) => {
  try {
    let { skip, per_page, sorton, sortdir, match, isActive } = req.body;

    let matchCondition = {};
    if (isActive !== undefined && isActive !== null && isActive !== "") {
      matchCondition.isActive = isActive;
    }

    // The search and the sort run after the group is looked up, so the Menu
    // Group column (its name, which only exists from here on) can be searched
    // and sorted like the others.
    let searchStage = [];
    if (match) {
      // Matched as plain text, so a "(" or "*" typed in can't break the search.
      const escaped = String(match).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      searchStage = [
        {
          $match: {
            $or: [
              { menuName: { $regex: escaped, $options: "i" } },
              { "menuGroup.menuGroupName": { $regex: escaped, $options: "i" } },
              { menuUrl: { $regex: escaped, $options: "i" } },
            ],
          },
        },
      ];
    }

    let sort = { createdAt: -1 };
    if (sorton && sortdir) {
      sort = { [sorton === "menuGroup" ? "menuGroup.menuGroupName" : sorton]: sortdir === "desc" ? -1 : 1 };
    }

    const query = [
      { $match: matchCondition },
      {
        $lookup: {
          from: "menugroupmasters",
          localField: "menuGroup",
          foreignField: "_id",
          as: "menuGroup",
        },
      },
      {
        $unwind: {
          path: "$menuGroup",
          preserveNullAndEmptyArrays: true,
        },
      },
      ...searchStage,
      { $sort: sort },
      {
        $project: {
          menuName: 1,
          menuGroup: "$menuGroup.menuGroupName",
          menuUrl: 1,
          sequence: 1,
          isActive: 1,
          icon: 1,
        },
      },
      {
        $facet: {
          stage1: [{ $group: { _id: null, count: { $sum: 1 } } }],
          stage2: [{ $skip: skip || 0 }, { $limit: per_page || 10 }],
        },
      },
      { $unwind: "$stage1" },
      {
        $project: {
          count: "$stage1.count",
          data: "$stage2",
        },
      },
    ];

    const list = await MenuMaster.aggregate(query);

    return res.status(200).json({
      isOk: true,
      data: list,
      status: 200,
    });
  } catch (error) {
    console.error("Error:", error);
    return res.status(500).json({
      isOk: false,
      message: error.message,
      status: 500,
    });
  }
};

// The OEE Review page's URL, however it is prefixed ("/hqepl/production/oee-review").
const REVIEW_PAGE_RE = /\/production\/oee-review\/?$/;

exports.getMenuByGroups = async (req, res) => {
  try {
    // SuperAdmin authors the global menu tree, so they always see
    // everything (that's what the Menu Master / Menu Group screens
    // manage). An Operator only sees the subset of menus/menu-groups
    // their specific Role has been explicitly granted "read" access to
    // (Operator Management > Manage Role). If an Operator's role has no
    // permissions configured yet, they see nothing — safer default than
    // silently showing everything.
    let allowedMenuIds = null; // null = no restriction (SuperAdmin)
    let readableGroupIds = null; // null = no restriction (non-Operator)

    if (req.user && req.user.roleType === "Operator" && req.user.roleId) {
      const roleDoc = await OperatorRoles.findOne({
        roleId: req.user.roleId,
        isActive: true,
      });

      const readableMenuIds = new Set();
      readableGroupIds = new Set();
      (roleDoc?.roles || []).forEach((perm) => {
        if (perm.view && perm.menuId) readableMenuIds.add(perm.menuId.toString());
        if (perm.view && perm.menuGroupId) readableGroupIds.add(perm.menuGroupId.toString());
      });

      allowedMenuIds = readableMenuIds;

      // A process's OEE review approver (Process.reviewApprovers, picked in
      // Process Master) gets the OEE Review page on their own, with no Manage
      // Role tick — the held entries of their process go to them there.
      if ((await reviewScopeOf(req)).canReview) {
        const [reviewMenus, reviewGroups] = await Promise.all([
          MenuMaster.find({ menuUrl: REVIEW_PAGE_RE, isActive: true }).select("_id").lean(),
          MenuGroupMaster.find({ menuUrl: REVIEW_PAGE_RE, isLink: true }).select("_id").lean(),
        ]);
        reviewMenus.forEach((m) => readableMenuIds.add(String(m._id)));
        reviewGroups.forEach((g) => readableGroupIds.add(String(g._id)));
      }
    }

    const isAllowed = (menuId) => !allowedMenuIds || allowedMenuIds.has(menuId.toString());
    const isGroupAllowed = (groupId) => !readableGroupIds || readableGroupIds.has(groupId.toString());

    // Which portal is this request for? SuperAdmin only ever browses the
    // SuperAdmin portal; every Operator (whatever role they were given,
    // including a client's own top "Admin" role) is in the Operator
    // portal. A group only shows up if it's scoped to that portal (or to
    // "Both") — that's what separates the two sidebars; the Manage Role
    // filter above only limits *which* menus within a group an
    // individual role can see, not which groups exist in each portal.
    const currentPortal = req.user && req.user.roleType !== "SuperAdmin" ? "Operator" : "SuperAdmin";
    const isInPortal = (group) => {
      const groupPortal = group.portal || "Both"; // treat missing/null/"" as unrestricted
      return groupPortal === "Both" || groupPortal === currentPortal;
    };

    // Administration is a Super Admin group, but its Logs page may be given to
    // a role in Manage Role (routes/auditTrail.routes.js lets a ticked role
    // read it). So an Operator still gets that group — cut down to the pages
    // listed here, and only those their role is ticked for. Without this a
    // ticked role never saw Logs in its menu, and the page sent it to
    // /no-access. Menu Group / Menu Master / Company / Backups stay Super Admin's.
    const OPERATOR_PAGES_IN_ADMIN_GROUPS = [/\/logs$/];
    const isOperatorPage = (menu) => OPERATOR_PAGES_IN_ADMIN_GROUPS.some((re) => re.test(String(menu.menuUrl || "").split("?")[0].replace(/\/+$/, "")));
    const menuGroups = (await MenuGroupMaster.find({ isActive: true }).sort({ sequence: 1 }).lean())
      .filter((group) => isInPortal(group) || (currentPortal === "Operator" && !group.isLink))
      .map((group) => ({ ...group, _operatorSubset: !isInPortal(group) }));
    const result = [];

    const buildMenuTree = async (parentId = null) => {
      const menus = await MenuMaster.find({
        parentMenu: parentId,
        isActive: true,
      }).sort({ sequence: 1 }).lean();

      const menuItems = [];
      for (const menu of menus) {
        const hasChildren = await MenuMaster.exists({
          parentMenu: menu._id,
          isActive: true,
        });

        const children = hasChildren ? await buildMenuTree(menu._id) : [];

        // Keep this item if it's directly authorized, or if it has at
        // least one authorized descendant (so parent items stay visible
        // when only some of their children are granted to the role).
        if (!isAllowed(menu._id) && children.length === 0) {
          continue;
        }

        const menuItem = {
          id: menu._id,
          name: menu.menuName,
          url: menu.menuUrl || "#",
          sequence: menu.sequence,
          isParent: !!hasChildren,
          icon: menu.icon,
        };

        if (hasChildren) {
          menuItem.children = children;
        }
        menuItems.push(menuItem);
      }
      return menuItems;
    };

    for (const group of menuGroups) {
      if (group.isLink) {
        // Direct-link groups (e.g. "Dashboard") are core navigation and
        // always visible to SuperAdmin, but for an Operator they're
        // gated by Manage Role just like any other menu item — only
        // shown if their role was explicitly granted read access to
        // this group via its menuGroupId.
        if (!isGroupAllowed(group._id)) {
          continue;
        }
        result.push({
          groupId: group._id,
          groupName: group.menuGroupName,
          sequence: group.sequence,
          isLink: true,
          url: group.menuUrl,
          icon: group.icon,
          menus: [],
        });
        continue;
      }

      const topLevelMenus = (await MenuMaster.find({
        menuGroup: group._id,
        isActive: true,
        $or: [{ parentMenu: null }, { parentMenu: { $exists: false } }],
      }).sort({ sequence: 1 }).lean()).filter((menu) => !group._operatorSubset || isOperatorPage(menu));

      const processedMenus = [];
      for (const menu of topLevelMenus) {
        const hasChildren = await MenuMaster.exists({
          parentMenu: menu._id,
          isActive: true,
        });

        const children = hasChildren ? await buildMenuTree(menu._id) : [];

        if (!isAllowed(menu._id) && children.length === 0) {
          continue;
        }

        const menuItem = {
          id: menu._id,
          name: menu.menuName,
          url: menu.menuUrl,
          sequence: menu.sequence,
          isParent: !!hasChildren,
          icon: menu.icon,
        };

        if (hasChildren) {
          menuItem.children = children;
        }
        processedMenus.push(menuItem);
      }

      // Drop the whole group once filtered down to nothing — an empty
      // "Operator Management" heading with no visible items underneath
      // would be confusing in the sidebar.
      if (processedMenus.length > 0) {
        result.push({
          groupId: group._id,
          groupName: group.menuGroupName,
          sequence: group.sequence,
          isLink: false,
          icon: group.icon,
          menus: processedMenus,
        });
      }
    }
    res.status(200).json({
      isOk: true,
      message: "Menus by groups fetched successfully",
      data: result,
    });
  } catch (error) {
    console.log("Error in getMenuByGroups:", error);
    res.status(500).json({
      isOk: false,
      message: "Error fetching menus by groups",
      error: error.message,
    });
  }
};
exports.getMenuTest = async (req, res) => {
  try {
    const testData = [
      {
        groupId: "1",
        groupName: "Test Group 1",
        sequence: 1,
        menus: [
          {
            id: "1",
            name: "Test Menu 1",
            url: "/test1",
            sequence: 1,
          },
        ],
      },
    ];
    res.status(200).json({
      isOk: true,
      message: "Test menus fetched successfully",
      data: testData,
    });
  } catch (error) {
    console.log(error);
    res.status(500).json({
      isOk: false,
      message: "Error fetching test menus",
      error: error.message,
    });
  }
};
