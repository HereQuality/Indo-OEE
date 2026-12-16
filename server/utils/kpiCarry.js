/**
 * utils/kpiCarry.js
 * ──────────────────
 * "Copy from last year" on the KPI page: a new year starts with last year's
 * objectives — same name, unit, direction, how the year adds up, processes,
 * baseline, target, target period, owner and remarks — but none of last
 * year's figures. An objective that already exists in the new year (same
 * department, same name in any case) is left alone, so it is safe to run twice.
 */

const idOf = (d) => String(d?._id || d || "");
const keyOf = (department, name) => `${idOf(department)}|${String(name || "").trim().toLowerCase()}`;

/**
 * previous   last year's objectives (lean docs)
 * existing   this year's objectives (only department + objective are read)
 * opts.departments  a Set of department ids to limit to (null = every one)
 * Returns the docs to insert for `year` (no _id, no figures).
 */
const planCarry = (previous, existing, year, { departments = null } = {}) => {
  const taken = new Set((existing || []).map((o) => keyOf(o.department, o.objective)));
  const out = [];
  for (const o of previous || []) {
    if (o.isActive === false) continue;
    const dept = idOf(o.department);
    if (!dept || (departments && !departments.has(dept))) continue;
    const key = keyOf(dept, o.objective);
    if (taken.has(key)) continue;
    taken.add(key);
    out.push({
      department: dept,
      objective: String(o.objective).trim(),
      kpi: String(o.kpi || "").trim(),
      year,
      source: o.source || "entries",
      unit: o.unit || "Qty",
      direction: o.direction || "up",
      rollup: o.rollup || "sum",
      processes: (o.processes || []).map(idOf),
      baseline: { value: o.baseline?.value ?? null, uom: o.baseline?.uom || o.unit || "Qty" },
      target: { value: o.target?.value ?? null, uom: o.target?.uom || o.unit || "Qty" },
      okQtyUom: o.okQtyUom || "Qty",
      targetPeriod: o.targetPeriod || "Monthly",
      owner: o.owner || "",
      remarks: o.remarks || "",
      monthly: [],
      uploadedMonths: [],
    });
  }
  return out;
};

module.exports = { planCarry };
