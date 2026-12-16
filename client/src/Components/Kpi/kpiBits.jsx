import React, { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Info, TrendingDown, TrendingUp, X } from "lucide-react";
import "./kpi.css";
import { Card, CardBody, Col, Input, Label } from "reactstrap";
import { ENTRY_UOMS, MONTHS, fmtPct } from "../../utils/kpi";

// Pieces the KPI and Company Level Objective pages share — built for a
// director-level read: big figures, one glance, no native dropdowns (their
// popups cover the page on Mac / iPad).

const STATUS_CLASS = { "On track": "bg-success-subtle text-success-emphasis", Near: "bg-warning-subtle text-warning-emphasis", Behind: "bg-danger-subtle text-danger-emphasis" };

export const StatusBadge = ({ status }) =>
  status ? <span className={`badge rounded-pill ${STATUS_CLASS[status] || "bg-secondary-subtle text-secondary-emphasis"}`}>{status}</span> : <span className="text-muted">—</span>;

// Achievement as a bar: full at 100%, coloured by status.
export const Progress = ({ pct, status, height = 6 }) => {
  if (pct === null || pct === undefined) return null;
  const width = Math.max(0, Math.min(100, pct));
  const colour = status === "On track" ? "bg-success" : status === "Near" ? "bg-warning" : "bg-danger";
  return (
    <div className="progress" style={{ height }} role="progressbar" aria-label="Achievement" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`progress-bar ${colour}`} style={{ width: `${width}%` }} />
    </div>
  );
};

// A headline figure. `delta` is a % change against the previous period (null = none).
export const Stat = ({ label, value, hint, icon: Icon, tone = "primary", delta, deltaLabel, lg = 3 }) => {
  const up = delta !== null && delta !== undefined && delta >= 0;
  return (
    <Col xs="12" sm="6" lg={lg} className="mb-3">
      <Card className="h-100 mb-0 border-0 shadow-sm">
        <CardBody className="py-3">
          <div className="d-flex align-items-start justify-content-between gap-2">
            <div className="min-w-0">
              <div className="text-muted small text-uppercase" style={{ letterSpacing: ".04em" }}>{label}</div>
              <div className="fs-3 fw-bold text-truncate lh-sm mt-1">{value}</div>
            </div>
            {Icon && (
              <div className={`rounded-circle bg-${tone}-subtle text-${tone} d-flex align-items-center justify-content-center flex-shrink-0`} style={{ width: 40, height: 40 }} aria-hidden="true">
                <Icon size={20} />
              </div>
            )}
          </div>
          <div className="d-flex flex-wrap align-items-center gap-2 mt-1 small">
            {delta !== null && delta !== undefined && (
              <span className={`d-inline-flex align-items-center gap-1 fw-semibold ${up ? "text-success" : "text-danger"}`}>
                {up ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                {up ? "+" : ""}{fmtPct(delta)}
                {deltaLabel && <span className="text-muted fw-normal">{deltaLabel}</span>}
              </span>
            )}
            {hint && <span className="text-muted">{hint}</span>}
          </div>
        </CardBody>
      </Card>
    </Col>
  );
};

// ‹ 2026 › — steps through `years` (ascending); the keyboard arrows work too.
export const YearStepper = ({ years, value, onChange, label = "Year" }) => {
  const list = [...new Set(years)].sort((a, b) => a - b);
  const i = list.indexOf(value);
  const prev = i > 0 ? list[i - 1] : null;
  const next = i >= 0 && i < list.length - 1 ? list[i + 1] : null;
  return (
    <div>
      {label && <div className="kpi-period__label">{label}</div>}
      <div className="kpi-year" role="group" aria-label={label || "Year"}>
        <button type="button" className="kpi-year__btn" onClick={() => onChange(prev)} disabled={prev === null} aria-label="Previous year"><ChevronLeft size={18} /></button>
        <span className="kpi-year__value" aria-live="polite">{value}</span>
        <button type="button" className="kpi-year__btn" onClick={() => onChange(next)} disabled={next === null} aria-label="Next year"><ChevronRight size={18} /></button>
      </div>
    </div>
  );
};

// Jan … Dec in a soft track; `hasData` marks the months with a figure.
// `allLabel` adds a first segment (value 0) for the whole year.
export const MonthSegments = ({ value, onChange, hasData = [], label = "Month", allLabel }) => (
  <div className="min-w-0">
    {label && <div className="kpi-period__label">{label}</div>}
    <div className="kpi-seg" role="tablist" aria-label={label || "Month"}>
      {allLabel && (
        <button type="button" role="tab" aria-selected={value === 0} className={`kpi-seg__btn kpi-seg__btn--all${value === 0 ? " is-active" : ""}`} onClick={() => onChange(0)}>{allLabel}</button>
      )}
      {MONTHS.map((m, i) => (
        <button key={m} type="button" role="tab" aria-selected={value === i + 1} className={`kpi-seg__btn${value === i + 1 ? " is-active" : ""}`} onClick={() => onChange(i + 1)}>
          {m}
          {hasData[i] && <span className="kpi-seg__dot" aria-hidden="true" />}
        </button>
      ))}
    </div>
  </div>
);

// The period bar both pages share: year, and the month when the page has one.
export const PeriodPicker = ({ years, year, onYear, month, onMonth, hasData, allLabel }) => (
  <div className="kpi-period">
    <YearStepper years={years} value={year} onChange={onYear} />
    {onMonth && <MonthSegments value={month} onChange={onMonth} hasData={hasData} allLabel={allLabel} />}
  </div>
);

// The Date filter: one button showing "Nov 2026" (or "Apr – Sep 2026") that
// opens a month calendar — the year with ‹ › and its twelve months. Month: tap
// one. Range (when onPickRange is given): tap the first month, then the last —
// the sheet then shows those months and their total / achievement. A dot marks
// the shown year's months that have figures (hasData, 12 booleans for `year`).
export const DatePicker = ({ year, month, to = month, years = [], onPick, onPickRange, hasData = [], compact = false }) => {
  const ranged = Boolean(onPickRange) && to > month;
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(year);
  const [mode, setMode] = useState(ranged ? "range" : "month");
  const [first, setFirst] = useState(null); // Range: the first month tapped, waiting for the last
  const box = useRef(null);
  useEffect(() => { if (open) { setViewYear(year); setMode(ranged ? "range" : "month"); setFirst(null); } }, [open, year, ranged]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const lo = Math.min(...years, year);
  const hi = Math.max(...years, year);
  const today = new Date();
  const tap = (m) => {
    if (mode === "month") { setOpen(false); onPick(viewYear, m); return; }
    if (first === null) { setFirst(m); return; }
    const a = Math.min(first, m);
    const b = Math.max(first, m);
    setOpen(false);
    if (a === b) onPick(viewYear, a);
    else onPickRange(viewYear, a, b);
  };
  // What shows as picked: the range being chosen, else the page's month / range.
  const inPicked = (m) => {
    if (mode === "range" && first !== null) return m === first;
    if (viewYear !== year) return false;
    return mode === "range" && ranged ? m >= month && m <= to : m === month;
  };
  const edge = (m) => mode === "range" && ranged && first === null && viewYear === year && (m === month || m === to);
  return (
    <div className={`kpi-date ${compact ? "kpi-date--compact" : ""}`} ref={box}>
      {!compact && <div className="kpi-period__label">Date</div>}
      <div className="kpi-date__row">
        <button type="button" className="kpi-date__btn" aria-haspopup="dialog" aria-expanded={open} data-testid="kpi-date" onClick={() => setOpen((v) => !v)}>
          <CalendarDays size={16} aria-hidden="true" />
          {compact && <span className="kpi-date__cap">Date</span>}
          <span className="fw-semibold">{ranged ? `${MONTHS[month - 1]} – ${MONTHS[to - 1]}` : MONTHS[month - 1]} {year}</span>
          <ChevronDown size={14} className="ms-auto text-muted" aria-hidden="true" />
        </button>
        {/* A range is on: Clear goes back to one month (this month, or the range's first in another year). */}
        {ranged && (
          <button type="button" className="kpi-date__clear" title="Clear the range — back to one month" data-testid="kpi-date-clear" onClick={() => { setOpen(false); onPick(year, year === today.getFullYear() ? today.getMonth() + 1 : month); }}>
            <X size={13} aria-hidden="true" /> Clear
          </button>
        )}
      </div>
      {open && (
        <div className="kpi-date__pop" role="dialog" aria-label={mode === "range" ? "Pick a range of months" : "Pick a month"}>
          {onPickRange && (
            <div className="kpi-date__modes" role="group" aria-label="Month or range">
              <button type="button" className={mode === "month" ? "is-on" : ""} aria-pressed={mode === "month"} onClick={() => { setMode("month"); setFirst(null); }} data-testid="kpi-date-mode-month">Month</button>
              <button type="button" className={mode === "range" ? "is-on" : ""} aria-pressed={mode === "range"} onClick={() => { setMode("range"); setFirst(null); }} data-testid="kpi-date-mode-range">Range</button>
            </div>
          )}
          <div className="kpi-date__head">
            <button type="button" className="kpi-date__nav" aria-label="Previous year" disabled={viewYear <= lo || first !== null} onClick={() => setViewYear((y) => y - 1)}><ChevronLeft size={16} /></button>
            <span className="fw-bold" data-testid="kpi-date-year">{viewYear}</span>
            <button type="button" className="kpi-date__nav" aria-label="Next year" disabled={viewYear >= hi || first !== null} onClick={() => setViewYear((y) => y + 1)}><ChevronRight size={16} /></button>
          </div>
          {mode === "range" && <div className="kpi-date__hint" data-testid="kpi-date-hint">{first === null ? "Tap the first month" : `From ${MONTHS[first - 1]} — now tap the last month`}</div>}
          <div className="kpi-date__grid">
            {MONTHS.map((label, i) => {
              const m = i + 1;
              const picked = inPicked(m);
              const now = viewYear === today.getFullYear() && m === today.getMonth() + 1;
              return (
                <button key={label} type="button" data-testid={`kpi-date-m${m}`} className={`kpi-date__month ${picked ? (mode === "range" && ranged && first === null && !edge(m) ? "is-between" : "is-picked") : ""} ${now ? "is-now" : ""}`} aria-pressed={picked} onClick={() => tap(m)}>
                  {label}
                  {viewYear === year && hasData[i] && <span className="kpi-date__dot" title="Has figures" />}
                </button>
              );
            })}
          </div>
          {mode === "range" ? (
            <div className="kpi-date__foot">
              <button type="button" className="kpi-date__today" onClick={() => { setOpen(false); const n = today.getMonth() + 1; if (n > 1) onPickRange(today.getFullYear(), 1, n); else onPick(today.getFullYear(), 1); }}>Year so far (Jan – {MONTHS[today.getMonth()]})</button>
              <button type="button" className="kpi-date__today" onClick={() => { setOpen(false); onPickRange(viewYear, 1, 12); }} data-testid="kpi-date-all">All 12 months</button>
            </div>
          ) : (
            <button type="button" className="kpi-date__today" onClick={() => { setOpen(false); onPick(today.getFullYear(), today.getMonth() + 1); }}>This month</button>
          )}
        </div>
      )}
    </div>
  );
};

// The forms' Year box: a dropdown over the given years (utils/kpi.js yearRange).
export const YearSelect = ({ id, years, value, onChange }) => (
  <Input id={id} type="select" value={value} onChange={(e) => onChange(Number(e.target.value))}>
    {years.map((y) => <option key={y} value={y}>{y}</option>)}
  </Input>
);

// A value with its own unit (Qty or % unless `units` says otherwise).
export const MeasureInput = ({ id, label, value, onChange, hint, required, units = ENTRY_UOMS }) => (
  <div className="mb-3">
    <Label htmlFor={id} className="mb-1">{label}{required && <span className="text-danger"> *</span>}</Label>
    <div className="d-flex gap-2">
      <Input id={id} type="number" inputMode="decimal" min="0" step="any" className="flex-grow-1" value={value.value} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => onChange({ ...value, value: e.target.value })} placeholder="Value" />
      <div className="btn-group" role="group" aria-label={`${label} unit`}>
        {units.map((u) => (
          <button key={u} type="button" className={`btn ${value.uom === u ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => onChange({ ...value, uom: u })} aria-pressed={value.uom === u}>{u}</button>
        ))}
      </div>
    </div>
    {hint && <div className="text-muted small mt-1">{hint}</div>}
  </div>
);

// A short "How this works", closed until asked for; remembered per browser.
export const HowItWorks = ({ storageKey, title = "How this page works", items }) => {
  const read = () => { try { return localStorage.getItem(storageKey) === "open"; } catch { return false; } };
  const [open, setOpen] = useState(read);
  const toggle = () => {
    setOpen((o) => { try { localStorage.setItem(storageKey, o ? "closed" : "open"); } catch { /* ignore */ } return !o; });
  };
  return (
    <div className={open ? "border rounded bg-light-subtle px-3 py-2 mb-3" : "mb-2"}>
      <button type="button" className="btn btn-link btn-sm p-0 text-decoration-none d-inline-flex align-items-center gap-1 text-muted" onClick={toggle} aria-expanded={open}>
        <Info size={15} /> {title} {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && (
        <ol className="small mb-0 mt-2 ps-3">
          {items.map((t, i) => <li key={i} className="mb-1">{t}</li>)}
        </ol>
      )}
    </div>
  );
};

// % change from `prev` to `cur`; null when there's nothing to compare with.
export const deltaPct = (cur, prev) => (Number(prev) > 0 ? ((Number(cur) - Number(prev)) / Number(prev)) * 100 : null);
