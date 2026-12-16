import React, { useState } from "react";
import { BarChart3, ChevronLeft, ChevronRight, LayoutGrid, X } from "lucide-react";
import { Modal } from "reactstrap";
import { Area, Bar, CartesianGrid, ComposedChart, LabelList, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Progress, StatusBadge } from "./kpiBits";
import { MONTHS, chartKindOf, figureOf, fmtPct, fmtQty, fmtValue, kpiSub, kpiTitle, targetText, thisMonth, thisYear, unitLabel, unitOf } from "../../utils/kpi";
import { SHEET_EXTRA_ROWS, latestMonth, yearByText } from "../../utils/kpiDashboard";

/**
 * One objective, large: opens when a small graph (or a bar of the big chart)
 * is clicked. On top, its Target, Baseline, Year figure, Achievement and how
 * many months are filled; under them a Graph | Cards switch — the twelve
 * months as a big chart with each figure written on it, or as one card per
 * month (figure, % of target, status, where the figure came from). Esc, the
 * Close button or a click outside closes it; Previous / Next step through the
 * objectives on the graph.
 */
const FULL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SOURCE_TEXT = { manual: "Typed on the sheet", auto: "From the software", excel: "From Excel", entries: "From the data entries" };
const AXIS = { tick: { fill: "#6b7799", fontSize: 12 }, axisLine: false, tickLine: false };
const GRID = { stroke: "#e6eaf4", strokeDasharray: "4 4", vertical: false };
const statusKey = (s) => (s === "On track" ? "good" : s === "Near" ? "near" : s === "Behind" ? "behind" : "none");

// The figure written over each point / bar: short, in the objective's unit.
const shortValue = (v, unit) => {
  if (v === null || v === undefined) return "";
  if (unit === "%") return `${Number(v).toFixed(1)}%`;
  if (unit === "Rs") return `₹${fmtQty(v)}`;
  return fmtValue(v, unit);
};

const KpiGraphDetail = ({ objective: o, color, year, yearHow, list = [], onPick, onClose }) => {
  const [view, setView] = useState("graph");
  if (!o) return null;
  const unit = unitOf(o);
  const kind = chartKindOf(unit);
  const target = o?.target && o.target.value !== null && o.target.value !== undefined && o.target.value !== "" ? Number(o.target.value) : null;
  const baselineRow = SHEET_EXTRA_ROWS.find((r) => r.key === "baseline");
  const baselineText = baselineRow.text(o) || "—";
  const baselineNum = o?.baseline && o.baseline.value !== null && o.baseline.value !== undefined && o.baseline.value !== "" && Number.isFinite(Number(o.baseline.value)) ? Number(o.baseline.value) : null;
  const months = MONTHS.map((m, i) => {
    const row = (o.months || []).find((r) => r.month === i + 1) || { month: i + 1 };
    return { ...row, label: m, v: figureOf(o, row) };
  });
  const filled = months.filter((m) => m.v !== null && m.v !== undefined);
  const latest = latestMonth(o);
  // The best month: the highest figure, or the lowest when lower is better.
  const best = kind === "tiles" || !filled.length ? null : filled.reduce((a, b) => ((o.direction === "down" ? b.v < a.v : b.v > a.v) ? b : a));
  const yearLabel = yearHow === "avg" ? "Year average" : "Year total";
  const nowMonth = Number(year) === thisYear() ? thisMonth() : null;
  const at = list.findIndex((x) => String(x._id) === String(o._id));
  const prev = at > 0 ? list[at - 1] : null;
  const next = at >= 0 && at < list.length - 1 ? list[at + 1] : null;
  const fillId = `kpi-detail-fill-${o._id}`;
  const tipText = (m) => {
    if (m.v === null || m.v === undefined) return "No figure";
    const pct = m.pctOfTarget !== null && m.pctOfTarget !== undefined ? ` · ${fmtPct(m.pctOfTarget)} of target` : "";
    return `${fmtValue(m.v, unit)}${pct}${m.status ? ` · ${m.status}` : ""}`;
  };

  const stats = [
    { key: "target", label: "Target", value: target === null ? "No target" : targetText(o).replace(/^Target\s+/, ""), sub: target === null ? "Set it on the KPI sheet" : o.targetPeriod === "Yearly" ? "For the whole year" : "For each month" },
    { key: "baseline", label: "Baseline", value: baselineText, sub: baselineText === "—" ? "Not set" : "Where it started" },
    { key: "year", label: yearLabel, value: yearByText(o, yearHow), sub: filled.length ? `${yearHow === "avg" ? "Average" : "Total"} of ${filled.length} filled month${filled.length === 1 ? "" : "s"}` : "No month filled yet" },
    { key: "pct", label: "Achievement", value: o.yearPct === null || o.yearPct === undefined ? "—" : fmtPct(o.yearPct), badge: o.yearStatus, bar: o.yearPct, sub: o.yearPct === null || o.yearPct === undefined ? (target === null ? "Needs a target" : "Needs a figure") : null },
    { key: "latest", label: "Latest month", value: latest ? fmtValue(figureOf(o, latest), unit) : "—", sub: latest ? `${FULL_MONTHS[latest.month - 1]} ${year}` : "No figure yet" },
    ...(best ? [{ key: "best", label: "Best month", value: fmtValue(best.v, unit), sub: `${FULL_MONTHS[best.month - 1]} ${year}${o.direction === "down" ? " · lowest" : ""}` }] : []),
  ];

  return (
    <Modal isOpen toggle={onClose} centered scrollable size="xl" className="kpi-detail" contentClassName="kpi-detail__content" keyboard fade={false} data-testid="kpi-detail" aria-labelledby="kpi-detail-title">
      <div className="kpi-detail__head" style={{ "--kpi-line": color }}>
        <div className="kpi-detail__title">
          <span className="kpi-detail__dot" style={{ background: color }} aria-hidden="true" />
          <div style={{ minWidth: 0 }}>
            <h5 className="mb-0" id="kpi-detail-title">{kpiTitle(o)}</h5>
            {kpiSub(o) && <div className="kpi-detail__sub">{kpiSub(o)}</div>}
            <div className="kpi-detail__meta">
              {[o.department?.departmentName, unitLabel(unit) ? `MOU ${unitLabel(unit)}` : "", String(year), o.owner ? `Owner ${o.owner}` : ""].filter(Boolean).join(" · ")}
            </div>
          </div>
        </div>
        <button type="button" className="btn btn-light btn-sm kpi-detail__close" onClick={onClose} data-testid="kpi-detail-close" title="Close (Esc)">
          <X size={16} /> Close
        </button>
      </div>

      <div className="modal-body kpi-detail__body">
        <div className="kpi-detail__stats" data-testid="kpi-detail-stats">
          {stats.map((s) => (
            <div key={s.key} className="kpi-detail__stat">
              <div className="kpi-detail__stat-label">{s.label}</div>
              <div className="kpi-detail__stat-value">{s.value} {s.badge && <StatusBadge status={s.badge} />}</div>
              {s.bar !== null && s.bar !== undefined && <div className="mt-1"><Progress pct={s.bar} status={s.badge} /></div>}
              {s.sub && <div className="kpi-detail__stat-sub">{s.sub}</div>}
            </div>
          ))}
        </div>
        {o.remarks && <div className="kpi-detail__remarks"><strong>Remarks:</strong> {o.remarks}</div>}

        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-3 mb-2">
          <div className="kpi-detail__section">Month by month · {year}</div>
          <div className="btn-group btn-group-sm kpi-figs__seg" role="group" aria-label="Show as graph or cards" data-testid="kpi-detail-view">
            <button type="button" className={`btn ${view === "graph" ? "is-on" : ""}`} aria-pressed={view === "graph"} onClick={() => setView("graph")}><BarChart3 size={14} className="me-1" />Graph</button>
            <button type="button" className={`btn ${view === "cards" ? "is-on" : ""}`} aria-pressed={view === "cards"} onClick={() => setView("cards")}><LayoutGrid size={14} className="me-1" />Cards</button>
          </div>
        </div>

        {view === "graph" ? (
          kind === "tiles" ? (
            <div className="kpi-graph__tiles kpi-detail__tiles" role="img" aria-label={`${kpiTitle(o)}: Yes / No by month`} data-testid="kpi-detail-graph">
              {months.map((m) => {
                const cls = m.v === null || m.v === undefined ? "is-empty" : Number(m.v) >= 1 ? "is-yes" : "is-no";
                return (
                  <div key={m.label} className={`kpi-graph__tile ${cls}`} title={`${m.label} ${year}: ${tipText(m)}`}>
                    <span>{m.label}</span>
                    <strong>{m.v === null || m.v === undefined ? "—" : Number(m.v) >= 1 ? "Yes" : "No"}</strong>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="kpi-detail__chart" data-testid="kpi-detail-graph">
              {!filled.length && <div className="kpi-detail__empty">No figure typed yet for {year} — the graph fills in as the months are typed on the Dashboard or the Sheet.</div>}
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={months.map((m, i) => ({ ...m, _scale: !filled.length && target === null ? (i === 0 ? 0 : i === 11 ? 100 : null) : null }))} margin={{ top: 28, right: 24, left: 4, bottom: 4 }}>
                  <defs>
                    <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                      <stop offset="100%" stopColor={color} stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="label" {...AXIS} interval={0} />
                  <YAxis type="number" {...AXIS} tickFormatter={(v) => fmtQty(v)} width={64} domain={[0, unit === "%" ? (max) => Math.max(100, max) : "auto"]} />
                  <Tooltip
                    contentStyle={{ borderRadius: 12, border: "1px solid #e1e7f5", boxShadow: "0 .5rem 1.2rem rgba(30,42,74,.15)", fontSize: 13, padding: "8px 12px" }}
                    labelStyle={{ fontWeight: 700, color: "#1e2a4a", marginBottom: 4 }}
                    cursor={kind === "bar" ? { fill: "rgba(79, 70, 229, .06)" } : { stroke: "#c9d5f5", strokeWidth: 1.5 }}
                    labelFormatter={(m) => `${FULL_MONTHS[MONTHS.indexOf(m)] || m} ${year}`}
                    formatter={(v, _n, item) => [tipText(item?.payload || {}), kpiTitle(o)]}
                  />
                  {!filled.length && target === null && <Line dataKey="_scale" stroke="none" dot={false} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />}
                  {baselineNum !== null && <ReferenceLine y={baselineNum} stroke="#94a3b8" strokeDasharray="3 4" label={{ value: `Baseline ${fmtValue(baselineNum, unit)}`, position: "insideBottomLeft", fontSize: 11, fill: "#64748b", fontWeight: 600 }} />}
                  {target !== null && <ReferenceLine y={target} stroke={color} strokeDasharray="6 4" strokeWidth={1.5} label={{ value: `Target ${fmtValue(target, unit)}`, position: "insideTopRight", fontSize: 12, fill: color, fontWeight: 700 }} />}
                  {kind === "bar" && (
                    <Bar dataKey="v" name={kpiTitle(o)} fill={color} radius={[6, 6, 0, 0]} maxBarSize={42} isAnimationActive={false}>
                      <LabelList dataKey="v" position="top" formatter={(v) => shortValue(v, unit)} style={{ fontSize: 11, fontWeight: 700, fill: "#33406b" }} />
                    </Bar>
                  )}
                  {kind === "area" && (
                    <Area type="monotone" dataKey="v" name={kpiTitle(o)} stroke={color} strokeWidth={3} fill={`url(#${fillId})`} dot={{ r: 5, fill: color, stroke: "#fff", strokeWidth: 2 }} activeDot={{ r: 7, fill: color, stroke: "#fff", strokeWidth: 2 }} connectNulls isAnimationActive={false}>
                      <LabelList dataKey="v" position="top" offset={10} formatter={(v) => shortValue(v, unit)} style={{ fontSize: 11, fontWeight: 700, fill: "#33406b" }} />
                    </Area>
                  )}
                  {kind === "line" && (
                    <Line type="linear" dataKey="v" name={kpiTitle(o)} stroke={color} strokeWidth={3} strokeLinecap="round" dot={{ r: 6, fill: "#fff", stroke: color, strokeWidth: 3 }} activeDot={{ r: 8, fill: color, stroke: "#fff", strokeWidth: 2 }} connectNulls isAnimationActive={false}>
                      <LabelList dataKey="v" position="top" offset={12} formatter={(v) => shortValue(v, unit)} style={{ fontSize: 11, fontWeight: 700, fill: "#33406b" }} />
                    </Line>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )
        ) : (
          <div className="kpi-detail__months" data-testid="kpi-detail-cards">
            {months.map((m) => {
              const has = m.v !== null && m.v !== undefined;
              const st = has ? statusKey(m.status) : "empty";
              return (
                <div key={m.label} className={`kpi-detail__month is-${st}${nowMonth === m.month ? " is-now" : ""}`} data-testid="kpi-detail-month">
                  <div className="kpi-detail__month-top">
                    <span className="kpi-detail__month-name">{FULL_MONTHS[m.month - 1]}</span>
                    {nowMonth === m.month && <span className="kpi-detail__now">This month</span>}
                  </div>
                  <div className="kpi-detail__month-value">{has ? fmtValue(m.v, unit) : "No figure"}</div>
                  {has && (
                    <div className="kpi-detail__month-meta">
                      {m.pctOfTarget !== null && m.pctOfTarget !== undefined ? <span>{fmtPct(m.pctOfTarget)} of target</span> : <span className="text-muted">{target === null ? "No target" : "—"}</span>}
                      {m.status && <StatusBadge status={m.status} />}
                    </div>
                  )}
                  {has && o.source !== "manual" && (
                    <div className="kpi-detail__month-src">{fmtQty(m.okQty)} OK · {fmtQty(m.rejectedQty || 0)} rejected</div>
                  )}
                  {has && m.source && <div className="kpi-detail__month-src">{SOURCE_TEXT[m.source] || ""}</div>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="modal-footer kpi-detail__foot">
        <div className="d-flex gap-2 me-auto">
          <button type="button" className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1" disabled={!prev} onClick={() => prev && onPick(String(prev._id))} data-testid="kpi-detail-prev" title={prev ? kpiTitle(prev) : ""}>
            <ChevronLeft size={16} /> Previous
          </button>
          <button type="button" className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1" disabled={!next} onClick={() => next && onPick(String(next._id))} data-testid="kpi-detail-next" title={next ? kpiTitle(next) : ""}>
            Next <ChevronRight size={16} />
          </button>
          {at >= 0 && <span className="small text-muted align-self-center">{at + 1} of {list.length}</span>}
        </div>
        <span className="small text-muted d-none d-sm-inline">Esc also closes</span>
        <button type="button" className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1" onClick={onClose} data-testid="kpi-detail-close-foot">
          <X size={16} /> Close
        </button>
      </div>
    </Modal>
  );
};

export default KpiGraphDetail;
