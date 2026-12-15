import React from "react";
import { ArrowRight, Plus } from "lucide-react";
import { statusCounts } from "../../utils/kpiDashboard";

/**
 * The KPI page's front: every department as a card, side by side. Click one
 * and its objectives open on their own page (the URL carries the department,
 * so Back returns here).
 *
 *   groups  [{ department, objectives }]  (utils/kpiDashboard groupByDepartment)
 */
const KpiDepartmentGrid = ({ groups, year, onOpen, onAdd, loading }) => {
  if (!groups.length) return null;
  return (
    <div className="kpi-dept-grid" data-testid="kpi-dept-grid">
      {groups.map(({ department: d, objectives }) => {
        const counts = statusCounts(objectives);
        const filled = objectives.reduce((a, o) => a + (o.monthsWithData || 0), 0);
        const open = () => onOpen(d);
        const total = objectives.length * 12;
        const pct = total ? Math.round((filled / total) * 100) : 0;
        const rated = counts["On track"] + counts.Near + counts.Behind;
        const seg = (n) => (rated ? `${(n / rated) * 100}%` : "0%");
        const initials = d.departmentName.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
        return (
          <div key={d._id} className="kpi-dept-card" role="link" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }} title={`Open ${d.departmentName}'s objectives for ${year}`} data-testid="kpi-dept-card">
            <div className="kpi-dept-card__head d-flex align-items-center gap-3">
              <div className="kpi-dept-card__avatar" aria-hidden="true">{initials}</div>
              <div className="min-w-0 flex-grow-1">
                <div className="kpi-dept-card__name"><span>{d.departmentName}</span></div>
                <div className="text-muted small">{objectives.length} objective{objectives.length === 1 ? "" : "s"} · {year}</div>
              </div>
            </div>
            {objectives.length ? (
              <>
                <div className="kpi-dept-card__mid">
                <div className="kpi-dept-card__progress">
                  <div className="d-flex justify-content-between small text-muted mb-1">
                    <span>Months filled</span>
                    <span><strong className="text-body">{filled}</strong> / {total} · {pct}%</span>
                  </div>
                  <div className="kpi-dept-card__bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${pct}%` }} /></div>
                </div>
                <div className="kpi-dept-card__split" title="On track / Near / Behind">
                  <span className="bg-success" style={{ width: seg(counts["On track"]) }} />
                  <span className="bg-warning" style={{ width: seg(counts.Near) }} />
                  <span className="bg-danger" style={{ width: seg(counts.Behind) }} />
                </div>
                </div>
                <div className="kpi-dept-card__facts">
                  <span className="kpi-chip kpi-chip--ok"><strong>{counts["On track"]}</strong> on track</span>
                  <span className="kpi-chip kpi-chip--near"><strong>{counts.Near}</strong> near</span>
                  <span className="kpi-chip kpi-chip--bad"><strong>{counts.Behind}</strong> behind</span>
                </div>
              </>
            ) : (
              <div className="kpi-dept-card__facts kpi-dept-card__facts--empty text-muted">
                {loading ? "Loading…" : "No objective yet"}
                {onAdd && !loading && (
                  <button type="button" className="btn btn-link btn-sm p-0 ms-1 d-inline-flex align-items-center gap-1" onClick={(e) => { e.stopPropagation(); onAdd(d); }} data-testid="kpi-dept-card-add">
                    <Plus size={13} /> Add Objective
                  </button>
                )}
              </div>
            )}
            <ArrowRight size={20} className="flex-shrink-0 kpi-dept-card__arrow" />
          </div>
        );
      })}
    </div>
  );
};

export default KpiDepartmentGrid;
