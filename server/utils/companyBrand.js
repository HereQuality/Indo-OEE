"use strict";

const fs = require("node:fs");
const path = require("node:path");

/**
 * utils/companyBrand.js
 * ──────────────────────
 * The company's name and logo for the reports — the dashboard's PDF / Email
 * (controllers/dashboardReport.controller.js) and the daily / weekly summary
 * mail (jobs/summaryMail.js) — from the Company page.
 *
 *   name   the Company page's name, else "Indo Electricals"
 *   logo   the logo uploaded on the Company page, when its file is on this
 *          server and is a PNG / JPEG (what PDFKit can draw); else the
 *          built-in assets/indo-logo.png; null when neither exists
 */
const BUILT_IN_LOGO = path.resolve(__dirname, "../assets/indo-logo.png");
const UPLOADS = path.resolve(__dirname, "../uploads");
const DEFAULT_COMPANY_NAME = "Indo Electricals";

// The Company page stores the logo as a URL (".../uploads/company/x.png"); the
// file behind it is in this server's uploads folder — never outside it.
const uploadedLogoPath = (logo) => {
  if (!logo) return null;
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(String(logo), "http://local").pathname);
  } catch {
    return null;
  }
  const match = pathname.match(/\/uploads\/(.+)$/);
  if (!match) return null;
  const file = path.resolve(UPLOADS, match[1]);
  if (!file.startsWith(UPLOADS + path.sep) || !/\.(png|jpe?g)$/i.test(file)) return null;
  return fs.existsSync(file) ? file : null;
};

const companyBrand = async () => {
  let company = null;
  try {
    company = await require("../models/Company").findOne().select("name logo").lean();
  } catch {
    company = null;
  }
  return {
    name: company?.name || DEFAULT_COMPANY_NAME,
    logo: uploadedLogoPath(company?.logo) || (fs.existsSync(BUILT_IN_LOGO) ? BUILT_IN_LOGO : null),
  };
};

module.exports = { companyBrand, uploadedLogoPath, BUILT_IN_LOGO, DEFAULT_COMPANY_NAME };
