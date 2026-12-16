"use strict";
/**
 * scripts/seed.js
 *
 * One-shot seeder for a fresh database:
 *   1. The platform-owner SuperAdmin account (email/username/password below).
 *   2. Menu Groups + Menus for the HQEPL (SuperAdmin) portal:
 *      Dashboard (top-level link, right under Home), Administration
 *      (Menu Group, Menu Master, Company), Operator Management
 *      (Department/Teams/Role/Operator/Manage Role), Production (Items,
 *      Machines, Processes, Data Entry), Support.
 *      Keep these in step with seed/seedMenus.js — the safe re-runnable one.
 *   3. A Menu Group + Menu for the normal Operator portal's Home.
 *
 * Safe to re-run: every insert is upsert-by-natural-key.
 */

const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const mongoose = require("mongoose");
const connectDB = require("../config/db");

const User = require("../models/user.model");
const MenuGroupMaster = require("../models/MenuGroupMaster");
const MenuMaster = require("../models/MenuMaster");

const SUPERADMIN = {
  name: "HQEPL Admin",
  username: "hqepl",
  email: "csc@herequality.com",
  password: process.env.SEED_ADMIN_PASSWORD,
  roleType: "SuperAdmin",
};

// ── Menu groups & menus ──────────────────────────────────────────────
const EMPLOYEE_DASHBOARD_GROUP = {
  menuGroupName: "Home",
  sequence: 1,
  isLink: true,
  menuUrl: "/hqepl/home", // prefix is rewritten per-role at render time
  portal: "Both",
  icon: "Home",
};

// The process dashboards — a top-level link directly under Home.
const DASHBOARD_GROUP = {
  menuGroupName: "Dashboard",
  sequence: 2,
  isLink: true,
  menuUrl: "/hqepl/production/dashboard",
  portal: "Both",
  icon: "LayoutDashboard",
};

const ADMINISTRATION_GROUP = {
  menuGroupName: "Administration",
  sequence: 3,
  isLink: false,
  portal: "SuperAdmin",
  icon: "Settings",
};

const ADMINISTRATION_MENUS = [
  { menuName: "Menu Group", menuUrl: "/x/menu-groups", sequence: 1, icon: "FolderTree" },
  { menuName: "Menu Master", menuUrl: "/x/menus", sequence: 2, icon: "List" },
  { menuName: "Company", menuUrl: "/x/company", sequence: 3, icon: "Building2" },
];

const PRODUCTION_GROUP = {
  menuGroupName: "Production",
  sequence: 5,
  isLink: false,
  portal: "Both",
  icon: "Factory",
};

// Dashboard and Data Entry are NOT listed here — they are their own
// top-level link (DASHBOARD_GROUP below), same as
// seed/seedMenus.js. Listing either again here would recreate the exact
// duplicate sidebar entries that script's promoteMenuToLinkGroup retires.
const PRODUCTION_MENUS = [
  { menuName: "Processes", menuUrl: "/hqepl/production/processes", sequence: 1, icon: "Workflow" },
  { menuName: "Machines", menuUrl: "/hqepl/production/machines", sequence: 2, icon: "Wrench" },
  { menuName: "Parts", menuUrl: "/hqepl/production/parts", sequence: 3, icon: "Package" },
  { menuName: "Operators", menuUrl: "/hqepl/production/operators", sequence: 4, icon: "UserRound" },
  // Work Orders is retired (no process uses it any more — VMC's Work Order
  // field was dropped) — listing it here would re-activate its retired row.
];

// Data Entry is one group with a page per sheet (CNC, VMC, SPM) — see seed/seedMenus.js.
const DATA_ENTRY_GROUP = { menuGroupName: "Data Entry", sequence: 6, isLink: false, portal: "Both", icon: "FileBarChart" };
const DATA_ENTRY_MENUS = [
  { menuName: "CNC", menuUrl: "/hqepl/production/cnc-data-entry", sequence: 1, icon: "ClipboardList" },
  { menuName: "VMC", menuUrl: "/hqepl/production/vmc-data-entry", sequence: 2, icon: "ClipboardList" },
  { menuName: "SPM", menuUrl: "/hqepl/production/spm-data-entry", sequence: 3, icon: "ClipboardList" },
  { menuName: "RIVET", menuUrl: "/hqepl/production/rivet-data-entry", sequence: 4, icon: "ClipboardList" },
  { menuName: "PRESS", menuUrl: "/hqepl/production/press-data-entry", sequence: 5, icon: "ClipboardList" },
];

const EMPLOYEE_MANAGEMENT_GROUP = {
  menuGroupName: "Operator Management",
  sequence: 4,
  isLink: false,
  portal: "Both",
  icon: "Users",
};

const EMPLOYEE_MANAGEMENT_MENUS = [
  { menuName: "Company Holidays", menuUrl: "/hqepl/employee-management/company-holidays", sequence: 1, icon: "CalendarOff" },
  { menuName: "Department", menuUrl: "/hqepl/employee-management/department", sequence: 2, icon: "Building" },
  { menuName: "Teams", menuUrl: "/hqepl/teams", sequence: 3, icon: "UsersRound" },
  { menuName: "Role", menuUrl: "/hqepl/employee-management/role", sequence: 4, icon: "ShieldCheck" },
  { menuName: "Employee", menuUrl: "/hqepl/employee-management/employee", sequence: 5, icon: "User" },
  { menuName: "Manage Role", menuUrl: "/hqepl/employee-management/manage-role", sequence: 6, icon: "UserCog" },
];

// Support ticketing. Every role sees it (isLink: true, direct page — no
// submenu). What happens on it depends on the role's "Ticket level" in Manage
// Role (see server/utils/supportLevel.js):
//   - SuperAdmin: handles every ticket that reaches it (no permission row needed).
//   - Approver (high level): low-level tickets land in their queue; they close
//     them or send them on to SuperAdmin.
//   - Owner: watches every ticket; their own go straight to SuperAdmin.
//   - Low (the default): raises their own tickets, nothing else.
const SUPPORT_GROUP = {
  menuGroupName: "Support",
  sequence: 8,
  isLink: true,
  menuUrl: "/hqepl/support",
  portal: "Both",
  icon: "Headphones",
};

async function upsertGroup(def) {
  const group = await MenuGroupMaster.findOneAndUpdate(
    { menuGroupName: def.menuGroupName, portal: def.portal },
    { ...def, isActive: true },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return group;
}

async function run() {
  await connectDB();

  // ── 1. SuperAdmin user ────────────────────────────────────────────
  let admin = await User.findOne({ email: SUPERADMIN.email });
  if (!admin) {
    if (!SUPERADMIN.password) throw new Error("SEED_ADMIN_PASSWORD is not set in server/.env");
    admin = await User.create(SUPERADMIN); // pre-save hook hashes the password
    console.log(`Created SuperAdmin: ${SUPERADMIN.email} / ${SUPERADMIN.username}`);
  } else {
    console.log(`SuperAdmin already exists: ${SUPERADMIN.email} (left untouched)`);
  }

  // ── 2. HQEPL (SuperAdmin) portal menus ───────────────────────────
  // Clear old menus to prevent duplicates due to URL changes
  await MenuGroupMaster.deleteMany({});
  await MenuMaster.deleteMany({});

  await upsertGroup(DASHBOARD_GROUP);

  const adminGroup = await upsertGroup(ADMINISTRATION_GROUP);
  for (const menu of ADMINISTRATION_MENUS) {
    await MenuMaster.findOneAndUpdate(
      { menuUrl: menu.menuUrl },
      {
        menuName: menu.menuName,
        menuGroup: adminGroup._id,
        menuUrl: menu.menuUrl,
        sequence: menu.sequence,
        icon: menu.icon,
        isActive: true,
        isParent: false,
        parentMenu: null,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }
  
  const productionGroup = await upsertGroup(PRODUCTION_GROUP);
  for (const menu of PRODUCTION_MENUS) {
    await MenuMaster.findOneAndUpdate(
      { menuUrl: menu.menuUrl },
      {
        menuName: menu.menuName,
        menuGroup: productionGroup._id,
        menuUrl: menu.menuUrl,
        sequence: menu.sequence,
        icon: menu.icon,
        isActive: true,
        isParent: false,
        parentMenu: null,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }

  const dataEntryGroup = await upsertGroup(DATA_ENTRY_GROUP);
  for (const menu of DATA_ENTRY_MENUS) {
    await MenuMaster.findOneAndUpdate(
      { menuUrl: menu.menuUrl },
      { ...menu, menuGroup: dataEntryGroup._id, isActive: true, isParent: false, parentMenu: null },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }

  const empMgmtGroup = await upsertGroup(EMPLOYEE_MANAGEMENT_GROUP);

  for (const menu of EMPLOYEE_MANAGEMENT_MENUS) {
    await MenuMaster.findOneAndUpdate(
      { menuUrl: menu.menuUrl },
      {
        menuName: menu.menuName,
        menuGroup: empMgmtGroup._id,
        menuUrl: menu.menuUrl,
        sequence: menu.sequence,
        icon: menu.icon,
        isActive: true,
        isParent: false,
        parentMenu: null,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }

  // Add Support as a direct link group
  await upsertGroup(SUPPORT_GROUP);

  console.log("Seeded HQEPL menu groups + Operator Management menus.");

  // ── 3. Normal Operator portal dashboard ──────────────────────────
  await upsertGroup(EMPLOYEE_DASHBOARD_GROUP);
  console.log("Seeded Operator portal dashboard menu group.");

  console.log("\nDone. Login with:");
  console.log(`  username: ${SUPERADMIN.username}`);
  console.log(`  email:    ${SUPERADMIN.email}`);
  console.log(`  password: ${SUPERADMIN.password}`);

  await mongoose.connection.close();
  process.exit(0);
}

run().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
