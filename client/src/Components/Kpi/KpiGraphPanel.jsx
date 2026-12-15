import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { Card, CardBody, CardHeader } from "reactstrap";
import Select from "react-select";
import { Area, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import * as XLSX from "xlsx";
import { useAlert } from "../../context/AlertContext";
import { StatusBadge } from "./kpiBits";
import { LINE_COLORS, MONTHS, fmtPct, fmtQty, fmtValue, targetText, unitLabel, unitOf } from "../../utils/kpi";
import { GRAPH_MAX_DEFAULT, defaultGraphPick, yearText } from "../../utils/kpiDashboard";

/**
 * The KPI page's Graph tab — the picked objectives' figures, month by month,
 * as one line each; then one small graph per objective with its target as a
 * dashed line; then the same figures in a table. Up to six lines draw by
 * themselves (the ones with figures first); the "Lines on the graph" box adds
 * or removes any. Downloads as Excel (the table) or PDF (chart + table,
 * through the browser's print-to-PDF).
 * `objectives` are already the year's and the picked department's.
 */
const AXIS = { tick: { fill: "#6b7799", fontSize: 12 }, axisLine: false, tickLine: false };
const GRID = { stroke: "#e6eaf4", strokeDasharray: "4 4", vertical: false };
const TIP = { contentStyle: { borderRadius: 12, border: "1px solid #e1e7f5", boxShadow: "0 .5rem 1.2rem rgba(30,42,74,.15)", fontSize: 13, padding: "8px 12px" }, labelStyle: { fontWeight: 700, color: "#1e2a4a", marginBottom: 4 }, cursor: { stroke: "#c9d5f5", strokeWidth: 1.5 } };
const dot = (color) => ({ r: 4, fill: color, stroke: "#fff", strokeWidth: 2 });
const activeDot = (color) => ({ r: 6, fill: color, stroke: "#fff", strokeWidth: 2 });

const KpiGraphPanel = ({ year, objectives, departmentName, loading }) => {
  const toast = useAlert();
  const chartRef = useRef(null);

  // Which lines are drawn: null = the default pick (recomputed when the objectives change).
  const idList = objectives.map((o) => String(o._id)).join(",");
  const [picked, setPicked] = useState(null);
  useEffect(() => { setPicked(null); }, [idList]);
  const shownIds = useMemo(() => new Set(picked ?? defaultGraphPick(objectives)), [picked, objectives]); // eslint-disable-line react-hooks/exhaustive-deps

  // One option per objective, named "Department · Objective (unit)" so two departments' same-named objectives read apart.
  const nameOf = (o) => `${o.department?.departmentName ? `${o.department.departmentName} · ` : ""}${o.objective}${unitLabel(unitOf(o)) ? ` (${unitLabel(unitOf(o))})` : ""}`;
  const options = objectives.map((o) => ({ value: String(o._id), label: nameOf(o), unit: unitOf(o), months: o.monthsWithData || 0 }));
  const shown = objectives.filter((o) => shownIds.has(String(o._id)));
  const series = shown.map((o, i) => ({ key: o._id, name: nameOf(o), unit: unitOf(o), color: LINE_COLORS[i % LINE_COLORS.length] }));
  const rows = MONTHS.map((m, i) => {
    const row = { month: m };
    // An empty month stays empty (null) — never a 0 that would draw a false dip.
    shown.forEach((o) => { const x = o.months[i]; const v = x?.value; row[o._id] = v === null || v === undefined ? null : v; });
    row._scale = i === 0 ? 0 : i === 11 ? 100 : null; // invisible line that keeps an empty chart's axes at 0–100
    return row;
  });
  // The year's figure as the server worked it out (sum or average) — blank until a month has one.
  const totals = Object.fromEntries(shown.map((o) => [o._id, o.yearValue ?? null]));
  const noData = shown.every((o) => !(o.monthsWithData || 0));
  const targetOf = (o) => (o?.target && o.target.value !== null && o.target.value !== undefined && o.target.value !== "" ? Number(o.target.value) : null);
  const units = [...new Set(series.map((s) => s.unit))];
  const cellText = (v, unit) => (v === null || v === undefined ? "—" : fmtValue(v, unit));

  const fileStem = `KPI-Graph-${year}${departmentName ? `-${departmentName}` : ""}`.replace(/\s+/g, "-");

  const downloadExcel = () => {
    const header = ["Month", ...series.map((s) => s.name)];
    const body = rows.map((r) => [`${r.month} ${year}`, ...series.map((s) => r[s.key] ?? "")]);
    body.push(["Year", ...series.map((s) => totals[s.key] ?? "")]);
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
      .join("")}<tr class="t"><td>Year</td>${series.map((s) => `<td class="n">${esc(cellText(totals[s.key], s.unit))}</td>`).join("")}</tr></tbody></table>`;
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
                <div className="kpi-period__label">Lines on the graph · {series.length} of {objectives.length}</div>
                <Select
                  classNamePrefix="select"
                  aria-label="Lines on the graph"
                  isMulti
                  isSearchable
                  closeMenuOnSelect={false}
                  options={options}
                  value={pickerValue}
                  onChange={(list) => setPicked((list || []).map((o) => o.value))}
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
                  {objectives.length > GRAPH_MAX_DEFAULT ? `The first ${GRAPH_MAX_DEFAULT} objectives with figures draw by themselves — add or remove any here. ` : ""}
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
                  <div ref={chartRef} style={{ width: "100%", height: "min(55vh, 380px)", minHeight: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={rows} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                        <CartesianGrid {...GRID} />
                        <XAxis dataKey="month" {...AXIS} />
                        <YAxis type="number" tickFormatter={(v) => fmtQty(v)} width={56} domain={[0, "auto"]} {...AXIS} />
                        <Tooltip {...TIP} formatter={(v, name, item) => [cellText(v, series.find((s) => s.key === item?.dataKey)?.unit), name]} />
                        {noData && <Line dataKey="_scale" stroke="none" dot={false} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />}
                        {series.map((s) => (
                          <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={3} strokeLinecap="round" dot={dot(s.color)} activeDot={activeDot(s.color)} connectNulls isAnimationActive={false} />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="kpi-graph__legend" aria-label="Lines" data-testid="kpi-graph-legend">
                    {series.map((s) => (
                      <li key={s.key}><span className="kpi-graph__swatch" style={{ background: s.color }} />{s.name}</li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </CardBody>
      </Card>

      {series.length > 0 && (
        <Card className="mb-3 border-0 shadow-sm">
          <CardHeader className="bg-transparent"><h6 className="mb-0">One graph per objective · the target is the dashed line</h6></CardHeader>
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
                  <div key={o._id} className="kpi-graph__mini" style={{ "--kpi-line": s.color }} data-testid="kpi-graph-mini">
                    <div className="d-flex justify-content-between align-items-start gap-2">
                      <div className="min-w-0">
                        <div className="fw-semibold text-truncate" title={s.name}><span className="kpi-graph__swatch" style={{ background: s.color }} />{o.objective}</div>
                        <div className="text-muted small">{o.department?.departmentName ? `${o.department.departmentName} · ` : ""}{targetText(o)}</div>
                      </div>
                      <div className="text-end small flex-shrink-0">
                        <div><span className="text-muted">Year</span> <strong>{yearText(o)}</strong></div>
                        {o.yearPct !== null && o.yearPct !== undefined ? <div>{fmtPct(o.yearPct)} <StatusBadge status={o.yearStatus} /></div> : !has ? <div className="text-muted">No figure yet</div> : null}
                      </div>
                    </div>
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
                          <Tooltip {...TIP} labelFormatter={(m) => `${m} ${year}`} formatter={(v) => [cellText(v, unit), o.objective]} />
                          {scaleless && <Line dataKey="_scale" stroke="none" dot={false} activeDot={false} legendType="none" tooltipType="none" isAnimationActive={false} />}
                          {target !== null && <ReferenceLine y={target} stroke={s.color} strokeDasharray="5 4" strokeOpacity={0.8} label={{ value: `Target ${fmtValue(target, unit)}`, position: "insideTopRight", fontSize: 10, fill: s.color, fontWeight: 600 }} />}
                          <Area type="monotone" dataKey="v" name={o.objective} stroke="none" fill={`url(#kpi-fill-${o._id})`} connectNulls isAnimationActive={false} tooltipType="none" activeDot={false} />
                          <Line type="monotone" dataKey="v" name={o.objective} stroke={s.color} strokeWidth={3} strokeLinecap="round" dot={dot(s.color)} activeDot={activeDot(s.color)} connectNulls isAnimationActive={false} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardBody>
        </Card>
      )}

      {series.length > 0 && (
        <Card className="border-0 shadow-sm">
          <CardHeader><h6 className="mb-0">Figures by month · the lines shown</h6></CardHeader>
          <CardBody className="p-0">
            <div className="table-responsive">
              <table className="table table-sm table-hover mb-0 align-middle kpi-graph__table" style={{ minWidth: 200 + series.length * 150 }}>
                <thead className="table-light">
                  <tr>
                    <th scope="col">Month</th>
                    {series.map((s) => <th key={s.key} scope="col" className="text-end"><span className="kpi-graph__swatch" style={{ background: s.color }} />{s.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.month}>
                      <td>{r.month} {year}</td>
                      {series.map((s) => <td key={s.key} className={`text-end${r[s.key] === null ? " text-muted" : ""}`}>{cellText(r[s.key], s.unit)}</td>)}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="table-light">
                  <tr>
                    <th scope="row">Year</th>
                    {series.map((s) => <td key={s.key} className="text-end fw-semibold">{cellText(totals[s.key], s.unit)}</td>)}
                  </tr>
                </tfoot>
              </table>
            </div>
          </CardBody>
        </Card>
      )}
    </>
  );
};

export default KpiGraphPanel;
