import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, ExternalLink, RefreshCw, Search, X } from "lucide-react";

import { Col, Input, Row, Spinner } from "reactstrap";
import { getReviews } from "../../api/oeeReview.api";
import { displayDay } from "../../utils/productionSheet";
import { toRolePath } from "../../utils/roleUrl";
import { useCanOpenPage } from "../../utils/notifications";
import { useReviewAccess } from "../../hooks/useReviewAccess";
import DecisionModal from "./DecisionModal";
import { METRIC_KEYS, METRIC_LABELS, MetricValue, oeeKeysOf, REVIEW_STYLE, SHEET_PATHS, StatusBadge, reasonText, fmtDateTime, isWorkerSheet, useElementWidth } from "./reviewShared";

/**
 * Components/OeeReview/ReviewsTab.jsx
 * ─────────────────────────────────────
 * The review desk: every entry whose Availability, Performance, Quality or an OEE figure
 * went above 100%, by status (Pending first — the ones waiting on a
 * decision), with a text search over machine (or worker) / operator / part /
 * drawing no. A pending row is approved or rejected through DecisionModal; every
 * row's "Open entry" opens that entry's form on its sheet's data entry page.
 *
 * Given enough room (a desktop with the sidebar open, or a laptop with it
 * collapsed) the list is one row per entry in a table; anything narrower —
 * phones, tablets, small laptops — gets the same rows as stacked cards,
 * which read far better than a ten-column table in a horizontal scroller
 * that hides the Approve / Reject buttons off to the right.
 */

// The table's columns at their minimum widths add up to about 1350px; given
// less room (1210 clipped the Approve button and the Status text) the cards
// take over, so nothing is ever cut off. The Actions column is also frozen on
// the right (ACTIONS_STICKY) as a safeguard if the table ever has to scroll.
const TABLE_MIN_WIDTH = 1360;
const ACTIONS_STICKY = { position: "sticky", right: 0, zIndex: 1, boxShadow: "-4px 0 8px rgba(0,0,0,0.08)" };
// A short name for the OEE column's lines (the full name is on hover).
const METRIC_SHORT = { oeeLosses: "Losses", oeeLunch: "Lunch", oeeLunchCot: "Lunch+Setup", productivity: "Prod.", productivityLunch: "Prod. (lunch)" };

const STATUS_TABS = [
  { key: "pending", label: "Pending" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "all", label: "All" },
];

// How the list is ordered. The server sends pending first, newest flag first;
// "Entry date" orders by the production day instead.
const SORTS = [
  { key: "flaggedDesc", label: "Newest flagged first" },
  { key: "flaggedAsc", label: "Oldest flagged first" },
  { key: "dateDesc", label: "Entry date — newest first" },
  { key: "dateAsc", label: "Entry date — oldest first" },
];
const flaggedTime = (r) => new Date(r.review?.flaggedAt || 0).getTime();
const dayTime = (r) => new Date(r.date || 0).getTime();
export const sortRows = (rows, sort) => {
  const by = {
    flaggedDesc: (a, b) => flaggedTime(b) - flaggedTime(a),
    flaggedAsc: (a, b) => flaggedTime(a) - flaggedTime(b),
    dateDesc: (a, b) => dayTime(b) - dayTime(a) || flaggedTime(b) - flaggedTime(a),
    dateAsc: (a, b) => dayTime(a) - dayTime(b) || flaggedTime(a) - flaggedTime(b),
  }[sort];
  return by ? [...rows].sort(by) : rows;
};

const EMPTY_TEXT = {
  pending: "Nothing to review — no entry is waiting for a decision.",
  approved: "No approved entries yet.",
  rejected: "No rejected entries yet.",
  all: "No entry has gone over 100% or down to 50% yet.",
};

const dash = (v) => (v === "" || v === null || v === undefined ? "—" : v);
const sheetName = (row) => row.sheetLabel || String(row.sheet || "").toUpperCase();

// "Approved by Dhruv Patel (Super Admin) · 13 Oct 2026, 3:12 PM" and the
// remark — only once a decision has been made.
const DecidedInfo = ({ review, className = "" }) => {
  if (!review || review.status === "pending") return null;
  const by = review.decidedBy?.name || "—";
  const role = review.decidedBy?.role ? ` (${review.decidedBy.role})` : "";
  return (
    <div className={`small ${className}`}>
      <div className="text-muted">
        {REVIEW_STYLE[review.status]?.label || review.status} by {by}
        {role} · {fmtDateTime(review.decidedAt)}
      </div>
      {review.remark && (
        <div className="text-break">
          <span className="text-muted">Remark:</span> {review.remark}
        </div>
      )}
    </div>
  );
};

// "⚠ Performance 102.1%" — what put the entry up for review.
const FlaggedLine = ({ flagged, className = "", withLabel = false }) => (
  <div className={`small d-flex align-items-start gap-1 ${className}`}>
    <AlertTriangle size={14} className="text-warning flex-shrink-0 mt-1" />
    <span>
      {withLabel && <span className="text-muted">Flagged: </span>}
      {reasonText(flagged) || "—"}
    </span>
  </div>
);

const DecideButtons = ({ row, onDecide }) =>
  row.review?.status === "pending" ? (
    <>
      <button
        type="button"
        className="btn btn-sm btn-outline-success d-inline-flex align-items-center gap-1 text-nowrap"
        onClick={() => onDecide(row, "approved")}
      >
        <Check size={14} /> Approve
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1 text-nowrap"
        onClick={() => onDecide(row, "rejected")}
      >
        <X size={14} /> Reject
      </button>
    </>
  ) : null;

const OpenSheetLink = ({ row, roleSlug }) => {
  const canOpen = useCanOpenPage();
  const page = toRolePath(SHEET_PATHS[row.sheet] || SHEET_PATHS.cnc, roleSlug);
  const cls = "btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1 text-nowrap";
  // Reviewing never needs the sheet: without View on it (Manage Role) the
  // button says so instead of sending the reviewer to a No Access page.
  if (!canOpen(page)) {
    return (
      <span title={`Your role has no access to the ${sheetName(row)} data entry page — ask an admin to give it View in Manage Role`} style={{ cursor: "not-allowed" }}>
        <button type="button" className={cls} disabled style={{ pointerEvents: "none" }}>
          Open entry <ExternalLink size={13} />
        </button>
      </span>
    );
  }
  return (
    <Link
      to={`${page}?${new URLSearchParams({ entry: row._id, date: row.date })}`}
      className={cls}
      title={`Open this entry's form on the ${sheetName(row)} data entry page`}
    >
      Open entry <ExternalLink size={13} />
    </Link>
  );
};

// The row a notification pointed at is outlined and scrolled to.
const HIGHLIGHT_ROW = "table-primary";
const HIGHLIGHT_CARD = "border-primary border-2 shadow-sm";

const ReviewTable = ({ rows, roleSlug, onDecide, highlightId }) => (
  <div className="table-responsive">
    <table className="table table-sm table-hover align-middle mb-0 small">
      <thead className="text-muted">
        <tr>
          <th scope="col">Sheet</th>
          <th scope="col">Date</th>
          {/* RUBBER / After Powder Coating rows name a worker here. */}
          <th scope="col">Machine / Worker</th>
          <th scope="col">Operator</th>
          <th scope="col">Part</th>
          <th scope="col" className="text-end">Availability</th>
          <th scope="col" className="text-end">Performance</th>
          <th scope="col" className="text-end">Quality</th>
          <th scope="col" className="text-end">OEE</th>
          <th scope="col">Status</th>
          <th scope="col" className="text-end oee-actions-sticky" style={ACTIONS_STICKY}>Actions</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.sheet}-${row._id}`} data-entry={row._id} className={row._id === highlightId ? HIGHLIGHT_ROW : undefined}>
            <td>
              <span className="badge rounded-pill bg-body-secondary text-body border">{sheetName(row)}</span>
            </td>
            <td className="text-nowrap">
              <div>{displayDay(row.date)}</div>
              <div className="text-muted">Entry {dash(row.slot)}</div>
            </td>
            <td>
              <div className="fw-semibold text-nowrap">{dash(row.machineName)}</div>
              {(isWorkerSheet(row.sheet) || row.processName) && (
                <div className="text-muted">{[isWorkerSheet(row.sheet) && "Worker", row.processName].filter(Boolean).join(" · ")}</div>
              )}
            </td>
            <td style={{ minWidth: 90 }}>{dash(row.operator)}</td>
            <td style={{ minWidth: 135 }}>
              <div>{dash(row.itemName)}</div>
              {row.drawingNo && <div className="text-muted">{row.drawingNo}</div>}
            </td>
            {METRIC_KEYS.map((k) => (
              <td key={k} className="text-end text-nowrap">
                <MetricValue value={row.oee?.[k]} />
              </td>
            ))}
            <td className="text-end text-nowrap" style={{ minWidth: 150 }}>
              {oeeKeysOf(row.oee).length ? (
                oeeKeysOf(row.oee).map((k) => (
                  <div key={k} title={METRIC_LABELS[k]}>
                    <span className="text-muted">{METRIC_SHORT[k]}</span> <MetricValue value={row.oee[k]} />
                  </div>
                ))
              ) : (
                <MetricValue value={null} />
              )}
            </td>
            <td style={{ minWidth: 180 }}>
              <StatusBadge status={row.review?.status} />
              <FlaggedLine flagged={row.review?.flagged} className="mt-1" />
              <DecidedInfo review={row.review} className="mt-1" />
            </td>
            <td className="text-end oee-actions-sticky" style={ACTIONS_STICKY}>
              <div className="d-flex flex-column align-items-end gap-1">
                {row.review?.status === "pending" && (
                  <div className="d-flex gap-1">
                    <DecideButtons row={row} onDecide={onDecide} />
                  </div>
                )}
                <OpenSheetLink row={row} roleSlug={roleSlug} />
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const ReviewCards = ({ rows, roleSlug, onDecide, highlightId }) => (
  <Row className="g-2 g-md-3">
    {rows.map((row) => (
      <Col xs={12} md={6} key={`${row.sheet}-${row._id}`} data-entry={row._id}>
        <div className={`border rounded-3 p-3 h-100 d-flex flex-column ${row._id === highlightId ? HIGHLIGHT_CARD : ""}`}>
          <div className="d-flex align-items-start justify-content-between gap-2">
            <div style={{ minWidth: 0 }}>
              <div className="fw-semibold">
                {sheetName(row)} · <span className="text-nowrap">{dash(row.machineName)}</span>
                {isWorkerSheet(row.sheet) && <span className="text-muted fw-normal small"> (worker)</span>}
              </div>
              <div className="text-muted small">
                {displayDay(row.date)} · Entry {dash(row.slot)}
                {row.processName ? ` · ${row.processName}` : ""}
              </div>
            </div>
            <StatusBadge status={row.review?.status} />
          </div>

          <div className="small mt-2">
            <div>
              <span className="text-muted">Operator:</span> {dash(row.operator)}
            </div>
            <div className="text-break">
              <span className="text-muted">Part:</span> {dash(row.itemName)}
              {row.drawingNo ? ` · ${row.drawingNo}` : ""}
            </div>
          </div>

          {/* One figure per line — three side-by-side tiles break words apart
              on a phone, and a two-up card grid on a tablet is no wider. */}
          <div className="border rounded-3 bg-body-tertiary px-3 py-1 mt-2 small">
            {[...METRIC_KEYS, ...oeeKeysOf(row.oee)].map((k, i) => (
              <div key={k} className={`d-flex justify-content-between align-items-start gap-2 py-1 ${i ? "border-top" : ""}`}>
                <span className="text-muted">{METRIC_LABELS[k]}</span>
                <MetricValue value={row.oee?.[k]} />
              </div>
            ))}
          </div>

          <FlaggedLine flagged={row.review?.flagged} className="mt-2" withLabel />
          <DecidedInfo review={row.review} className="mt-2" />

          <div className="d-flex flex-wrap gap-1 mt-auto pt-3">
            <DecideButtons row={row} onDecide={onDecide} />
            <OpenSheetLink row={row} roleSlug={roleSlug} />
          </div>
        </div>
      </Col>
    ))}
  </Row>
);

// The process chips: "All processes" plus one per process — every process the
// approver was picked for (even with nothing held right now, so they can see
// it is clear) and any other process the rows name — with how many of the
// listed rows each holds. Exported for the test.
export const processChips = (rows, myProcesses = []) => {
  const counts = {};
  for (const r of rows) if (r.processName) counts[r.processName] = (counts[r.processName] || 0) + 1;
  const names = [...new Set([...myProcesses.map((p) => p.processName).filter(Boolean), ...Object.keys(counts)])];
  return names.map((name) => ({ name, count: counts[name] || 0 }));
};

// Rows to a page, and the sizes offered. The list is small (the server sends
// at most 500), so paging is done here, after the process chips and search.
const PAGE_SIZES = [10, 20, 50];
export const pageOf = (rows, page, size) => {
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(0, page), totalPages - 1);
  return { rows: rows.slice(current * size, current * size + size), page: current, totalPages };
};

const ReviewsTab = ({ roleSlug }) => {
  // A notification link opens the desk on one entry: ?entry=<id>[&sheet=].
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedEntry = searchParams.get("entry") || "";
  const [status, setStatus] = useState(linkedEntry ? "all" : "pending");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState(SORTS[0].key);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [search, setSearch] = useState("");
  // Which process to show — "" is all. An approver of several processes, or
  // an admin, narrows the desk to one process at a time with the chips.
  const [processFilter, setProcessFilter] = useState("");
  const { processes: myProcesses } = useReviewAccess();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // The row (and decision) the modal is open on — kept through the close
  // animation, so the modal doesn't blank out while fading.
  const [decision, setDecision] = useState(null);
  const [decisionOpen, setDecisionOpen] = useState(false);
  const hostRef = useRef(null);
  const wide = useElementWidth(hostRef) >= TABLE_MIN_WIDTH;
  // Only the newest request may fill the list — switch status twice quickly
  // and the first answer must not land after the second.
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setError("");
    try {
      const res = await getReviews({ status, from: from || undefined, to: to || undefined });
      if (request !== latest.current) return;
      setRows(res?.data?.data || []);
    } catch (err) {
      if (request !== latest.current) return;
      setRows([]);
      setError(err?.response?.data?.message || "Failed to load the review list. Please try again.");
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [status, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  // Back to the first page whenever what is listed changes.
  useEffect(() => {
    setPage(0);
  }, [status, search, processFilter, pageSize, rows]);

  const chips = useMemo(() => processChips(rows, myProcesses), [rows, myProcesses]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const inProcess = processFilter ? rows.filter((r) => r.processName === processFilter) : rows;
    const matched = q
      ? inProcess.filter((r) => [r.machineName, r.operator, r.itemName, r.drawingNo, r.processName].some((v) => String(v || "").toLowerCase().includes(q)))
      : inProcess;
    return sortRows(matched, sort);
  }, [rows, search, processFilter, sort]);

  // Land on the page that holds the linked entry, scroll to it, and say so;
  // if it is not in the list (decided and filtered out, deleted, or another
  // process's), say that instead. Declared after the page reset above so it wins.
  const linkedIndex = linkedEntry ? filtered.findIndex((r) => r._id === linkedEntry) : -1;
  useEffect(() => {
    if (linkedIndex >= 0) setPage(Math.floor(linkedIndex / pageSize));
  }, [linkedIndex, pageSize, rows]);
  useEffect(() => {
    if (linkedIndex < 0 || loading) return;
    const el = hostRef.current?.querySelector(`[data-entry="${linkedEntry}"]`);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [linkedIndex, loading, page, wide, linkedEntry]);
  const clearLinked = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("entry");
    next.delete("sheet");
    setSearchParams(next, { replace: true });
  };

  const paged = useMemo(() => pageOf(filtered, page, pageSize), [filtered, page, pageSize]);
  const first = filtered.length ? paged.page * pageSize + 1 : 0;
  const last = Math.min(filtered.length, (paged.page + 1) * pageSize);

  const openDecision = (row, kind) => {
    setDecision({ row, decision: kind });
    setDecisionOpen(true);
  };
  const closeDecision = () => setDecisionOpen(false);
  const onDecided = () => {
    setDecisionOpen(false);
    load();
  };

  const countText = loading
    ? ""
    : search.trim() || processFilter
      ? `${filtered.length} of ${rows.length} ${rows.length === 1 ? "entry" : "entries"}${processFilter ? ` in ${processFilter}` : ""}${search.trim() ? " match" : ""}`
      : `${rows.length} ${status === "all" ? "flagged" : status} ${rows.length === 1 ? "entry" : "entries"}`;
  const pageText = !loading && filtered.length > pageSize ? ` · showing ${first}–${last}` : "";

  return (
    <div ref={hostRef}>
      {/* The search drops onto its own line when it can't sit beside the
          status pills with room to type (a tablet with the sidebar open). */}
      <div className="d-flex flex-column flex-md-row flex-md-wrap align-items-md-center gap-2">
        <div className="d-flex flex-wrap gap-1 flex-shrink-0" role="group" aria-label="Review status">
          {STATUS_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`btn btn-sm rounded-pill px-3 ${status === t.key ? "btn-primary" : "btn-outline-secondary"}`}
              aria-pressed={status === t.key}
              onClick={() => setStatus(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="d-flex align-items-center gap-2 flex-grow-1 justify-content-md-end" style={{ minWidth: 280 }}>
          <div className="position-relative flex-grow-1" style={{ maxWidth: 340 }}>
            <Search size={14} className="position-absolute text-muted" style={{ left: 10, top: 9, pointerEvents: "none" }} />
            <Input
              type="search"
              bsSize="sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search machine / worker, operator, part…"
              title="Search by machine or worker, operator, part name or drawing no."
              aria-label="Search by machine or worker, operator, part name or drawing no."
              style={{ paddingLeft: 30 }}
            />
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center flex-shrink-0"
            onClick={load}
            disabled={loading}
            title="Reload the list"
            aria-label="Reload the list"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>
      {chips.length > 1 && (
        <div className="d-flex flex-wrap align-items-center gap-1 mt-2" role="group" aria-label="Process" data-testid="process-chips">
          <span className="small text-muted me-1">Process:</span>
          <button
            type="button"
            className={`btn btn-sm rounded-pill px-3 ${!processFilter ? "btn-dark" : "btn-outline-secondary"}`}
            aria-pressed={!processFilter}
            onClick={() => setProcessFilter("")}
          >
            All processes <span className="badge rounded-pill text-bg-light ms-1">{rows.length}</span>
          </button>
          {chips.map((c) => (
            <button
              key={c.name}
              type="button"
              className={`btn btn-sm rounded-pill px-3 ${processFilter === c.name ? "btn-dark" : "btn-outline-secondary"}`}
              aria-pressed={processFilter === c.name}
              onClick={() => setProcessFilter(processFilter === c.name ? "" : c.name)}
              title={c.count ? `${c.count} ${status === "all" ? "flagged" : status} in ${c.name}` : `Nothing ${status === "all" ? "flagged" : status} in ${c.name}`}
            >
              {c.name} <span className={`badge rounded-pill ms-1 ${c.count ? (status === "pending" ? "text-bg-warning" : "text-bg-light") : "text-bg-light opacity-50"}`}>{c.count}</span>
            </button>
          ))}
        </div>
      )}
      <div className="d-flex flex-wrap align-items-center gap-2 mt-2" data-testid="review-filters">
        <label className="d-inline-flex align-items-center gap-1 small text-muted mb-0">
          From
          <Input type="date" bsSize="sm" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="From date" style={{ width: 150 }} />
        </label>
        <label className="d-inline-flex align-items-center gap-1 small text-muted mb-0">
          To
          <Input type="date" bsSize="sm" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="To date" style={{ width: 150 }} />
        </label>
        {(from || to) && (
          <button type="button" className="btn btn-sm btn-link p-0 small" onClick={() => { setFrom(""); setTo(""); }}>
            Clear dates
          </button>
        )}
        <label className="d-inline-flex align-items-center gap-1 small text-muted mb-0 ms-md-auto">
          Sort
          <Input type="select" bsSize="sm" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort order" style={{ width: 210 }}>
            {SORTS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </Input>
        </label>
      </div>
      {linkedEntry && !loading && (
        <div className={`alert ${linkedIndex >= 0 ? "alert-primary" : "alert-warning"} d-flex flex-wrap align-items-center justify-content-between gap-2 py-2 px-3 mt-2 mb-0 small`} role="status" data-testid="linked-entry">
          <span>
            {linkedIndex >= 0
              ? "Showing the entry from your notification — it is outlined below."
              : "The entry from your notification is not in this list any more: it may have been decided, edited back within limits, deleted, or belong to a process you do not review."}
          </span>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={clearLinked}>
            Show all
          </button>
        </div>
      )}
      <div className="small text-muted mt-2 mb-3" style={{ minHeight: "1.25rem" }}>
        {countText}
        {pageText}
      </div>

      {error && (
        <div className="alert alert-danger d-flex flex-wrap align-items-center justify-content-between gap-2" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-sm btn-outline-danger" onClick={load}>
            Try again
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-center py-5">
          <Spinner size="sm" /> <span className="text-muted small ms-2">Loading…</span>
        </div>
      ) : !error && filtered.length === 0 ? (
        <div className="text-center text-muted py-5">
          {search.trim()
            ? `No ${status === "all" ? "" : `${status} `}entries match “${search.trim()}”${processFilter ? ` in ${processFilter}` : ""}.`
            : processFilter
              ? `Nothing ${status === "all" ? "flagged" : status} in ${processFilter}${from || to ? " in these dates" : ""}.`
              : from || to
                ? `Nothing ${status === "all" ? "flagged" : status} between these dates.`
                : EMPTY_TEXT[status]}
        </div>
      ) : !error && wide ? (
        <ReviewTable rows={paged.rows} roleSlug={roleSlug} onDecide={openDecision} highlightId={linkedEntry} />
      ) : !error ? (
        <ReviewCards rows={paged.rows} roleSlug={roleSlug} onDecide={openDecision} highlightId={linkedEntry} />
      ) : null}

      {!loading && !error && filtered.length > PAGE_SIZES[0] && (
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-3 border-top" data-testid="review-pager">
          <label className="d-inline-flex align-items-center gap-2 small text-muted mb-0">
            Per page
            <Input type="select" bsSize="sm" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} style={{ width: 72 }} aria-label="Entries per page">
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Input>
          </label>
          <div className="d-flex align-items-center gap-2">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
              disabled={paged.page <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <span className="text-muted small text-center">
              Page {paged.page + 1} of {paged.totalPages}
            </span>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1"
              disabled={paged.page >= paged.totalPages - 1}
              onClick={() => setPage((p) => Math.min(paged.totalPages - 1, p + 1))}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      <DecisionModal
        isOpen={decisionOpen}
        row={decision?.row || null}
        decision={decision?.decision || "approved"}
        onClose={closeDecision}
        onDecided={onDecided}
      />
    </div>
  );
};

export default ReviewsTab;
