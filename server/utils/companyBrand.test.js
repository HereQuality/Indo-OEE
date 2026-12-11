"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { uploadedLogoPath, DEFAULT_COMPANY_NAME } = require("./companyBrand");
const { isWorkerProcess, DATA_ENTRY_PAGES } = require("./processAccess");

test("the Company page's logo is read only from this server's uploads folder, and only PNG / JPEG", () => {
  assert.equal(uploadedLogoPath(""), null);
  assert.equal(uploadedLogoPath("http://x/uploads/company/missing.png"), null, "a file that isn't here");
  assert.equal(uploadedLogoPath("http://x/uploads/../.env"), null, "no climbing out");
  assert.equal(uploadedLogoPath("http://x/uploads/company/%2e%2e/%2e%2e/.env"), null, "not even encoded");
  assert.equal(uploadedLogoPath("http://x/uploads/company/logo.svg"), null, "PDFKit can't draw SVG");
  assert.equal(DEFAULT_COMPANY_NAME, "Indo Electricals");
});

test("reports say Workers for the processes kept per worker, Machines for the rest", () => {
  for (const name of ["RUBBER", "AFTER POWDER COATING", "BEFORE POWDER COATING", "FINAL ASSEMBLY", "PRINTING", "RAW CASTING", "MODULAR FRAME ASSEMBLY"]) {
    assert.equal(isWorkerProcess({ processName: name }), true, name);
  }
  for (const name of ["CNC", "VMC", "PRESS", "SPRING FOR PINS", "INJECTION MOULDING", "MODULAR FRAME DRILLING", "EMBOSSING"]) {
    assert.equal(isWorkerProcess({ processName: name }), false, name);
  }
  // A linked page wins over the name.
  assert.equal(isWorkerProcess({ processName: "RUBBER", dataEntryMenu: "/hqepl/production/vmc-data-entry" }), false);
  assert.equal(isWorkerProcess(null), false);
  // Every sheet's page can read the process list (routes/process.routes.js).
  assert.equal(DATA_ENTRY_PAGES.length, 18);
});
