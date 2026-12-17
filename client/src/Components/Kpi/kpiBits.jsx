import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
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
// one. Range (when onPickRange is given): two cards side by side (stacked on a
// phone) — From and To, each with the twelve months, picked in either order;
// To can't go before From nor From after To — then "Show …" applies it and the sheet shows those months and their total /
// achievement. A dot marks the shown year's months that have figures
// (hasData, 12 booleans for `year`).
export const DatePicker = ({ year, month, to = month, years = [], onPick, onPickRange, hasData = [], compact = false }) => {
  const ranged = Boolean(onPickRange) && to > month;
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(year);
  const [mode, setMode] = useState(ranged ? "range" : "month");
  // Range: the From and To cards' months (null = not picked yet); a range
  // already on opens with its own months.
  const [from, setFrom] = useState(ranged ? month : null);
  const [until, setUntil] = useState(ranged ? to : null);
  const box = useRef(null);
  const pop = useRef(null);
  useEffect(() => { if (open) { setViewYear(year); setMode(ranged ? "range" : "month"); setFrom(ranged ? month : null); setUntil(ranged ? to : null); } }, [open, year, month, to, ranged]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  // Keep the calendar on screen: the wide Range one would run off the right
  // edge when the Date button sits near it (and off the left on a phone).
  useLayoutEffect(() => {
    const el = pop.current;
    if (!open || !el) return;
    el.style.transform = "";
    const r = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    let dx = 0;
    if (r.right > vw - 8) dx = vw - 8 - r.right;
    if (r.left + dx < 8) dx = 8 - r.left;
    if (dx) el.style.transform = `translateX(${Math.round(dx)}px)`;
  }, [open, mode]);
  const lo = Math.min(...years, year);
  const hi = Math.max(...years, year);
  const today = new Date();
  const pickMonth = (m) => { setOpen(false); onPick(viewYear, m); };
  const apply = () => {
    if (from === null || until === null) return;
    setOpen(false);
    if (until === from) onPick(viewYear, from);
    else onPickRange(viewYear, from, until);
  };
  const isNow = (m) => viewYear === today.getFullYear() && m === today.getMonth() + 1;
  const dot = (i) => viewYear === year && hasData[i] && <span className="kpi-date__dot" title="Has figures" />;
  // One month button. kind: "m" (Month mode), "from" or "to" (the Range cards).
  const cell = (kind, m, { picked = false, between = false, disabled = false, onClick }) => (
    <button
      key={`${kind}${m}`}
      type="button"
      data-testid={kind === "m" ? `kpi-date-m${m}` : `kpi-date-${kind}-m${m}`}
      className={`kpi-date__month ${picked ? "is-picked" : between ? "is-between" : ""} ${isNow(m) ? "is-now" : ""}`}
      aria-pressed={picked}
      disabled={disabled}
      title={disabled ? (kind === "to" ? "Pick a month on or after From" : "Pick a month on or before To") : undefined}
      onClick={() => onClick(m)}
    >
      {MONTHS[m - 1]}
      {dot(m - 1)}
    </button>
  );
  const months = MONTHS.map((_, i) => i + 1);
  const both = from !== null && until !== null;
  const applyLabel = !both
    ? (from === null && until === null ? "Pick From and To" : from === null ? "Pick the From month" : "Pick the To month")
    : `Show ${until === from ? `${MONTHS[from - 1]} ${viewYear}` : `${MONTHS[from - 1]} – ${MONTHS[until - 1]} ${viewYear}`}`;
  const cardVal = (m) => (m === null ? "Pick a month" : `${MONTHS[m - 1]} ${viewYear}`);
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
        <div ref={pop} className={`kpi-date__pop ${mode === "range" ? "kpi-date__pop--range" : ""}`} role="dialog" aria-label={mode === "range" ? "Pick a range of months" : "Pick a month"}>
          {onPickRange && (
            <div className="kpi-date__modes" role="group" aria-label="Month or range">
              <button type="button" className={mode === "month" ? "is-on" : ""} aria-pressed={mode === "month"} onClick={() => setMode("month")} data-testid="kpi-date-mode-month">Month</button>
              <button type="button" className={mode === "range" ? "is-on" : ""} aria-pressed={mode === "range"} onClick={() => setMode("range")} data-testid="kpi-date-mode-range">Range</button>
            </div>
          )}
          <div className="kpi-date__head">
            <button type="button" className="kpi-date__nav" aria-label="Previous year" disabled={viewYear <= lo} onClick={() => setViewYear((y) => y - 1)}><ChevronLeft size={16} /></button>
            <span className="fw-bold" data-testid="kpi-date-year">{viewYear}</span>
            <button type="button" className="kpi-date__nav" aria-label="Next year" disabled={viewYear >= hi} onClick={() => setViewYear((y) => y + 1)}><ChevronRight size={16} /></button>
          </div>
          {mode === "range" ? (
            <>
              <div className="kpi-date__cards">
                <section className="kpi-date__card" aria-label="From month" data-testid="kpi-date-from-card">
                  <div className="kpi-date__card-head">
                    <span className="kpi-date__card-cap">From</span>
                    <span className={`kpi-date__card-val ${from === null ? "is-empty" : ""}`} data-testid="kpi-date-from">{cardVal(from)}</span>
                  </div>
                  <div className="kpi-date__grid">
                    {months.map((m) => cell("from", m, { picked: m === from, between: both && m > from && m <= until, disabled: until !== null && m > until, onClick: setFrom }))}
                  </div>
                </section>
                <section className="kpi-date__card" aria-label="To month" data-testid="kpi-date-to-card">
                  <div className="kpi-date__card-head">
                    <span className="kpi-date__card-cap">To</span>
                    <span className={`kpi-date__card-val ${until === null ? "is-empty" : ""}`} data-testid="kpi-date-to">{cardVal(until)}</span>
                  </div>
                  <div className="kpi-date__grid">
                    {months.map((m) => cell("to", m, { picked: m === until, between: both && m >= from && m < until, disabled: from !== null && m < from, onClick: setUntil }))}
                  </div>
                </section>
              </div>
              <div className="kpi-date__range-foot">
                <div className="kpi-date__quick">
                  <button type="button" className="kpi-date__today" onClick={() => { setOpen(false); const n = today.getMonth() + 1; if (n > 1) onPickRange(today.getFullYear(), 1, n); else onPick(today.getFullYear(), 1); }}>Year so far (Jan – {MONTHS[today.getMonth()]})</button>
                  <button type="button" className="kpi-date__today" onClick={() => { setOpen(false); onPickRange(viewYear, 1, 12); }} data-testid="kpi-date-all">All 12 months</button>
                </div>
                <button type="button" className="kpi-date__apply" disabled={!both} onClick={apply} data-testid="kpi-date-apply">{applyLabel}</button>
              </div>
            </>
          ) : (
            <>
              <div className="kpi-date__grid">
                {months.map((m) => cell("m", m, { picked: viewYear === year && m === month, onClick: pickMonth }))}
              </div>
              <button type="button" className="kpi-date__today" onClick={() => { setOpen(false); onPick(today.getFullYear(), today.getMonth() + 1); }}>This month</button>
            </>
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

// ── Wide tables (the KPI sheet, Figures by month): fit the screen, scroll right ──

// The box the page scrolls in (the layout's main area); null = the window.
const scrollerOf = (el) => {
  let sc = el?.parentElement;
  while (sc && sc !== document.body && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
  return sc && sc !== document.body ? sc : null;
};
// Where a table's box can start and still be fully seen: under the page's top
// bar and, on a desktop, the sticky department header.
const dockTop = (el) => {
  const sc = scrollerOf(el);
  const hero = document.querySelector(".kpi-hero--sticky");
  const stuck = hero && getComputedStyle(hero).position === "sticky" ? hero.offsetHeight + 16 : 0;
  return (sc ? Math.max(0, sc.getBoundingClientRect().top) : 0) + stuck;
};
const topBarOf = (box) => (box?.previousElementSibling?.classList.contains("kpi-topscroll") ? box.previousElementSibling.offsetHeight : 0);

/**
 * A wide table's box: as tall as the screen under the sticky header allows, so
 * its header row and both scrollbars can all be seen at once. The mouse wheel
 * over it first brings the whole box into view (the page scrolls), then
 * scrolls its rows. `on` — the box is on the page.
 */
export function useFitScroll(ref, on) {
  const [maxHeight, setMaxHeight] = useState(560);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!on || !box) return undefined;
    const fit = () => setMaxHeight(Math.round(Math.max(200, Math.min(900, window.innerHeight - dockTop(box) - 16 - 56))));
    const wheel = (e) => {
      if (e.ctrlKey || e.shiftKey || e.deltaY <= 0 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const sc = scrollerOf(box);
      if (!sc || sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 1) return;
      const gap = box.getBoundingClientRect().top - topBarOf(box) - dockTop(box);
      if (gap <= 1) return;
      e.preventDefault();
      sc.scrollTop += Math.min(e.deltaY * (e.deltaMode === 1 ? 16 : 1), gap);
    };
    fit();
    box.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("resize", fit);
    const hero = document.querySelector(".kpi-hero--sticky");
    const ro = hero && typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    if (hero) ro?.observe(hero);
    return () => { box.removeEventListener("wheel", wheel); window.removeEventListener("resize", fit); ro?.disconnect(); };
  }, [ref, on]);
  return maxHeight;
}

/**
 * The table's sideways scrollbar, over it as well as under it (the one under
 * a tall table can sit below the screen edge). The two move together; hidden
 * when the table fits. Put it straight before the scrolling box.
 */
export const TopScrollbar = ({ target, on, testId }) => {
  const bar = useRef(null);
  const [size, setSize] = useState({ inner: 0, wide: false });
  useEffect(() => {
    const box = target.current;
    const b = bar.current;
    if (!on || !box || !b) return undefined;
    // Same scroll range as the box. The bar is as wide as the box's outside
    // (it has no vertical scrollbar of its own) — read from the box, as the bar
    // has no width while it is hidden.
    const measure = () => {
      const wide = box.scrollWidth > box.clientWidth + 1;
      const inner = Math.round(box.scrollWidth - box.clientWidth + box.offsetWidth);
      setSize((s) => (s.inner === inner && s.wide === wide ? s : { inner, wide }));
    };
    const fromBox = () => { if (Math.abs(b.scrollLeft - box.scrollLeft) > 1) b.scrollLeft = box.scrollLeft; };
    const fromBar = () => { if (Math.abs(box.scrollLeft - b.scrollLeft) > 1) box.scrollLeft = b.scrollLeft; };
    measure();
    box.addEventListener("scroll", fromBox, { passive: true });
    b.addEventListener("scroll", fromBar, { passive: true });
    window.addEventListener("resize", measure);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(box);
    if (box.firstElementChild) ro?.observe(box.firstElementChild);
    return () => { box.removeEventListener("scroll", fromBox); b.removeEventListener("scroll", fromBar); window.removeEventListener("resize", measure); ro?.disconnect(); };
  }, [target, on]);
  // Shown again: line it up with where the table already is.
  useLayoutEffect(() => {
    if (size.wide && bar.current && target.current) bar.current.scrollLeft = target.current.scrollLeft;
  }, [size.wide, target]);
  return (
    <div ref={bar} className={`kpi-topscroll${size.wide ? "" : " is-idle"}`} aria-hidden="true" data-testid={testId}>
      <div style={{ width: size.inner || "100%" }} />
    </div>
  );
};
