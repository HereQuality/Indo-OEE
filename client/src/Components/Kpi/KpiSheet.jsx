import React from "react";
import { ChevronDown, ChevronRight, FileSpreadsheet, Pencil, Plus, Trash2 } from "lucide-react";
import { Card, CardBody, CardHeader } from "reactstrap";
import * as XLSX from "xlsx";
import { Progress, StatusBadge } from "./kpiBits";
import { MONTHS, fmtPct, fmtValue, measureText, targetText, unitLabel, unitOf } from "../../utils/kpi";
import { cellKey, cellProblem, serverCellText, sheetRows, yearText } from "../../utils/kpiDashboard";

/**
 * One department's KPI sheet for a year — the company's Google Sheet, on the
 * page: a row per month, a column per objective. A typed objective's cells are
 * boxes (type the month's figure; the page's Save bar sends them together);
 * an entries objective's cells show the OK Qty summed from the data entries.
 * Under the months: the year's figure, the target, achievement and status.
 *
 *   edits     { "<objectiveId>:<month>": text }  what's typed and not yet saved
 *   onCell    (objective, month, text)
 */
const TINT = { "On track": "kpi-cell--ok", Near: "kpi-cell--near", Behind: "kpi-cell--behind" };

const KpiSheet = ({ year, month: pickedMonth = 0, department, objectives, edits = {}, onCell, canEdit, canDelete, onEdit, onDelete, onAdd, onLoadStandard, standardMissing = 0, collapsed = false, onToggle }) => {
  const name = department?.departmentName || "";
  // The Month picked on the page narrows the sheet to that month's row; "Show all 12 months" brings the year back.
  const [allMonths, setAllMonths] = React.useState(false);
  const oneMonth = pickedMonth >= 1 && pickedMonth <= 12 && !allMonths;
  const filled = objectives.reduce((a, o) => a + (o.monthsWithData || 0), 0);

  const downloadExcel = () => {
    const ws = XLSX.utils.aoa_to_sheet(sheetRows(objectives, year));
    ws["!cols"] = [{ wch: 12 }, ...objectives.map(() => ({ wch: 18 }))];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31) || "KPI");
    XLSX.writeFile(wb, `KPI-${year}-${name}.xlsx`.replace(/\s+/g, "-"));
  };

  return (
    <Card className="mb-3 border-0 shadow-sm kpi-sheet" data-testid="kpi-sheet">
      <CardHeader className="bg-transparent d-flex flex-wrap align-items-center justify-content-between gap-2 py-2">
        <div className="min-w-0 d-flex align-items-center gap-2">
          {onToggle && (
            <button type="button" className="btn btn-sm btn-light border d-inline-flex align-items-center gap-1 flex-shrink-0" onClick={() => onToggle(department)} aria-expanded={!collapsed} title={collapsed ? "Open this department's sheet" : "Close this department's sheet"} data-testid="kpi-sheet-toggle">
              {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />} {collapsed ? "Open" : "Close"}
            </button>
          )}
          <div className="min-w-0" role={onToggle ? "button" : undefined} onClick={onToggle ? () => onToggle(department) : undefined}>
            <h6 className="mb-0 text-truncate">{name} <span className="text-muted fw-normal">· {year}</span></h6>
            <div className="text-muted small">{objectives.length} objective{objectives.length === 1 ? "" : "s"}{collapsed ? ` · ${filled} month figure${filled === 1 ? "" : "s"} typed · click to open` : canEdit && objectives.some((o) => o.source === "manual") ? " · type a month's figure in its box, then Save" : ""}</div>
          </div>
        </div>
        <div className="d-flex flex-wrap gap-2">
          {pickedMonth >= 1 && (
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setAllMonths((v) => !v)} data-testid="kpi-sheet-allmonths">
              {oneMonth ? "Show all 12 months" : `Show only ${MONTHS[pickedMonth - 1]}`}
            </button>
          )}
          <button type="button" className="btn btn-outline-success btn-sm d-inline-flex align-items-center gap-1" onClick={downloadExcel} disabled={!objectives.length} title={`Excel file of ${name} for ${year}: a row per month, a column per objective, with Year / Target / Achievement under it`}>
            <FileSpreadsheet size={15} /> Download Excel · {name}
          </button>
          {onAdd && (
            <button type="button" className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1" onClick={() => onAdd(department)}>
              <Plus size={15} /> Add Objective
            </button>
          )}
        </div>
      </CardHeader>
      {!collapsed && <CardBody className="p-0">
        {objectives.length === 0 ? (
          <div className="p-3 text-muted small">
            No objective for {name} in {year} yet.
            {onLoadStandard && standardMissing > 0 && (
              <> <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={() => onLoadStandard(department)}>Load its standard objectives from the KPI sheet</button> or</>
            )}
            {onAdd ? " click Add Objective." : ""}
          </div>
        ) : (
          <div className="table-responsive kpi-sheet__scroll">
            <table className="table table-sm table-bordered mb-0 align-middle kpi-sheet__table" style={{ minWidth: 120 + objectives.length * 200 }}>
              <thead>
                <tr>
                  <th scope="col" className="kpi-sheet__month">Month</th>
                  {objectives.map((o) => (
                    <th key={o._id} scope="col" className="kpi-sheet__head">
                      <div className="kpi-sheet__name">{o.objective}</div>
                      <div className="d-flex flex-wrap align-items-center gap-1 mt-1">
                        <span className="badge bg-secondary-subtle text-secondary-emphasis">{unitOf(o)}</span>
                        {o.source === "manual" ? (
                          <span className="badge bg-light text-body border fw-normal">{o.direction === "down" ? "↓ lower is better" : "↑ higher is better"}</span>
                        ) : (
                          <span className="badge bg-primary-subtle text-primary fw-normal" title={`OK Qty from ${(o.processes || []).map((p) => p.processName).join(", ") || "the data entries"}`}>auto · from entries</span>
                        )}
                      </div>
                      <div className="d-flex align-items-center justify-content-between gap-1 mt-1">
                        <span className={`small ${o.target?.value === null || o.target?.value === undefined || o.target?.value === "" ? "text-muted fst-italic" : "text-body"}`}>{targetText(o)}</span>
                        {(canEdit || canDelete) && (
                          <span className="d-inline-flex gap-1 flex-shrink-0">
                            {canEdit && <button type="button" className="btn btn-sm btn-light border p-1 lh-1" aria-label={`Edit ${o.objective}`} title="Edit this objective (name, unit, target)" onClick={() => onEdit(o)}><Pencil size={13} /></button>}
                            {canDelete && <button type="button" className="btn btn-sm btn-light border p-1 lh-1 text-danger" aria-label={`Delete ${o.objective}`} title="Delete this objective" onClick={() => onDelete(o)}><Trash2 size={13} /></button>}
                          </span>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MONTHS.map((label, i) => {
                  const month = i + 1;
                  if (oneMonth && month !== pickedMonth) return null;
                  return (
                    <tr key={month}>
                      <th scope="row" className="kpi-sheet__month fw-semibold">{label}</th>
                      {objectives.map((o) => {
                        const m = o.months?.[i] || {};
                        const unit = unitOf(o);
                        if (o.source !== "manual") {
                          return (
                            <td key={o._id} className={`text-end ${m.value !== null && m.value !== undefined ? TINT[m.status] || "" : "kpi-cell--blank"}`} title={m.value === null || m.value === undefined ? "No entries this month" : `${fmtPct(m.pctOfTarget)} of target${m.source === "excel" ? " · loaded from Excel" : ""}`}>
                              {m.value === null || m.value === undefined ? <span className="text-muted">—</span> : <>{fmtValue(o.okQtyUom === "%" ? m.qualityPct : m.value, unit)}{m.source === "excel" && <span className="kpi-cell__tag">Excel</span>}</>}
                            </td>
                          );
                        }
                        const key = cellKey(o._id, month);
                        const serverText = serverCellText(o, month);
                        const text = key in edits ? edits[key] : serverText;
                        const dirty = key in edits && String(edits[key]).trim() !== serverText;
                        const problem = cellProblem(text, unit);
                        const shown = m.value !== null && m.value !== undefined;
                        const tint = dirty ? "kpi-cell--dirty" : shown ? TINT[m.status] || "" : "";
                        if (!canEdit) {
                          return <td key={o._id} className={`text-end ${shown ? tint : "kpi-cell--blank"}`} title={shown ? `${fmtPct(m.pctOfTarget)} of target` : ""}>{shown ? fmtValue(m.value, unit) : <span className="text-muted">—</span>}</td>;
                        }
                        return (
                          <td key={o._id} className={`p-0 ${tint} ${problem ? "kpi-cell--bad" : ""}`} title={problem || (shown && !dirty ? `${fmtPct(m.pctOfTarget)} of target` : "")}>
                            {unit === "Yes/No" ? (
                              <select className="kpi-cell__input" aria-label={`${o.objective} ${label}`} value={text === "" ? "" : Number(text) >= 1 || /^y/i.test(text) ? "1" : "0"} onChange={(e) => onCell(o, month, e.target.value)}>
                                <option value="">—</option>
                                <option value="1">Yes</option>
                                <option value="0">No</option>
                              </select>
                            ) : (
                              <div className="kpi-cell__wrap">
                                <input
                                  className="kpi-cell__input text-end"
                                  aria-label={`${o.objective} ${label} (${unit})`}
                                  inputMode="decimal"
                                  value={text}
                                  placeholder={m.source === "excel" && !dirty ? `${m.value} (Excel)` : ""}
                                  onChange={(e) => onCell(o, month, e.target.value)}
                                />
                                <span className="kpi-cell__unit" aria-hidden="true">{unitLabel(unit)}</span>
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" className="kpi-sheet__month">Year</th>
                  {objectives.map((o) => <td key={o._id} className="text-end fw-semibold" title={o.source === "manual" ? (o.rollup === "avg" ? "Average of the months" : "The months added up") : "OK Qty for the year"}>{yearText(o)}</td>)}
                </tr>
                <tr>
                  <th scope="row" className="kpi-sheet__month">Target</th>
                  {objectives.map((o) => <td key={o._id} className="text-end">{measureText(o.target)}{o.baseline?.value !== null && o.baseline?.value !== undefined && o.baseline?.value !== "" && <div className="text-muted small">base {measureText(o.baseline)}</div>}</td>)}
                </tr>
                <tr>
                  <th scope="row" className="kpi-sheet__month">Achievement</th>
                  {objectives.map((o) => (
                    <td key={o._id}>
                      <div className="d-flex align-items-center gap-2">
                        <span className="fw-semibold" style={{ minWidth: 48 }}>{fmtPct(o.yearPct)}</span>
                        <div className="flex-grow-1"><Progress pct={o.yearPct} status={o.yearStatus} /></div>
                      </div>
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row" className="kpi-sheet__month">Status</th>
                  {objectives.map((o) => <td key={o._id}><StatusBadge status={o.yearStatus} /></td>)}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </CardBody>}
    </Card>
  );
};

export default KpiSheet;
