import React from "react";
import { REJECT_REASONS, displayDay, remarkParts } from "../../utils/productionSheet";
import { APQ_COLUMNS, REVIEW_COLUMN, MACHINE_STATUS_COLUMN, DOWNTIME_LABEL, RemarkCell, WithRemark, dash, hm, min, n, pct, pctOver, zeroIfBlank, VENDOR_COLUMN } from "./ProductionEntriesTable";

/**
 * components/Production/spmColumns.jsx
 * ──────────────────────────────────────
 * The SPM Data Entry table's columns, left to right in the sheet's own order,
 * in the shape ProductionEntriesTable draws (see COLUMNS there for what each
 * key means) — the same column set as the CNC/VMC tables, with SPM's own cycle
 * breakdown (No. of Holes in One Piece, No. of Piece in One Cycle, Stroke
 * Required for One Piece, then Loading/Process/Unloading and Cleaning/Other
 * Operations summing to Total Cycle Time) in place of VMC's Program Time.
 * Calculated cells read `calc`/`day` from utils/spmSheet.js; the ten stoppage
 * figures fold behind Total Stoppage the way they do on the CNC sheet.
 *
 * Module-level on purpose: the table memoises on the column list, so it has to
 * stay one stable array.
 */

// The sheet's own wording for each downtime column.
const SPM_DOWNTIME_LABEL = {
  ...DOWNTIME_LABEL,
  plannedDownMin: "Planned Downtime",
  setupMin: "Set-up Time",
  noManPowerMin: "No Manpower",
  bdMechMin: "B.D. Mech.",
  bdEleMin: "B.D. Ele.",
  lunchMin: "Lunch / Tea / Washroom etc",
  otherMin: "Others",
};
// Sheet order — Planned Downtime first, Others last.
const DOWNTIME_ORDER = [
  "plannedDownMin",
  "setupMin",
  "noManPowerMin",
  "materialShiftingMin",
  "noMaterialMin",
  "bdMechMin",
  "bdEleMin",
  "noPowerMin",
  "lunchMin",
  "otherMin",
];

export const SPM_COLUMNS = [
  { key: "date", label: "Date", get: (r) => displayDay(r.date), merge: "date", frozen: "date", tone: "date" },
  {
    key: "machine",
    label: "Machine",
    get: (r, c, d, ctx) => ctx.machineName[r.machine] || "—",
    merge: "machineDay",
    tone: "machine",
    frozen: "machine",
  },
  { key: "operator", label: "Operator", get: (r) => dash(r.operator), tone: "operator" },
  MACHINE_STATUS_COLUMN,
  { key: "itemName", label: "Part Name", get: (r) => dash(r.itemName), headStyle: { minWidth: 160 } },
  VENDOR_COLUMN,
  { key: "drawingNo", label: "Drawing No.", get: (r) => dash(r.drawingNo), headStyle: { minWidth: 130 } },
  { key: "setupNo", label: "Setup No.", get: (r) => dash(r.setupNo) },
  { key: "noOfHoles", label: "No. of Holes in One Piece", get: (r) => min(r.noOfHoles), align: "text-center" },
  { key: "piecesPerCycle", label: "No. of Piece in One Cycle", get: (r) => min(r.piecesPerCycle), align: "text-center" },
  { key: "strokeRequired", label: "Stroke Required for One Piece", get: (r) => min(r.strokeRequired), align: "text-center" },
  { key: "loadingSec", label: "Loading (Sec)", get: (r) => min(r.loadingSec), align: "text-center" },
  { key: "processSec", label: "Process (Sec)", get: (r) => min(r.processSec), align: "text-center" },
  { key: "unloadingCleaningSec", label: "Unloading and Cleaning (Sec)", get: (r) => min(r.unloadingCleaningSec), align: "text-center" },
  { key: "otherOperationsSec", label: "Other Operations (Sec)", get: (r) => min(r.otherOperationsSec), align: "text-center" },
  { key: "cycle", label: "Total Cycle Time (Sec)", get: (r, c) => n(c.totalCycleSec), align: "text-center", tone: "calc" },
  { key: "on", label: "Machine ON Time", get: (r) => dash(r.machineOnTime), align: "text-center" },
  { key: "off", label: "Machine OFF Time", get: (r) => dash(r.machineOffTime), align: "text-center" },
  { key: "shift", label: "Machine Shift Time (hr:min)", get: (r, c) => hm(c.shiftHours), align: "text-center", tone: "calc" },
  { key: "idealQty", label: "Ideal Quantity", get: (r, c) => n(c.idealQty), align: "text-center", tone: "calc" },
  { key: "actualQty", label: "Actual Quantity", get: (r, c) => n(c.actualQty), align: "text-center", tone: "calc" },
  { key: "okQty", label: "Actual OK Quantity", get: (r) => min(r.okQty), align: "text-center" },
  {
    // Rejected = Actual − OK (calc); expands to the Rejection Master split, "Other" carrying its remark.
    key: "rejectedQty",
    label: "Rejected Quantity",
    expandable: true,
    summary: { key: "rejectedQty", label: "Rejected Quantity", get: (r, c) => n(c.rejectedQty), align: "text-center", tone: "calc" },
    columns: REJECT_REASONS.map((reason) => ({
      key: reason,
      label: reason,
      get: (r) => {
        const value = min(r.rejectBreakdown?.[reason]);
        return reason === "Other" ? <WithRemark value={value} row={r} kind="reject" /> : value;
      },
      align: "text-center",
    })),
  },
  { key: "pctOk", label: "% OK Quantity", get: (r, c) => pct(c.pctOk), align: "text-center", tone: "calc" },
  { key: "plannedShift", label: "Planned Operator Shift Time (hr:min)", get: (r) => hm(r.plannedOperatorShiftHours), align: "text-center" },
  {
    key: "unutilized",
    label: "Unutilized Machine Time (%)",
    get: (r, c, d) => pct(d.unutilized),
    align: "text-center",
    tone: "day",
    // Combined across every entry of this machine's date (see dayCalc), so
    // it's shown once per machine/date group, same as Unreported Time and
    // the three OEE columns below.
    merge: "machineDay",
  },
  {
    key: "downtime",
    label: "Total Stoppage (min)",
    expandable: true,
    summary: {
      key: "totalStoppage",
      label: "Total Stoppage (min)",
      get: (r, c) => n(c.totalStoppageMin),
      align: "text-center",
      tone: "calc",
    },
    columns: DOWNTIME_ORDER.map((key) => ({
      key,
      label: SPM_DOWNTIME_LABEL[key],
      get: (r) => {
        const value = zeroIfBlank(r[key]);
        return key === "otherMin" ? <WithRemark value={value} row={r} kind="downtime" /> : value;
      },
      align: "text-center",
    })),
  },
  { key: "effective", label: "Effective Machine Run Time (hr:min)", get: (r, c) => hm(c.effectiveHours), align: "text-center", tone: "calc" },
  {
    key: "unreported",
    label: "Unreported Time (min)",
    get: (r, c, d) => n(d.unreportedMin),
    align: "text-center",
    tone: "day",
    merge: "machineDay",
  },
  { key: "setupEff", label: "Setup Efficiency (%)", get: (r, c) => pct(c.setupEfficiency), align: "text-center", tone: "calc" },
  ...APQ_COLUMNS,
  { key: "oeeLosses", label: "OEE considering losses (%)", get: (r, c, d) => pctOver(d.oeeLosses), align: "text-center", tone: "oee", merge: "machineDay" },
  {
    key: "oeeLunch",
    label: "OEE not considering losses but lunch (%)",
    get: (r, c, d) => pctOver(d.oeeLunch),
    align: "text-center",
    tone: "oee",
    merge: "machineDay",
  },
  {
    key: "oeeLunchCot",
    label: "OEE not considering losses but lunch and setup time (%)",
    get: (r, c, d) => pctOver(d.oeeLunchCot),
    align: "text-center",
    tone: "oee",
    merge: "machineDay",
  },
  REVIEW_COLUMN,
  {
    key: "remarks",
    label: "Remarks",
    get: (r) => <RemarkCell parts={remarkParts(r).filter((p) => p.key === "general")} />,
    align: "text-center",
  },
];
