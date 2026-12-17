import React, { useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileSpreadsheet, Pencil, Plus } from "lucide-react";
import { Card, CardBody, CardHeader } from "reactstrap";
import { MONTHS, fmtPct, fmtValue, kpiGroups, kpiSub, kpiTitle, targetText, typedOk, unitLabel, unitOf } from "../../utils/kpi";
import { cellKey, cellProblem, rangeLabel, serverCellText, yearByText } from "../../utils/kpiDashboard";
import { downloadError, downloadKpiFile } from "../../api/kpi.api";
import { useAlert } from "../../context/AlertContext";
import { TopScrollbar, useFitScroll } from "./kpiBits";

/**
 * One department's KPI sheet for a year: a row per objective (its KPI merged
 * down the left, then the objective), a column per month. A typed objective's
 * cells are boxes (type the month's figure; the page's Save bar sends them
 * together); an entries objective's cells show the OK Qty summed from the data
 * entries. After the months: one Average column — each objective's average of
 * its filled months (the range's months under a range; hidden for one month).
 *
 *   edits     { "<objectiveId>:<month>": text }  what's typed and not yet saved
 *   onCell    (objective, month, text)
 */
const TINT = { "On track": "kpi-cell--ok", Near: "kpi-cell--near", Behind: "kpi-cell--behind" };
// Where an auto-filled objective's figures come from (server utils/kpiAuto.js).
const autoNote = (o) => `Auto-filled from ${o.auto.label} — a month you type keeps your figure`;

const KpiSheet = ({ year, month: pickedMonth = 0, toMonth = 0, datePicker = null, department, objectives: given, edits = {}, onCell, canEdit, onEdit, onAdd, collapsed = false, onToggle }) => {
  const name = department?.departmentName || "";
  // KPI first, its objectives under it: the rows go KPI by KPI.
  const groups = kpiGroups(given);
  const objectives = groups.flatMap((g) => g.objectives);
  const banded = groups.some((g) => g.kpi);
  // The Date picked on the page narrows the sheet to that month's column — or a
  // range's columns, with the range's average after them
  // (Date › Range › All 12 months brings the whole year back). The page hands
  // the Date picker in, so it sits in the sheet's header.
  const lastMonth = toMonth > pickedMonth && toMonth <= 12 ? toMonth : pickedMonth;
  const isRange = lastMonth > pickedMonth;
  const narrowed = pickedMonth >= 1 && pickedMonth <= 12;
  const oneMonth = narrowed && !isRange;
  const inRange = narrowed && isRange;
  const span = rangeLabel(pickedMonth || 1, lastMonth || 1);
  const filled = objectives.reduce((a, o) => a + (o.monthsWithData || 0), 0);
  const months = MONTHS.map((label, i) => ({ label, i, month: i + 1 })).filter(({ month }) => !narrowed || (month >= pickedMonth && month <= lastMonth));

  // An objective's row head: its name (beside its KPI) and the pencil. One
  // under a KPI's first row has the merged KPI cell on its left.
  const headCell = (o, under) => (
    <th scope="row" className={`kpi-sheet__label kpi-sheet__head${canEdit ? " has-edit" : ""}${under ? " is-under" : ""}`}>
      <div className="kpi-sheet__name" title={`${kpiTitle(o)}${kpiSub(o) ? `\n${kpiSub(o)}` : ""}\nMOU: ${unitOf(o)} · ${o.source === "manual" ? (o.direction === "down" ? "lower is better" : "higher is better") : "auto from the entries"}\n${targetText(o)}${o.auto ? `\n${autoNote(o)}` : ""}`}>{banded && o.kpi ? o.objective : kpiTitle(o)}{o.auto && <span className="kpi-cell__tag kpi-cell__tag--auto" data-testid="kpi-auto-tag">Auto</span>}</div>
      {canEdit && (
        <button type="button" className="kpi-sheet__tool kpi-sheet__edit" aria-label={`Edit ${o.objective}`} title="Edit (KPI, objective, MOU, target)" onClick={() => onEdit(o)}><Pencil size={13} /></button>
      )}
    </th>
  );

  // One objective's cell for a month.
  const cell = (o, { label, i, month }) => {
    const m = o.months?.[i] || {};
    const unit = unitOf(o);
    if (o.source !== "manual") {
      return (
        <td key={month} className={`text-center ${m.value !== null && m.value !== undefined ? TINT[m.status] || "" : "kpi-cell--blank"}`} title={m.value === null || m.value === undefined ? "No entries this month" : `${fmtPct(m.pctOfTarget)} of target${m.source === "excel" ? " · loaded from Excel" : ""}`}>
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
    // A month nobody typed, filled from the software (the box shows it; typing over it keeps yours).
    const auto = m.source === "auto" && !dirty;
    const autoTitle = auto ? `${m.pctOfTarget === null || m.pctOfTarget === undefined ? "" : `${fmtPct(m.pctOfTarget)} of target · `}Auto-filled from ${o.auto?.label || "the software"}` : "";
    if (!canEdit) {
      return <td key={month} className={`text-center ${shown ? tint : "kpi-cell--blank"}`} title={auto ? autoTitle : shown ? `${fmtPct(m.pctOfTarget)} of target` : ""}>{shown ? <>{fmtValue(m.value, unit)}{m.source === "auto" && <span className="kpi-cell__tag kpi-cell__tag--auto">Auto</span>}</> : <span className="text-muted">—</span>}</td>;
    }
    return (
      <td key={month} className={`p-0 ${tint} ${problem ? "kpi-cell--bad" : ""} ${auto ? "kpi-cell--auto" : ""}`} title={problem || (auto ? `${autoTitle} — type to use your own figure` : shown && !dirty ? `${fmtPct(m.pctOfTarget)} of target` : "")}>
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
              placeholder={m.source === "excel" && !dirty ? `${m.value} (Excel)` : auto ? String(m.value) : ""}
              onChange={(e) => { if (typedOk(e.target.value, unit)) onCell(o, month, e.target.value); }}
              title={problem || ""}
            />
            {auto && <span className="kpi-cell__auto" aria-hidden="true">Auto</span>}
            <span className="kpi-cell__unit" aria-hidden="true">{unitLabel(unit)}</span>
          </div>
        )}
      </td>
    );
  };

  // The table's box fits the screen under the sticky header, with a sideways scrollbar over it too.
  const box = useRef(null);
  const showing = !collapsed && objectives.length > 0;
  const maxHeight = useFitScroll(box, showing);

  // The Excel is made by the server — the same file the app's Download Excel gets.
  const toast = useAlert();
  const [downloading, setDownloading] = useState(false);
  const downloadExcel = async () => {
    setDownloading(true);
    try {
      await downloadKpiFile({ year, department: department._id, kind: "sheet" }, `KPI-${year}-${name}.xlsx`.replace(/\s+/g, "-"));
    } catch (ex) {
      toast.error(await downloadError(ex, "Could not download the Excel file"));
    } finally {
      setDownloading(false);
    }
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
            <div className="text-muted small">{objectives.length} objective{objectives.length === 1 ? "" : "s"}{collapsed ? ` · ${filled} month figure${filled === 1 ? "" : "s"} filled · click to open` : canEdit && objectives.some((o) => o.source === "manual") ? " · type a month's figure in its box, then Save" : ""}</div>
          </div>
        </div>
        <div className="d-flex flex-wrap gap-2">
          {datePicker}
          <button type="button" className="btn btn-outline-success btn-sm d-inline-flex align-items-center gap-1" onClick={downloadExcel} disabled={!objectives.length || downloading} title={`Excel file of ${name} for ${year}, laid out like this sheet: a row per objective, a column per month, then Average, the year's figure, target and result`} data-testid="kpi-sheet-excel">
            <FileSpreadsheet size={15} /> {downloading ? "Downloading…" : `Download Excel · ${name}`}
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
          <>
          <TopScrollbar target={box} on={showing} testId="kpi-sheet-topscroll" />
          <div ref={box} className="table-responsive kpi-sheet__scroll" style={{ maxHeight }}>
            <table className={`table table-sm table-bordered mb-0 align-middle kpi-sheet__table${banded ? " is-banded" : ""}`} style={{ minWidth: (banded ? 480 : 320) + (months.length + (oneMonth ? 0 : 1)) * 118 }}>
              <thead>
                <tr>
                  {banded && <th scope="col" className="kpi-sheet__corner kpi-sheet__corner--kpi">KPI</th>}
                  <th scope="col" className="kpi-sheet__corner kpi-sheet__corner--obj">Objective</th>
                  {months.map(({ label, month }) => <th key={month} scope="col" className="kpi-sheet__mhead" data-testid={`kpi-sheet-m${month}`}>{label} - {year}</th>)}
                  {!oneMonth && <th scope="col" className="kpi-sheet__mhead kpi-sheet__avg" title={`Average of the filled months${inRange ? ` (${span})` : ""} — blank months are left out`} data-testid="kpi-sheet-avg-head">Average</th>}
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => g.objectives.map((o, j) => (
                  <tr key={o._id} className={banded && j === g.objectives.length - 1 ? "is-group-end" : undefined} data-testid="kpi-sheet-row">
                    {banded && j === 0 && <th scope="rowgroup" rowSpan={g.objectives.length} className="kpi-sheet__label kpi-sheet__kpi" title={g.kpi ? `KPI: ${g.kpi}` : "No KPI set for this objective"} data-testid="kpi-sheet-kpi">{g.kpi || <span className="text-muted fw-normal">—</span>}</th>}
                    {headCell(o, banded && j > 0)}
                    {months.map((mo) => cell(o, mo))}
                    {!oneMonth && (() => {
                      const t = inRange ? yearByText(o, "avg", pickedMonth, lastMonth) : yearByText(o, "avg");
                      return <td className="text-center fw-semibold kpi-sheet__avg" data-testid="kpi-sheet-avg">{t === "—" ? <span className="text-muted">—</span> : t}</td>;
                    })()}
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </CardBody>}
    </Card>
  );
};

export default KpiSheet;
