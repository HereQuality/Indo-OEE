import React from "react";
import { ChevronDown, ChevronRight, FileSpreadsheet, Pencil, Plus } from "lucide-react";
import { Card, CardBody, CardHeader } from "reactstrap";
import { Progress } from "./kpiBits";
import { MONTHS, fmtPct, fmtValue, targetText, typedOk, unitLabel, unitOf } from "../../utils/kpi";
import { cellKey, cellProblem, serverCellText, sheetExtraRows, yearHow, yearText } from "../../utils/kpiDashboard";
import { downloadKpiExcel } from "../../utils/kpiExcel";

/**
 * One department's KPI sheet for a year — the company's Google Sheet, on the
 * page: a row per month, a column per objective. A typed objective's cells are
 * boxes (type the month's figure; the page's Save bar sends them together);
 * an entries objective's cells show the OK Qty summed from the data entries.
 * Under the 12 months: Year, Counted as, Target and Achievement rows (hidden for
 * one month), plus Target is / Baseline / Owner / Remarks only when filled.
 *
 *   edits     { "<objectiveId>:<month>": text }  what's typed and not yet saved
 *   onCell    (objective, month, text)
 */
const TINT = { "On track": "kpi-cell--ok", Near: "kpi-cell--near", Behind: "kpi-cell--behind" };

const KpiSheet = ({ year, month: pickedMonth = 0, department, objectives, edits = {}, onCell, canEdit, onEdit, onAdd, collapsed = false, onToggle }) => {
  const name = department?.departmentName || "";
  // The Month picked on the page narrows the sheet to that month's row; "Show all 12 months" brings the year back.
  const [allMonths, setAllMonths] = React.useState(false);
  const oneMonth = pickedMonth >= 1 && pickedMonth <= 12 && !allMonths;
  const filled = objectives.reduce((a, o) => a + (o.monthsWithData || 0), 0);

  const downloadExcel = () => downloadKpiExcel({ objectives, year, department: name }).catch(() => {});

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
            {onAdd ? " click Add Objective." : ""}
          </div>
        ) : (
          <div className="table-responsive kpi-sheet__scroll">
            <table className="table table-sm table-bordered mb-0 align-middle kpi-sheet__table" style={{ minWidth: 120 + objectives.length * 200 }}>
              <thead>
                <tr>
                  <th scope="col" className="kpi-sheet__month">Month</th>
                  {objectives.map((o) => (
                    <th key={o._id} scope="col" className={`kpi-sheet__head${canEdit ? " has-edit" : ""}`}>
                      <div className="kpi-sheet__name" title={`${o.objective}\nMOU: ${unitOf(o)} · ${o.source === "manual" ? (o.direction === "down" ? "lower is better" : "higher is better") : "auto from the entries"}\n${targetText(o)}`}>{o.objective}</div>
                      {canEdit && (
                        <button type="button" className="kpi-sheet__tool kpi-sheet__edit" aria-label={`Edit ${o.objective}`} title="Edit this objective (name, MOU, target)" onClick={() => onEdit(o)}><Pencil size={13} /></button>
                      )}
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
                      <th scope="row" className="kpi-sheet__month fw-semibold">{label} - {year}</th>
                      {objectives.map((o) => {
                        const m = o.months?.[i] || {};
                        const unit = unitOf(o);
                        if (o.source !== "manual") {
                          return (
                            <td key={o._id} className={`text-center ${m.value !== null && m.value !== undefined ? TINT[m.status] || "" : "kpi-cell--blank"}`} title={m.value === null || m.value === undefined ? "No entries this month" : `${fmtPct(m.pctOfTarget)} of target${m.source === "excel" ? " · loaded from Excel" : ""}`}>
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
                          return <td key={o._id} className={`text-center ${shown ? tint : "kpi-cell--blank"}`} title={shown ? `${fmtPct(m.pctOfTarget)} of target` : ""}>{shown ? fmtValue(m.value, unit) : <span className="text-muted">—</span>}</td>;
                        }
                        return (
                          <td key={o._id} className={`p-0 ${tint} ${problem ? "kpi-cell--bad" : ""}`} title={problem || (shown && !dirty ? `${fmtPct(m.pctOfTarget)} of target` : "")}>
                            {unit === "Yes/No" ? (
                              <select className="kpi-cell__input kpi-cell__select" aria-label={`${o.objective} ${label}`} value={text === "" ? "" : Number(text) >= 1 || /^y/i.test(text) ? "1" : "0"} onChange={(e) => onCell(o, month, e.target.value)}>
                                <option value="">—</option>
                                <option value="1">Yes</option>
                                <option value="0">No</option>
                              </select>
                            ) : (
                              <div className="kpi-cell__wrap">
                                <input
                                  className="kpi-cell__input text-center"
                                  aria-label={`${o.objective} ${label} (${unit})`}
                                  inputMode="decimal"
                                  value={text}
                                  placeholder={m.source === "excel" && !dirty ? `${m.value} (Excel)` : ""}
                                  onChange={(e) => { if (typedOk(e.target.value, unit)) onCell(o, month, e.target.value); }}
                                  title={problem || ""}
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
              {!oneMonth && (
                <tfoot data-testid="kpi-sheet-foot">
                  <tr>
                    <th scope="row" className="kpi-sheet__month">Year</th>
                    {objectives.map((o) => (
                      <td key={o._id} className="text-center fw-semibold" data-testid="kpi-sheet-year">
                        {yearText(o) === "—" ? <span className="text-muted">—</span> : yearText(o)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row" className="kpi-sheet__month">Counted as</th>
                    {objectives.map((o) => <td key={o._id} className="text-center kpi-sheet__foot-how" data-testid="kpi-sheet-yearhow">{yearHow(o)}</td>)}
                  </tr>
                  <tr>
                    <th scope="row" className="kpi-sheet__month">Target</th>
                    {objectives.map((o) => {
                      const t = targetText(o);
                      return <td key={o._id} className="text-center">{t === "No target" ? <span className="text-muted fst-italic">No target</span> : t.replace(/^Target /, "")}</td>;
                    })}
                  </tr>
                  {sheetExtraRows(objectives).filter((r) => r.key === "period" || r.key === "baseline").map((r) => (
                    <tr key={r.key} data-testid={`kpi-sheet-row-${r.key}`}>
                      <th scope="row" className="kpi-sheet__month">{r.label}</th>
                      {objectives.map((o) => <td key={o._id} className="text-center">{r.text(o) || <span className="text-muted">—</span>}</td>)}
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className="kpi-sheet__month">Achievement</th>
                    {objectives.map((o) => {
                      const has = o.yearPct !== null && o.yearPct !== undefined;
                      return (
                        <td key={o._id} className="text-center" data-testid="kpi-sheet-ach">
                          {has ? (
                            <>
                              <b>{fmtPct(o.yearPct)}</b>
                              <div className="kpi-sheet__foot-bar"><Progress pct={o.yearPct} status={o.yearStatus} height={4} /></div>
                            </>
                          ) : <span className="text-muted">—</span>}
                        </td>
                      );
                    })}
                  </tr>
                  {sheetExtraRows(objectives).filter((r) => r.key === "owner" || r.key === "remarks").map((r) => (
                    <tr key={r.key} data-testid={`kpi-sheet-row-${r.key}`}>
                      <th scope="row" className="kpi-sheet__month">{r.label}</th>
                      {objectives.map((o) => <td key={o._id} className="text-center kpi-sheet__foot-how">{r.text(o) || <span className="text-muted">—</span>}</td>)}
                    </tr>
                  ))}
                </tfoot>
              )}
            </table>
          </div>
        )}
      </CardBody>}
    </Card>
  );
};

export default KpiSheet;
