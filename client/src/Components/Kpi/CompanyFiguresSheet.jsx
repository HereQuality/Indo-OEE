import React, { useRef } from "react";
import { Pencil } from "lucide-react";
import { Card, CardBody, CardHeader } from "reactstrap";
import { MONTHS } from "../../utils/kpi";
import { rangeLabel } from "../../utils/kpiDashboard";
import { cellTextOf, figureCellKey, figureProblem, fmtFigure, labelOf, rangeFigure, typedFigureOk } from "../../utils/companyMetrics";
import { TopScrollbar, useFitScroll } from "./kpiBits";

/**
 * The Company Level Objective sheet for a year, laid out like the company's own
 * sheet turned on its side (the same way as the KPI sheet): a row per figure,
 * a column per month, then the Year. The eight typed figures are boxes (type a
 * month's figure; the page's Save bar sends them together); the four Auto rows
 * are worked out from them. Like the KPI sheet, the Date in the header narrows
 * it to one month or a range (the last column is then the range's figure;
 * hidden for one month); each row's pencil changes its MOU.
 *
 *   grid      companyGrid(monthly, edits, units) — what each cell shows
 *   monthly   the saved months [{ month, values }] (rupees)
 *   edits     { "<key>:<month>": text } typed and not saved yet
 *   onCell    (key, month, text)
 *   month, toMonth   the Date picked: one month, or a range month..toMonth
 *   onEditFigure     (figure) — the pencil
 */
const CompanyFiguresSheet = ({ year, month: pickedMonth = 0, toMonth = 0, datePicker = null, grid, monthly = [], edits = {}, onCell, canEdit, onEditFigure, loading }) => {
  const box = useRef(null);
  const maxHeight = useFitScroll(box, true);
  const saved = (key, month) => monthly.find((r) => r.month === month)?.values?.[key];
  const lastMonth = toMonth > pickedMonth && toMonth <= 12 ? toMonth : pickedMonth;
  const narrowed = pickedMonth >= 1 && pickedMonth <= 12;
  const from = narrowed ? pickedMonth : 1;
  const to = narrowed ? lastMonth : 12;
  const oneMonth = from === to;
  const wholeYear = from === 1 && to === 12;
  const span = rangeLabel(from, to);
  const months = MONTHS.map((label, i) => ({ label, month: i + 1 })).filter(({ month }) => month >= from && month <= to);

  const cell = (row, month) => {
    const f = row.figure;
    const unit = row.unit;
    const shown = row.months[month - 1];
    const label = `${f.name} ${MONTHS[month - 1]} ${year}`;
    if (f.derived || !canEdit) {
      const blank = shown === null || shown === undefined;
      return (
        <td key={month} className={`text-center${f.derived ? " co-sheet__auto" : ""}${blank ? " kpi-cell--blank" : ""}`} title={f.derived ? `Worked out: ${f.how}` : ""} data-testid={`co-cell-${f.key}-${month}`}>
          {blank ? <span className="text-muted">—</span> : fmtFigure(f, shown, unit)}
        </td>
      );
    }
    const key = figureCellKey(f.key, month);
    const savedText = cellTextOf(f, saved(f.key, month));
    const text = key in edits ? edits[key] : savedText;
    const dirty = key in edits && String(edits[key]).trim() !== savedText;
    const problem = figureProblem(f, text, unit);
    return (
      <td key={month} className={`p-0${dirty ? " kpi-cell--dirty" : ""}${problem ? " kpi-cell--bad" : ""}`} title={problem || ""}>
        {unit === "Yes/No" ? (
          <select className="kpi-cell__input kpi-cell__select" aria-label={`${label} (Yes/No)`} value={text === "" ? "" : Number(text) >= 1 || /^y/i.test(text) ? "1" : "0"} onChange={(e) => onCell(f.key, month, e.target.value)} data-testid={`co-cell-${f.key}-${month}`}>
            <option value="">—</option>
            <option value="1">Yes</option>
            <option value="0">No</option>
          </select>
        ) : (
          <div className="kpi-cell__wrap">
            <input
              className={`kpi-cell__input text-center${unit === "%" ? "" : " co-sheet__input"}`}
              aria-label={`${label} (${unit})`}
              inputMode="decimal"
              value={text}
              onChange={(e) => { if (typedFigureOk(e.target.value, unit)) onCell(f.key, month, e.target.value); }}
              data-testid={`co-cell-${f.key}-${month}`}
            />
            {unit === "%" && <span className="kpi-cell__unit" aria-hidden="true">%</span>}
          </div>
        )}
      </td>
    );
  };

  return (
    <Card className="mb-3 border-0 shadow-sm kpi-sheet co-sheet" data-testid="co-sheet">
      <CardHeader className="bg-transparent d-flex flex-wrap align-items-center justify-content-between gap-2 py-2">
        <div className="min-w-0">
          <h6 className="mb-0">Company Level Objective <span className="text-muted fw-normal">· {oneMonth ? `${MONTHS[from - 1]} ` : wholeYear ? "" : `${span} `}{year}</span></h6>
          <div className="text-muted small">
            {loading ? "Loading…" : canEdit ? "Type a month's figure in its box, then Save · the pencil changes a figure's MOU · the Auto rows are worked out" : "The Auto rows are worked out"}
          </div>
        </div>
        {datePicker && <div className="d-flex flex-wrap gap-2">{datePicker}</div>}
      </CardHeader>
      <CardBody className="p-0">
        <TopScrollbar target={box} on testId="co-sheet-topscroll" />
        <div ref={box} className="table-responsive kpi-sheet__scroll" style={{ maxHeight }}>
          <table className="table table-sm table-bordered mb-0 align-middle kpi-sheet__table" style={{ minWidth: 320 + (months.length + (oneMonth ? 0 : 1)) * 118 }}>
            <thead>
              <tr>
                <th scope="col" className="kpi-sheet__corner kpi-sheet__corner--obj">Figure</th>
                {months.map(({ label, month }) => <th key={month} scope="col" className="kpi-sheet__mhead" data-testid={`co-sheet-m${month}`}>{label} - {year}</th>)}
                {!oneMonth && <th scope="col" className="kpi-sheet__mhead kpi-sheet__avg" title={`${wholeYear ? "The year" : span}: money, salary, electricity and complaints add up; stock, %, ratios are the average of the filled months.`} data-testid="co-sheet-total-head">{wholeYear ? "Year" : span}</th>}
              </tr>
            </thead>
            <tbody>
              {grid.rows.map((row) => {
                const f = row.figure;
                const total = rangeFigure(row, from, to);
                return (
                  <tr key={f.key} className={f.derived ? "co-sheet__auto-row" : undefined} data-testid="co-sheet-row">
                    <th scope="row" className={`kpi-sheet__label kpi-sheet__head${canEdit ? " has-edit" : ""}`}>
                      <div className="kpi-sheet__name" data-testid={`co-label-${f.key}`}>{labelOf(f, row.unit)}{f.derived && <span className="kpi-cell__tag kpi-cell__tag--auto">Auto</span>}</div>
                      {f.derived && <div className="kpi-sheet__obj">{f.how}</div>}
                      {canEdit && (
                        <button type="button" className="kpi-sheet__tool kpi-sheet__edit" aria-label={`Edit ${f.name}`} title="Edit (MOU)" onClick={() => onEditFigure(f)} data-testid={`co-edit-${f.key}`}><Pencil size={13} /></button>
                      )}
                    </th>
                    {months.map(({ month }) => cell(row, month))}
                    {!oneMonth && (
                      <td className="text-center fw-semibold kpi-sheet__avg" title={f.agg === "sum" ? `Total of ${span}` : `Average of the filled months, ${span}`} data-testid={`co-year-${f.key}`}>
                        {total === null || total === undefined ? <span className="text-muted">—</span> : fmtFigure(f, total, row.unit)}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardBody>
    </Card>
  );
};

export default CompanyFiguresSheet;
