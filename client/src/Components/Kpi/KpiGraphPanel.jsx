import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileSpreadsheet, Maximize2, Table2 } from "lucide-react";
import { Card, CardBody, CardHeader } from "reactstrap";
import Select, { components as SelectParts } from "react-select";
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import * as XLSX from "xlsx";
import { useAlert } from "../../context/AlertContext";
import { StatusBadge, TopScrollbar, useFitScroll } from "./kpiBits";
import KpiGraphDetail from "./KpiGraphDetail";
import { LINE_COLORS, MONTHS, chartKindOf, figureOf, fmtPct, fmtQty, fmtValue, kpiTitle, targetText, unitLabel, unitOf } from "../../utils/kpi";
import { YEAR_BY, defaultGraphPick, yearBy, yearByText } from "../../utils/kpiDashboard";

/**
 * The KPI page's Graph tab — the picked objectives' figures, month by month,
 * as one line each; then one small graph per objective with its target as a
 * dashed line; then the same figures in a table. Up to six lines draw by
 * themselves (the ones with figures first); the "Lines on the graph" box adds
 * or removes any. A long pick folds to a few chips and "+N more" (so does the legend).
 * A click on a small graph (or a bar of the big one) opens that objective large
 * — KpiGraphDetail: its figures as a big graph or as month cards. Downloads as Excel (the table) or PDF (chart + table,
 * through the browser's print-to-PDF). One Year button — Total or Avg — says
 * how every objective's Year figure is worked out (table, graphs, downloads).
 * `objectives` are already the year's and the picked department's.
 */
const AXIS = { tick: { fill: "#6b7799", fontSize: 12 }, axisLine: false, tickLine: false };
const GRID = { stroke: "#e6eaf4", strokeDasharray: "4 4", vertical: false };
const TIP = { contentStyle: { borderRadius: 12, border: "1px solid #e1e7f5", boxShadow: "0 .5rem 1.2rem rgba(30,42,74,.15)", fontSize: 13, padding: "8px 12px" }, labelStyle: { fontWeight: 700, color: "#1e2a4a", marginBottom: 4 }, cursor: { stroke: "#c9d5f5", strokeWidth: 1.5 } };
const dot = (color) => ({ r: 4, fill: color, stroke: "#fff", strokeWidth: 2 });
const activeDot = (color) => ({ r: 6, fill: color, stroke: "#fff", strokeWidth: 2 });

// With many lines picked, the box shows the first few chips and one "+N more"
// chip that opens the rest ("Show less" folds them again); the legend under
// the chart does the same. Nothing is unpicked — only folded out of sight.
const CHIPS_FOLDED = 4;
const LEGEND_FOLDED = 6;
// Keeps a click on "+N more" / "Show less" from opening the picker's list.
const noMenu = (e) => { e.preventDefault(); e.stopPropagation(); };
const PickChip = (props) => {
  const { index, selectProps } = props;
  const total = selectProps.value?.length || 0;
  if (total <= CHIPS_FOLDED + 1) return <SelectParts.MultiValue {...props} />;
  const toggle = (
    <button type="button" className="kpi-chip-more" aria-expanded={!!selectProps.chipsOpen} onMouseDown={noMenu} onTouchEnd={(e) => e.stopPropagation()} onClick={(e) => { noMenu(e); selectProps.onChipsOpen(!selectProps.chipsOpen); }} data-testid="kpi-graph-pick-more" title={selectProps.chipsOpen ? "Fold the list again — every line stays on the graph" : "Show every line on the graph"}>
      {selectProps.chipsOpen ? "Show less" : `+${total - CHIPS_FOLDED} more`}
    </button>
  );
  if (selectProps.chipsOpen) return index === total - 1 ? <><SelectParts.MultiValue {...props} />{toggle}</> : <SelectParts.MultiValue {...props} />;
  if (index < CHIPS_FOLDED) return <SelectParts.MultiValue {...props} />;
  return index === CHIPS_FOLDED ? toggle : null;
};

const KpiGraphPanel = ({ year, objectives, departmentName, loading }) => {
  const toast = useAlert();
  const chartRef = useRef(null);

  // Which lines are drawn: null = the default pick (recomputed when the objectives change).
  const idList = objectives.map((o) => String(o._id)).join(",");
  const [picked, setPicked] = useState(null);
  const [chipsOpen, setChipsOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  // The objective opened large (a small graph or a bar of the big chart was clicked); null = none.
  const [detailId, setDetailId] = useState(null);
  useEffect(() => { setPicked(null); setChipsOpen(false); setLegendOpen(false); setDetailId(null); }, [idList]);
  const shownIds = useMemo(() => new Set(picked ?? defaultGraphPick(objectives)), [picked, objectives]); // eslint-disable-line react-hooks/exhaustive-deps

  // One option per objective, named "Department · Objective (unit)" so two departments' same-named objectives read apart.
  const nameOf = (o) => `${o.department?.departmentName ? `${o.department.departmentName} · ` : ""}${kpiTitle(o)}${unitLabel(unitOf(o)) ? ` (${unitLabel(unitOf(o))})` : ""}`;
  const options = objectives.map((o) => ({ value: String(o._id), label: nameOf(o), unit: unitOf(o), months: o.monthsWithData || 0 }));
  const shown = objectives.filter((o) => shownIds.has(String(o._id)));
  const series = shown.map((o, i) => ({ key: o._id, name: nameOf(o), unit: unitOf(o), color: LINE_COLORS[i % LINE_COLORS.length] }));
  // The big chart's narrowest width: about 4px per bar in each of the 12 months, plus the axis. Narrower screens scroll it sideways.
  const chartMinWidth = 72 + 12 * Math.ceil((series.length * 4) / 0.82);
  const rows = MONTHS.map((m, i) => {
    const row = { month: m };
    // An empty month stays empty (null) — never a 0 that would draw a false dip.
    shown.forEach((o) => { row[o._id] = figureOf(o, o.months[i]); });
    row._scale = i === 0 ? 0 : i === 11 ? 100 : null; // invisible line that keeps an empty chart's axes at 0–100
    return row;
  });
  // The Year figure: the Total or the Average of the filled months, for every
  // objective alike (the one Year button; remembered) — blank until a month has one.
  const [yearHow, setYearHowState] = useState(() => (localStorage.getItem("kpiGraphYearBy") === "avg" ? "avg" : "total"));
  const setYearHow = (v) => { setYearHowState(v); try { localStorage.setItem("kpiGraphYearBy", v); } catch { /* private mode */ } };
  const yearLabel = yearHow === "avg" ? "Year average" : "Year total";
  const totals = Object.fromEntries(shown.map((o) => [o._id, yearBy(o, yearHow)]));
  const totalText = Object.fromEntries(shown.map((o) => [o._id, yearByText(o, yearHow)]));
  const noData = shown.every((o) => !(o.monthsWithData || 0));
  const targetOf = (o) => (o?.target && o.target.value !== null && o.target.value !== undefined && o.target.value !== "" ? Number(o.target.value) : null);
  const units = [...new Set(series.map((s) => s.unit))];
  const cellText = (v, unit) => (v === null || v === undefined ? "—" : fmtValue(v, unit));
  // Figures by month: its box fits the screen, with a sideways scrollbar over it too.
  const figsBox = useRef(null);
  const figsMaxHeight = useFitScroll(figsBox, series.length > 0);

  const fileStem = `KPI-Graph-${year}${departmentName ? `-${departmentName}` : ""}`.replace(/\s+/g, "-");

  const downloadExcel = () => {
    const header = ["Month", ...series.map((s) => s.name)];
    const body = rows.map((r) => [`${r.month} ${year}`, ...series.map((s) => r[s.key] ?? "")]);
    body.push([yearLabel, ...series.map((s) => totals[s.key] ?? "")]);
    const ws = XLSX.utils.aoa_to_sheet([header, ...body]);
    ws["!cols"] = header.map((h, i) => ({ wch: i === 0 ? 14 : Math.min(40, Math.max(12, String(h).length)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "By month");
    XLSX.writeFile(wb, `${fileStem}.xlsx`);
  };

  // The chart's own SVG and the table, printed on their own page — the print
  // dialog's "Save as PDF" writes the file.
  const downloadPdf = () => {
    const svg = chartRef.current?.querySelector("svg")?.outerHTML || "";
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
    const table = `<table><thead><tr><th>Month</th>${series.map((s) => `<th>${esc(s.name)}</th>`).join("")}</tr></thead><tbody>${rows
      .map((r) => `<tr><td>${r.month} ${year}</td>${series.map((s) => `<td class="n">${esc(cellText(r[s.key], s.unit))}</td>`).join("")}</tr>`)
      .join("")}<tr class="t"><td>${yearLabel}</td>${series.map((s) => `<td class="n">${esc(totalText[s.key])}</td>`).join("")}</tr></tbody></table>`;
    const legend = series.map((s) => `<span class="k"><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("");
    const w = window.open("", "_blank", "width=1000,height=800");
    if (!w) return toast.error("Allow pop-ups for this site to download the PDF");
    w.document.write(`<!doctype html><html><head><title>${esc(fileStem)}</title><style>
      body{font-family:Arial,sans-serif;margin:24px;color:#111}h1{font-size:18px;margin:0 0 4px}p{margin:0 0 12px;color:#555;font-size:12px}
      .k{display:inline-block;margin:0 14px 6px 0;font-size:12px}.k i{display:inline-block;width:14px;height:3px;vertical-align:middle;margin-right:5px;border-radius:2px}
      svg{max-width:100%;height:auto}table{border-collapse:collapse;width:100%;margin-top:16px;font-size:12px}th,td{border:1px solid #bbb;padding:4px 8px;text-align:left}
      td.n{text-align:right}tr.t td{font-weight:bold;background:#f2f2f2}@page{size:A4 landscape;margin:12mm}</style></head>
      <body><h1>KPI Graph — figures by month, ${year}${departmentName ? ` · ${esc(departmentName)}` : ""}</h1><p>${series.length} line${series.length === 1 ? "" : "s"}</p><div>${legend}</div>${svg}${table}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  };

  const pickerValue = options.filter((o) => shownIds.has(o.value));

  return (
    <>
      <Card className="mb-3 border-0 shadow-sm">
        <CardHeader className="bg-transparent d-flex flex-wrap align-items-center justify-content-between gap-2">
          <h6 className="mb-0">Figures by month · {year}{departmentName ? ` · ${departmentName}` : ""}</h6>
          <div className="d-flex flex-wrap gap-2">
            <button type="button" className="btn btn-outline-success btn-sm d-inline-flex align-items-center gap-1" onClick={downloadExcel} disabled={!series.length} title={`Excel file of the ${series.length} line${series.length === 1 ? "" : "s"} on the graph: a row per month, a column per objective`} data-testid="kpi-graph-excel">
              <FileSpreadsheet size={16} /> Download Excel · lines shown
            </button>
            <button type="button" className="btn btn-outline-danger btn-sm d-inline-flex align-items-center gap-1" onClick={downloadPdf} disabled={!series.length} title="Print the graph and its table to a PDF file">
              <Download size={16} /> Download PDF
            </button>
          </div>
        </CardHeader>
        <CardBody>
          {!objectives.length ? (
            <div className="text-center text-muted py-4">
              {loading ? "Loading…" : (
                <>
                  <div className="fw-semibold">No line to draw yet</div>
                  <div className="small">The graph shows one line per objective. Add an objective for {year}{departmentName ? ` in ${departmentName}` : ""} with the <strong>Add Objective</strong> button, and its figures by month appear here.</div>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="mb-3" data-testid="kpi-graph-pick">
                <div className="d-flex align-items-center gap-2">
                  <div className="kpi-period__label">Lines on the graph · {series.length} of {objectives.length}</div>
                  {series.length < objectives.length && (
                    <button type="button" className="kpi-chip-more kpi-chip-more--label" onClick={() => setPicked(null)} data-testid="kpi-graph-pick-all" title="Put every objective back on the graph">Select all</button>
                  )}
                </div>
                <Select
                  classNamePrefix="select"
                  aria-label="Lines on the graph"
                  isMulti
                  isSearchable
                  closeMenuOnSelect={false}
                  options={options}
                  value={pickerValue}
                  onChange={(list) => setPicked((list || []).map((o) => o.value))}
                  components={{ MultiValue: PickChip }}
                  chipsOpen={chipsOpen}
                  onChipsOpen={setChipsOpen}
                  placeholder="Pick the objectives to draw…"
                  noOptionsMessage={() => "No objective matches"}
                  formatOptionLabel={(o, { context }) => (context === "menu" ? (
                    <span className="d-flex justify-content-between align-items-center gap-2">
                      <span className="text-truncate">{o.label}</span>
                      <span className="badge bg-secondary-subtle text-secondary-emphasis" title="Months with a figure">{o.months}/12</span>
                    </span>
                  ) : o.label)}
                />
                <div className="text-muted small mt-1">
                  {objectives.length > 1 ? `Every objective of the department is on the graph — remove any here to compare fewer. ` : ""}
                  {units.length > 1 ? `Each line reads in its own unit (${units.map((u) => unitLabel(u) || u).join(", ")}); the table under the graph shows the exact figures.` : ""}
                </div>
              </div>
              {!series.length ? (
                <div className="text-center text-muted py-4">Pick at least one objective above to draw its line.</div>
              ) : (
                <>
                  {noData && (
                    <div className="alert alert-light border small py-2 mb-2" role="status" data-testid="kpi-graph-empty">
                      No figure typed yet for these lines — the graphs fill in as this year's figures are typed on the Dashboard or the Sheet.
                    </div>
                  )}
                  {/* Every objective is drawn, so with many of them the chart grows wider and scrolls sideways — each bar keeps a readable width. */}
                  <div className="kpi-graph__scroll" data-testid="kpi-graph-scroll">
                  <div ref={chartRef} style={{ width: "100%", minWidth: chartMinWidth, height: "min(55vh, 380px)", minHeight: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={rows} margin={{ top: 8, right: 16, left: 0, bottom: 0 }} barCategoryGap="18%" barGap={series.length > 8 ? 1 : 2}>
                        <CartesianGrid {...GRID} />
                        <XAxis dataKey="month" {...AXIS} />
                        <YAxis type="number" tickFormatter={(v) => fmtQty(v)} width={56} domain={[0, "auto"]} {...AXIS} />
                        <Tooltip {...TIP} cursor={{ fill: "rgba(79, 70, 229, .06)" }} formatter={(v, name, item) => [cellText(v, series.find((s) => s.key === item?.dataKey)?.unit), name]} />
                        {noData && <Line dataKey="_scale" stroke="none" dot={false} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />}
                        {series.map((s) => (
                          <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} cursor="pointer" onClick={() => setDetailId(String(s.key))} />
                        ))}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  </div>
                  <ul className={`kpi-graph__legend${legendOpen ? " is-open" : ""}`} aria-label="Lines" data-testid="kpi-graph-legend">
                    {(series.length > LEGEND_FOLDED + 1 && !legendOpen ? series.slice(0, LEGEND_FOLDED) : series).map((s) => (
                      <li key={s.key}><span className="kpi-graph__swatch" style={{ background: s.color }} />{s.name}</li>
                    ))}
                    {series.length > LEGEND_FOLDED + 1 && (
                      <li className="kpi-graph__legend-more">
                        <button type="button" className="kpi-chip-more" aria-expanded={legendOpen} onClick={() => setLegendOpen((v) => !v)} data-testid="kpi-graph-legend-more">
                          {legendOpen ? "Show less" : `+${series.length - LEGEND_FOLDED} more`}
                        </button>
                      </li>
                    )}
                  </ul>
                </>
              )}
            </>
          )}
        </CardBody>
      </Card>

      {series.length > 0 && (
        <Card className="mb-3 border-0 shadow-sm">
          <CardHeader className="bg-transparent"><h6 className="mb-0">One graph per objective · bars for counts and ₹, area for %, line for ratio and days, tiles for Yes/No · the target is the dashed line</h6></CardHeader>
          <CardBody>
            <div className="kpi-graph__grid" data-testid="kpi-graph-grid">
              {shown.map((o, i) => {
                const s = series[i];
                const unit = s.unit;
                const target = targetOf(o);
                const data = rows.map((r) => ({ month: r.month, v: r[o._id], _scale: r._scale }));
                const has = (o.monthsWithData || 0) > 0;
                const scaleless = !has && target === null;
                return (
                  <div
                    key={o._id}
                    className="kpi-graph__mini is-clickable"
                    style={{ "--kpi-line": s.color }}
                    data-testid="kpi-graph-mini"
                    role="button"
                    tabIndex={0}
                    aria-label={`Open ${kpiTitle(o)} large`}
                    title="Click to open this graph large"
                    onClick={() => setDetailId(String(o._id))}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setDetailId(String(o._id)); } }}
                  >
                    <div className="d-flex justify-content-between align-items-start gap-2">
                      <div className="min-w-0">
                        <div className="fw-semibold text-truncate" title={s.name}><span className="kpi-graph__swatch" style={{ background: s.color }} />{kpiTitle(o)}</div>
                        <div className="text-muted small">{o.department?.departmentName ? `${o.department.departmentName} · ` : ""}{targetText(o)}</div>
                      </div>
                      <div className="text-end small flex-shrink-0">
                        <div><span className="text-muted">{yearLabel}</span> <strong>{totalText[o._id]}</strong></div>
                        {o.yearPct !== null && o.yearPct !== undefined ? <div>{fmtPct(o.yearPct)} <StatusBadge status={o.yearStatus} /></div> : !has ? <div className="text-muted">No figure yet</div> : null}
                      </div>
                    </div>
                    {chartKindOf(unit) === "tiles" ? (
                      <div className="kpi-graph__tiles" role="img" aria-label={`${kpiTitle(o)}: Yes / No by month`}>
                        {data.map((d) => {
                          const v = d.v;
                          const cls = v === null || v === undefined ? "is-empty" : Number(v) >= 1 ? "is-yes" : "is-no";
                          return (
                            <div key={d.month} className={`kpi-graph__tile ${cls}`} title={`${d.month} ${year}: ${cellText(v, unit)}`}>
                              <span>{d.month[0]}</span>
                              <strong>{v === null || v === undefined ? "—" : Number(v) >= 1 ? "Yes" : "No"}</strong>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                    <div style={{ width: "100%", height: 170 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={data} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                          <defs>
                            <linearGradient id={`kpi-fill-${o._id}`} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={s.color} stopOpacity={0.35} />
                              <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid {...GRID} />
                          <XAxis dataKey="month" {...AXIS} tick={{ fill: "#6b7799", fontSize: 10 }} interval={0} tickFormatter={(m) => m[0]} />
                          <YAxis type="number" {...AXIS} tick={{ fill: "#6b7799", fontSize: 10 }} tickFormatter={(v) => fmtQty(v)} width={48} domain={[0, unit === "%" ? (max) => Math.max(100, max) : "auto"]} />
                          <Tooltip {...TIP} cursor={chartKindOf(unit) === "bar" ? { fill: "rgba(79, 70, 229, .06)" } : undefined} labelFormatter={(m) => `${m} ${year}`} formatter={(v) => [cellText(v, unit), kpiTitle(o)]} />
                          {scaleless && <Line dataKey="_scale" stroke="none" dot={false} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />}
                          {target !== null && <ReferenceLine y={target} stroke={s.color} strokeDasharray="5 4" strokeOpacity={0.8} label={{ value: `Target ${fmtValue(target, unit)}`, position: "insideTopRight", fontSize: 10, fill: s.color, fontWeight: 600 }} />}
                          {chartKindOf(unit) === "bar" && <Bar dataKey="v" name={kpiTitle(o)} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />}
                          {chartKindOf(unit) === "area" && <Area type="monotone" dataKey="v" name={kpiTitle(o)} stroke={s.color} strokeWidth={2.5} fill={`url(#kpi-fill-${o._id})`} dot={dot(s.color)} activeDot={activeDot(s.color)} connectNulls isAnimationActive={false} />}
                          {chartKindOf(unit) === "line" && <Line type="linear" dataKey="v" name={kpiTitle(o)} stroke={s.color} strokeWidth={2.5} strokeLinecap="round" dot={{ r: 5, fill: "#fff", stroke: s.color, strokeWidth: 2.5 }} activeDot={activeDot(s.color)} connectNulls isAnimationActive={false} />}
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                    )}
                    <div className="kpi-graph__open" aria-hidden="true"><Maximize2 size={12} /> Open</div>
                  </div>
                );
              })}
            </div>
          </CardBody>
        </Card>
      )}

      {series.length > 0 && (
        <Card className="border-0 shadow-sm mb-4">
          <CardHeader className="kpi-figs__header d-flex flex-wrap align-items-center justify-content-between gap-2" data-testid="kpi-figs-header">
            <div className="kpi-figs__title">
              <span className="kpi-figs__icon" aria-hidden="true"><Table2 size={18} /></span>
              <div style={{ minWidth: 0 }}>
                <h6 className="mb-0">Figures by month</h6>
                <div className="kpi-figs__sub">{series.length} objective{series.length === 1 ? "" : "s"} on the graph · {year}{departmentName ? ` · ${departmentName}` : ""}</div>
              </div>
            </div>
            <div className="kpi-figs__yearby">
              <span className="kpi-figs__yearby-label">Year figure</span>
              <div className="btn-group btn-group-sm kpi-figs__seg" role="group" aria-label="Year figure: total or average of the filled months" data-testid="kpi-figs-yearby">
                {YEAR_BY.map((b) => (
                  <button key={b.value} type="button" className={`btn ${yearHow === b.value ? "is-on" : ""}`} aria-pressed={yearHow === b.value} onClick={() => setYearHow(b.value)} title={b.value === "avg" ? "Average of the filled months" : "Total of the filled months"}>{b.label}</button>
                ))}
              </div>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            {/* A row per objective (its line colour, name, department · MOU), a column per month, then the Year figure. */}
            <TopScrollbar target={figsBox} on={series.length > 0} testId="kpi-figs-topscroll" />
            <div ref={figsBox} className="table-responsive kpi-figs__scroll" style={{ maxHeight: figsMaxHeight }}>
              <table className="table mb-0 align-middle kpi-figs" style={{ minWidth: 280 + 13 * 100 }} data-testid="kpi-figs">
                <thead>
                  <tr>
                    <th scope="col" className="kpi-figs__label">Objective</th>
                    {rows.map((r) => <th key={r.month} scope="col" className="kpi-figs__mhead">{r.month} {year}</th>)}
                    <th scope="col" className="kpi-figs__mhead kpi-figs__year" data-testid="kpi-figs-year-head">{yearLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((o, i) => {
                    const s = series[i];
                    return (
                      <tr key={o._id} data-testid="kpi-figs-row">
                        <th scope="row" className="kpi-figs__label kpi-figs__head" title={s.name}>
                          <span className="kpi-figs__name"><span className="kpi-figs__bar" style={{ background: s.color }} />{kpiTitle(o)}</span>
                          <span className="kpi-figs__meta">{[o.department?.departmentName, unitLabel(s.unit)].filter(Boolean).join(" · ")}</span>
                        </th>
                        {rows.map((r) => (r[s.key] === null ? <td key={r.month} className="kpi-figs__empty">—</td> : <td key={r.month} className="kpi-figs__num">{cellText(r[s.key], s.unit)}</td>))}
                        {totals[s.key] === null ? <td className="kpi-figs__empty kpi-figs__year">—</td> : <td className="kpi-figs__num kpi-figs__year" data-testid="kpi-figs-year">{totalText[s.key]}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      )}

      {detailId && shownIds.has(detailId) && (() => {
        const at = shown.findIndex((x) => String(x._id) === detailId);
        return (
          <KpiGraphDetail
            key="kpi-detail"
            objective={shown[at]}
            color={series[at]?.color}
            year={year}
            yearHow={yearHow}
            list={shown}
            onPick={setDetailId}
            onClose={() => setDetailId(null)}
          />
        );
      })()}
    </>
  );
};

export default KpiGraphPanel;
