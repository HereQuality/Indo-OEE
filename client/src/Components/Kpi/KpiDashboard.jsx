import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, FileSpreadsheet, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Card, CardBody, CardHeader, Input } from "reactstrap";
import * as XLSX from "xlsx";
import { Progress, StatusBadge } from "./kpiBits";
import { MONTHS, fmtPct, fmtValue, measureText, typedOk, unitLabel, unitOf } from "../../utils/kpi";
import { STATUS_FILTERS, cellKey, cellProblem, filterObjectives, latestMonth, latestText, serverCellText, statusCounts, yearText } from "../../utils/kpiDashboard";

/**
 * The KPI dashboard — every department, then each of its objectives on one
 * line: unit, target, the latest month's figure, the year's figure,
 * achievement, status and a twelve-cell trend strip (one cell per month,
 * coloured by that month's status). Status chips and a search box narrow it.
 *
 *   groups  [{ department, summary, objectives }]  (utils/kpiDashboard groupByDepartment)
 */
const DOT = { "On track": "kpi-trend__cell--ok", Near: "kpi-trend__cell--near", Behind: "kpi-trend__cell--behind" };

const Trend = ({ o }) => (
  <div className="kpi-trend" aria-label="Month by month">
    {MONTHS.map((label, i) => {
      const m = o.months?.[i] || {};
      const has = m.value !== null && m.value !== undefined;
      return <span key={label} className={`kpi-trend__cell ${has ? DOT[m.status] || "kpi-trend__cell--data" : ""}`} title={has ? `${label}: ${fmtValue(m.value, unitOf(o))}${m.pctOfTarget !== null && m.pctOfTarget !== undefined ? ` · ${fmtPct(m.pctOfTarget)}` : ""}` : `${label}: —`} />;
    })}
  </div>
);

// Enter / ↓ jump to the next objective's box, ↑ to the one above — the way a
// sheet is filled; leaving a box saves it (onBlur).
const moveFocus = (from, step) => {
  const boxes = [...document.querySelectorAll("[data-kpi-fill]")];
  const next = boxes[boxes.indexOf(from) + step];
  if (next) { next.focus(); if (next.select) next.select(); }
};

// The picked month's figure box on an objective's line — typed straight in, saved by itself.
const MonthCell = ({ o, month, fill, fillState, onFill, onFillCommit, canEdit }) => {
  const m = o.months?.[month - 1] || {};
  const unit = unitOf(o);
  const has = m.value !== null && m.value !== undefined;
  if (o.source !== "manual" || !canEdit) {
    return (
      <div className="text-center">
        <span className={has ? "fw-semibold" : "text-muted"}>{has ? fmtValue(o.source === "entries" && o.okQtyUom === "%" ? m.qualityPct : m.value, unit) : "—"}</span>
        {o.source !== "manual" && <div className="text-muted small">from entries</div>}
      </div>
    );
  }
  const key = cellKey(o._id, month);
  const text = key in fill ? fill[key] : serverCellText(o, month);
  const state = fillState[key];
  const problem = state && state !== "saving" && state !== "saved" ? state : cellProblem(text, unit);
  return (
    <div style={{ minWidth: 120 }}>
      {unit === "Yes/No" ? (
        <select data-kpi-fill="" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); moveFocus(e.currentTarget, e.shiftKey ? -1 : 1); } }} className={`form-select form-select-sm ${problem ? "is-invalid" : ""}`} aria-label={`${o.objective} ${MONTHS[month - 1]}`} value={text === "" ? "" : Number(text) >= 1 || /^y/i.test(text) ? "1" : "0"} onChange={(e) => { onFill(o, month, e.target.value); onFillCommit(o, month, e.target.value); }}>
          <option value="">—</option>
          <option value="1">Yes</option>
          <option value="0">No</option>
        </select>
      ) : (
        <div className="input-group input-group-sm flex-nowrap">
          <input
            className={`form-control text-center ${problem ? "is-invalid" : ""}`}
            aria-label={`${o.objective} ${MONTHS[month - 1]} (${unit})`}
            inputMode="decimal"
            value={text}
            placeholder={m.source === "excel" && !(key in fill) ? `${m.value} (Excel)` : ""}
            onChange={(e) => { if (typedOk(e.target.value, unit)) onFill(o, month, e.target.value); }}
            onBlur={(e) => onFillCommit(o, month, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); moveFocus(e.currentTarget, e.shiftKey ? -1 : 1); }
              else if (e.key === "ArrowUp") { e.preventDefault(); moveFocus(e.currentTarget, -1); }
              else if (e.key === "Escape") { e.preventDefault(); onFill(o, month, serverCellText(o, month)); }
            }}
            title="Enter or ↓ next objective · ↑ previous · Esc undo the typing"
            data-kpi-fill=""
            data-testid="kpi-month-cell"
          />
          <span className="input-group-text px-2 kpi-fill__unit" title={`MOU: ${unit}`}>{unitLabel(unit)}</span>
        </div>
      )}
      <div className={`small ${problem ? "text-danger" : state === "saved" ? "text-success" : "text-muted"}`} style={{ minHeight: 16 }}>
        {problem || (state === "saving" ? "Saving…" : state === "saved" ? "Saved ✓" : has && m.pctOfTarget !== null && m.pctOfTarget !== undefined ? `${fmtPct(m.pctOfTarget)} of target` : "")}
      </div>
    </div>
  );
};

const KpiDashboard = ({ year, month, fill = {}, fillState = {}, onFill, onFillCommit, groups, canEdit, canDelete, onEdit, onDelete, onOpenSheet, onAdd, collapsible = false, openIds, onToggle }) => {
  const [status, setStatus] = useState("All");
  const [q, setQ] = useState("");
  const all = useMemo(() => groups.flatMap((g) => g.objectives), [groups]);
  const counts = useMemo(() => statusCounts(all), [all]);
  const shown = useMemo(() => groups.map((g) => ({ ...g, objectives: filterObjectives(g.objectives, { status, q }) })).filter((g) => g.objectives.length || (status === "All" && !q.trim())), [groups, status, q]);
  const shownCount = shown.reduce((a, g) => a + g.objectives.length, 0);
  // With several departments listed each one starts closed; a search or a status chip opens them all.
  const folding = collapsible && status === "All" && !q.trim();
  const isOpen = (g) => !folding || !!openIds?.has(String(g.department._id));

  const downloadExcel = () => {
    const rows = [["Department", "Objective", "MOU", "Better when", "Target", "Baseline", "Latest month", "Latest figure", "Year", "Achievement %", "Status", ...MONTHS]];
    shown.forEach((g) => g.objectives.forEach((o) => {
      const latest = latestMonth(o);
      rows.push([g.department.departmentName, o.objective, unitOf(o), o.source === "manual" ? (o.direction === "down" ? "Lower" : "Higher") : "Higher", o.target?.value ?? "", o.baseline?.value ?? "", latest ? MONTHS[latest.month - 1] : "", latest ? latest.value : "", o.yearValue ?? "", o.yearPct === null || o.yearPct === undefined ? "" : Number(o.yearPct.toFixed(1)), o.yearStatus || "", ...MONTHS.map((_, i) => { const v = o.months?.[i]?.value; return v === null || v === undefined ? "" : v; })]);
    }));
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = [{ wch: 22 }, { wch: 44 }, { wch: 7 }, { wch: 11 }, { wch: 9 }, { wch: 9 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 13 }, { wch: 10 }, ...MONTHS.map(() => ({ wch: 8 }))];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `KPI ${year}`);
    XLSX.writeFile(wb, `KPI-Dashboard-${year}.xlsx`);
  };

  return (
    <Card className="mb-3 border-0 shadow-sm kpi-dash" data-testid="kpi-dashboard">
      <CardHeader className="bg-transparent py-2">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div>
            <h6 className="mb-0">Objectives · {year}</h6>
            <div className="text-muted small">{shownCount} of {all.length} objectives across {groups.length} departments</div>
          </div>
          <div className="d-flex flex-wrap align-items-center gap-2">
            <div className="position-relative">
              <Search size={14} className="position-absolute text-muted" style={{ left: 8, top: 9 }} />
              <Input bsSize="sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search objective, owner…" aria-label="Search objectives" style={{ paddingLeft: 26, minWidth: 200 }} />
            </div>
            <button type="button" className="btn btn-outline-success btn-sm d-inline-flex align-items-center gap-1" onClick={downloadExcel} disabled={!shownCount} title={`Excel file of the ${shownCount} objective${shownCount === 1 ? "" : "s"} listed below for ${year}: one row each with unit, target, latest and year figures, status and all twelve months`}>
              <FileSpreadsheet size={15} /> Download Excel · this list
            </button>
          </div>
        </div>
        <div className="d-flex flex-wrap gap-1 mt-2" role="tablist" aria-label="Status">
          {STATUS_FILTERS.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={status === s} className={`btn btn-sm rounded-pill ${status === s ? "btn-dark" : "btn-light border"}`} onClick={() => setStatus(s)}>
              {s} <span className="opacity-75">{counts[s]}</span>
            </button>
          ))}
        </div>
      </CardHeader>
      <CardBody className="p-0">
        <div className="table-responsive">
          <table className="table table-sm table-hover mb-0 align-middle kpi-dash__table" style={{ minWidth: 1080 }}>
            <thead className="table-light">
              <tr>
                <th scope="col" style={{ minWidth: 260 }}>Department / Objective</th>
                <th scope="col">MOU</th>
                <th scope="col" className="text-center">Target</th>
                <th scope="col" className="text-center" style={{ minWidth: 130 }} title={canEdit ? "Type the figure for the month picked above — it saves by itself" : "The figure for the month picked above"}>{MONTHS[month - 1]} figure{canEdit && <div className="text-muted fw-normal small">type here · autosaves</div>}</th>
                <th scope="col" className="text-center">Latest</th>
                <th scope="col" className="text-center">Year</th>
                <th scope="col" style={{ minWidth: 170 }}>Achievement</th>
                <th scope="col">Status</th>
                <th scope="col">Trend Jan → Dec</th>
                {(canEdit || canDelete) && <th scope="col" className="text-end" />}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={10} className="text-muted text-center py-4">No objective matches.</td></tr>
              )}
              {shown.map((g) => {
                const s = g.summary;
                const avgStatus = !s || s.avgPct === null || s.avgPct === undefined ? null : s.avgPct >= 100 ? "On track" : s.avgPct >= 80 ? "Near" : "Behind";
                return (
                  <React.Fragment key={g.department._id}>
                    <tr className="kpi-dash__dept">
                      <td colSpan={6}>
                        <div className="d-flex flex-wrap align-items-center gap-2">
                          {folding && (
                            <button type="button" className="btn btn-sm btn-light border py-0 d-inline-flex align-items-center gap-1" onClick={() => onToggle?.(g.department)} aria-expanded={isOpen(g)} title={isOpen(g) ? "Hide this department's objectives" : "Show this department's objectives"} data-testid="kpi-dash-toggle">
                              {isOpen(g) ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {isOpen(g) ? "Hide" : "Show"}
                            </button>
                          )}
                          <button type="button" className="btn btn-link p-0 fw-bold text-decoration-none text-body" onClick={() => (folding ? onToggle?.(g.department) : onOpenSheet?.(g.department))} title={folding ? "Show or hide this department's objectives" : "Open this department's sheet"}>{g.department.departmentName}</button>
                          <span className="text-muted small">{g.objectives.length} objective{g.objectives.length === 1 ? "" : "s"}</span>
                          {s && (
                            <span className="d-inline-flex gap-2 small">
                              <span className="text-success">{s.onTrack} on track</span>
                              <span className="text-warning-emphasis">{s.near} near</span>
                              <span className="text-danger">{s.behind} behind</span>
                              {s.noData > 0 && <span className="text-muted">{s.noData} no data</span>}
                            </span>
                          )}
                          {onAdd && <button type="button" className="btn btn-sm btn-light border py-0 d-inline-flex align-items-center gap-1" onClick={() => onAdd(g.department)} title={`Add an objective to ${g.department.departmentName}`}><Plus size={13} /> Add Objective</button>}
                        </div>
                      </td>
                      <td>
                        {s && s.avgPct !== null && s.avgPct !== undefined && (
                          <div className="d-flex align-items-center gap-2"><span className="fw-semibold" style={{ minWidth: 48 }}>{fmtPct(s.avgPct)}</span><div className="flex-grow-1"><Progress pct={s.avgPct} status={avgStatus} /></div></div>
                        )}
                      </td>
                      <td><StatusBadge status={avgStatus} /></td>
                      <td colSpan={(canEdit || canDelete) ? 2 : 1} className="text-muted small">{s && s.okQty > 0 ? `OK Qty ${fmtValue(s.okQty, "Qty")}` : ""}</td>
                    </tr>
                    {isOpen(g) && g.objectives.length === 0 && (
                      <tr><td colSpan={10} className="text-muted small ps-4">No objective yet{onAdd ? " — click Add Objective." : "."}</td></tr>
                    )}
                    {isOpen(g) && g.objectives.map((o) => (
                      <tr key={o._id}>
                        <td className="ps-4">
                          <div className="fw-semibold">{o.objective}</div>
                          <div className="text-muted small">
                            {o.source === "manual" ? (o.direction === "down" ? "lower is better" : "higher is better") : `OK Qty · ${(o.processes || []).map((p) => p.processName).join(", ") || "entries"}`}
                            {o.owner ? ` · ${o.owner}` : ""}
                          </div>
                        </td>
                        <td><span className="badge bg-secondary-subtle text-secondary-emphasis">{unitOf(o)}</span></td>
                        <td className="text-center">{measureText(o.target)}{o.targetPeriod === "Yearly" && <div className="text-muted small">per year</div>}{o.baseline?.value !== null && o.baseline?.value !== undefined && o.baseline?.value !== "" && <div className="text-muted small">base {measureText(o.baseline)}</div>}</td>
                        <td><MonthCell o={o} month={month} fill={fill} fillState={fillState} onFill={onFill} onFillCommit={onFillCommit} canEdit={canEdit} /></td>
                        <td className="text-center">{latestText(o)}</td>
                        <td className="text-center fw-semibold">{yearText(o)}</td>
                        <td>
                          {o.yearPct === null || o.yearPct === undefined ? <span className="text-muted small">{o.monthsWithData ? "no target" : "no figure yet"}</span> : (
                            <div className="d-flex align-items-center gap-2"><span className="fw-semibold" style={{ minWidth: 48 }}>{fmtPct(o.yearPct)}</span><div className="flex-grow-1"><Progress pct={o.yearPct} status={o.yearStatus} /></div></div>
                          )}
                        </td>
                        <td><StatusBadge status={o.yearStatus} /></td>
                        <td><Trend o={o} /></td>
                        {(canEdit || canDelete) && (
                          <td className="text-end text-nowrap">
                            {canEdit && <button type="button" className="btn btn-sm btn-light border p-1 me-1" aria-label={`Edit ${o.objective}`} onClick={() => onEdit(o)}><Pencil size={13} /></button>}
                            {canDelete && <button type="button" className="btn btn-sm btn-light border p-1 text-danger" aria-label={`Delete ${o.objective}`} onClick={() => onDelete(o)}><Trash2 size={13} /></button>}
                          </td>
                        )}
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardBody>
    </Card>
  );
};

export default KpiDashboard;
