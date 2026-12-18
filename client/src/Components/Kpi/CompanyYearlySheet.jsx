import React, { useRef } from "react";
import { Card, CardBody, CardHeader } from "reactstrap";
import { FIGURES, fmtYearly, labelOf, unitOfFigure, yearlyRows } from "../../utils/companyMetrics";
import { TopScrollbar } from "./kpiBits";

/**
 * The company sheet's Yearly tab, under the monthly sheet: a row per April–March
 * year ("Avg 22-23" = Apr 2022 – Mar 2023), oldest first, and a column per
 * figure in the sheet's order — every year from Avg 22-23 to this one, a "—"
 * where a year has no figures yet. Each figure is the average of that year's months
 * that have it — Total Sales too (an average month, the tab's "Avg"); the Auto
 * ones are worked out month by month, then averaged. Read only: it follows the
 * saved months.
 *
 *   yearly   summary.yearly — [{ fy, label, months, values }] (rupees)
 *   units    summary.figureUnits — a changed MOU changes the heading and how its figures show
 */
const CompanyYearlySheet = ({ yearly, units = {}, loading }) => {
  const box = useRef(null);
  const rows = yearlyRows(yearly);
  return (
    <Card className="mb-3 border-0 shadow-sm kpi-sheet co-sheet co-yearly" data-testid="co-yearly">
      <CardHeader className="bg-transparent py-2">
        <h6 className="mb-0">Yearly <span className="text-muted fw-normal">· April – March</span></h6>
        <div className="text-muted small">
          {loading && !rows.length ? "Loading…" : "Each figure is the average of the year's months that have it — Total Sales too (an average month) · money in Lakhs · Avg 22-23 is Apr 2022 – Mar 2023"}
        </div>
      </CardHeader>
      <CardBody className="p-0">
        {rows.length === 0 ? (
          <div className="text-muted small px-3 py-3 border-top" data-testid="co-yearly-empty">
            {loading ? "Loading…" : "No saved months yet — each April–March year shows here once its figures are saved or uploaded from Excel."}
          </div>
        ) : (
          <>
            <TopScrollbar target={box} on testId="co-yearly-topscroll" />
            <div ref={box} className="table-responsive kpi-sheet__scroll">
              <table className="table table-sm table-bordered mb-0 align-middle kpi-sheet__table co-yearly__table" style={{ minWidth: 120 + FIGURES.length * 118 }}>
                <thead>
                  <tr>
                    <th scope="col" className="kpi-sheet__corner co-yearly__year">Year</th>
                    {FIGURES.map((f) => (
                      <th key={f.key} scope="col" className="co-yearly__head" title={f.derived ? `Worked out each month (${f.how}), then averaged` : undefined} data-testid={`co-yearly-head-${f.key}`}>
                        {labelOf(f, unitOfFigure(f, units))}
                        {f.derived && <span className="kpi-cell__tag kpi-cell__tag--auto ms-1">Auto</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.fy} data-testid="co-yearly-row">
                      <th scope="row" className="kpi-sheet__label co-yearly__year" title={`${r.span} · ${r.months ? `${r.months} month${r.months === 1 ? "" : "s"} with figures` : "no figures yet"}`}>
                        <div className="co-yearly__label" data-testid={`co-yearly-label-${r.fy}`}>{r.label}</div>
                        {r.months > 0 && r.months < 12 && <div className="co-yearly__months">{r.months} month{r.months === 1 ? "" : "s"}</div>}
                      </th>
                      {FIGURES.map((f) => {
                        const v = r.cells[f.key];
                        return (
                          <td key={f.key} className={`text-center${f.derived ? " co-sheet__auto" : ""}`} data-testid={`co-yearly-${f.key}-${r.fy}`}>
                            {v === null ? <span className="text-muted">—</span> : fmtYearly(f, v, unitOfFigure(f, units))}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
};

export default CompanyYearlySheet;
