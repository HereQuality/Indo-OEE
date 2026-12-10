import React, { useEffect, useMemo, useRef, useState } from "react";
import Select from "react-select";
import { CalendarRange, SlidersHorizontal, X } from "lucide-react";
import DateRangeField from "./DateRangeField";
import { MONTH_LABELS, describeRange, isoDate, monthRange, parseIsoDate, yearRange, yearsOfExtent } from "../../utils/processDashboard";

/**
 * Components/ProcessDashboard/FilterPanel.jsx
 * ─────────────────────────────────────────────
 * The dashboard's one Filters button (a red dot once anything is filtered)
 * and the panel it opens — every way to slice the dashboard in one place, so
 * the header stays a single tidy row on any screen:
 *
 *   Period     Date range (calendar + quick ranges) · Month · Year
 *              — this is what gets LOADED from the server
 *   MC No. / Operator / Item
 *              — narrow what is already loaded, instantly
 *
 * A red Clear button sits right beside Filters. It is ALWAYS rendered — just
 * disabled and dimmed while nothing is filtered — so it never appears or
 * disappears and nothing in the header shifts when a filter is applied.
 *
 * Clicking a bar on the dashboard cross-filters through the same state, so a
 * machine picked on a chart shows up ticked in here and vice versa.
 */
const PERIOD_TABS = [
  { key: "range", label: "Date range" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
];

const periodTabOf = (range) => {
  const label = describeRange(range);
  if (/^\d{4}$/.test(label)) return "year";
  if (/^[A-Z][a-z]+ \d{4}$/.test(label)) return "month";
  return "range";
};

const MultiSelect = ({ label, options, selected, onChange, placeholder }) => (
  <div>
    <div className="pd-filter-label">{label}</div>
    <Select
      isMulti
      classNamePrefix="select"
      options={options}
      value={options.filter((o) => selected.includes(o.value))}
      onChange={(picked) => onChange((picked || []).map((o) => o.value))}
      placeholder={placeholder}
      noOptionsMessage={() => "Nothing in this period"}
      closeMenuOnSelect={false}
      menuPlacement="auto"
      // Opens upward unless at least ~5 names fit below (a phone's bottom
      // sheet leaves room for only two or three).
      minMenuHeight={220}
      // The list opens on the page's top layer: inside the phone's bottom
      // sheet an upward list was cut off at the sheet's edge, hiding (and
      // blocking taps on) its first names.
      menuPortalTarget={typeof document !== "undefined" ? document.body : null}
      styles={{ menuPortal: (base) => ({ ...base, zIndex: 2000 }) }}
      isClearable
    />
  </div>
);

// What each picker is called. A sheet with no machines (After Powder Coating:
// a worker per row) passes its own wording, and `operator: null` to leave out
// the Operator picker when the row key already is the person.
const DEFAULT_LABELS = {
  machine: ["MC No.", "All machines"],
  operator: ["Operator", "All operators"],
  item: ["Part", "All parts"],
};

// `onOpenPeriod`: the dashboard keeps its period in its own "Select period"
// sheet (PeriodSheet.jsx, the app's), so its panel only shows what's applied
// and a button to change it; the data entry sheets pick the period in here.
const FilterPanel = ({ range, onRangeChange, extent, filters, onFilterSet, options, active, onClearAll, labels: labelsIn, onOpenPeriod }) => {
  const labels = { ...DEFAULT_LABELS, ...labelsIn };
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(() => periodTabOf(range));
  const wrapperRef = useRef(null);

  // Both listeners run in the CAPTURE phase, i.e. before React's own handlers.
  // React 18 commits a handler's state update before the event bubbles up to
  // `document`, so a bubble-phase check sees the DOM *after* the click: a
  // react-select "clear ×" has already removed itself (so it looks like an
  // outside click and the panel shuts), and an open calendar or select menu
  // has already closed (so Escape shuts the panel in the same keypress).
  useEffect(() => {
    if (!open) return undefined;
    // A picker's list lives on the page's top layer (menuPortalTarget), not
    // inside the panel — a click in it is still a click in the panel.
    const onMouseDown = (e) => {
      if (e.target.closest?.(".select__menu-portal")) return;
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) setOpen(false);
    };
    // Escape closes the innermost thing first: an open calendar or select
    // menu takes this keypress; the panel takes the next one.
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (wrapperRef.current?.querySelector(".react-datepicker-popper, .select__menu") || document.querySelector(".select__menu-portal")) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  // Reopening shows the tab that matches what is applied.
  useEffect(() => {
    if (open) setTab(periodTabOf(range));
  }, [open]);

  const years = useMemo(() => yearsOfExtent(extent), [extent]);
  // The Month tab's year: the year the applied range ends in. (The entry
  // sheets' default range starts a year back, so its start year opened the
  // tab on last year's months.)
  const [monthYear, setMonthYear] = useState(() => Number(range[1].slice(0, 4)));
  useEffect(() => setMonthYear(Number(range[1].slice(0, 4))), [range[1]]);
  const monthYears = years.includes(monthYear) ? years : [monthYear, ...years].sort((a, b) => b - a);

  const appliedLabel = describeRange(range);
  const thisMonth = isoDate(new Date()).slice(0, 7);

  return (
    <div ref={wrapperRef} className="pd-filter">
      <button type="button" className="pd-field-btn" onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open} aria-label={active ? "Filters (active)" : "Filters"}>
        <SlidersHorizontal size={15} />
        Filters
        {active && <span className="pd-filter-dot" aria-hidden="true" />}
      </button>
      <button type="button" className="pd-clear-btn" onClick={onClearAll} disabled={!active} title={active ? "Clear all filters" : "No filters applied"}>
        <X size={14} /> Clear
      </button>

      {/* Kept mounted so an open calendar or half-typed select survives a close. */}
      <div className="pd-filter-pop" role="dialog" aria-label="Filters" hidden={!open}>
        <div className="d-flex align-items-center justify-content-between">
          <span className="fw-semibold">Filters</span>
          <button type="button" className="pd-icon-btn" onClick={() => setOpen(false)} aria-label="Close filters"><X size={16} /></button>
        </div>

        <div>
          <div className="pd-filter-label">Period</div>
          {onOpenPeriod ? (
            <button type="button" className="pd-field-btn w-100" onClick={() => { setOpen(false); onOpenPeriod(); }}>
              <CalendarRange size={15} className="flex-shrink-0" />
              <span className="text-truncate">{appliedLabel}</span>
              <span className="ms-auto small text-primary">Change</span>
            </button>
          ) : (
          <>
          <div className="pd-seg" role="tablist" aria-label="Period type">
            {PERIOD_TABS.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`pd-seg-btn ${tab === t.key ? "is-on" : ""}`} onClick={() => setTab(t.key)}>
                {t.label}
              </button>
            ))}
          </div>

          {tab === "range" && (
            <DateRangeField value={range} onChange={onRangeChange} maxDate={new Date()} minDate={extent ? parseIsoDate(`${extent.from.slice(0, 4)}-01-01`) : undefined} />
          )}

          {tab === "month" && (
            <>
              <select className="form-select form-select-sm mb-2" value={monthYear} onChange={(e) => setMonthYear(Number(e.target.value))} aria-label="Year">
                {monthYears.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
              <div className="pd-month-grid">
                {MONTH_LABELS.map((name, i) => {
                  const yyyymm = `${monthYear}-${String(i + 1).padStart(2, "0")}`;
                  return (
                    <button key={name} type="button" disabled={yyyymm > thisMonth} onClick={() => onRangeChange(monthRange(yyyymm))}
                      className={`pd-chip ${appliedLabel === `${name} ${monthYear}` ? "is-on" : ""}`}>
                      {name.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {tab === "year" && (
            <div className="pd-month-grid">
              {years.map((y) => (
                <button key={y} type="button" className={`pd-chip ${appliedLabel === String(y) ? "is-on" : ""}`} onClick={() => onRangeChange(yearRange(y))}>
                  {y}
                </button>
              ))}
            </div>
          )}
          <div className="pd-filter-note">Showing <b>{appliedLabel}</b></div>
          </>
          )}
        </div>

        <MultiSelect label={labels.machine[0]} options={options.machine} selected={filters.machine} onChange={(v) => onFilterSet("machine", v)} placeholder={labels.machine[1]} />
        {labels.operator && (
          <MultiSelect label={labels.operator[0]} options={options.operator} selected={filters.operator} onChange={(v) => onFilterSet("operator", v)} placeholder={labels.operator[1]} />
        )}
        <MultiSelect label={labels.item[0]} options={options.item} selected={filters.item} onChange={(v) => onFilterSet("item", v)} placeholder={labels.item[1]} />

        <div className="d-flex justify-content-end pt-1">
          <button type="button" className="btn btn-primary btn-sm px-3" onClick={() => setOpen(false)}>Done</button>
        </div>
      </div>
    </div>
  );
};

export default FilterPanel;
