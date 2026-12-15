import React, { useLayoutEffect, useRef, useState } from "react";
import { useAlert } from "../../context/AlertContext";

/**
 * Components/Common/MasterTable.jsx
 * ───────────────────────────────────
 * The locked layout of the Master pages (Parts, Processes, Machines,
 * Operators): MASTER_PER_PAGE rows a page, the top bar (Add / Search /
 * filters) and the bottom pager stay put and only the rows scroll between
 * them, with the column header pinned.
 *
 * useLockedCard() → a ref for the page's <Card>. On a desktop-size window
 * (LOCK_MIN_WIDTH and up) it sizes the card to the rest of the window below
 * where it starts, so nothing outside the card scrolls; on a phone / tablet
 * the card is left at its natural height and the page scrolls as usual.
 * Styles: .master-locked in index.css. A page whose body isn't one table
 * (OEE Review) marks its own parts: .master-fill holds them, .master-scroll
 * is the part that scrolls.
 */

export const MASTER_PER_PAGE = 20;
const LOCK_MIN_WIDTH = 992;
const BOTTOM_GAP = 16;

export const useLockedCard = () => {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current;
      if (!el) return;
      if (window.innerWidth < LOCK_MIN_WIDTH) {
        el.classList.remove("is-locked");
        el.style.height = "";
        return;
      }
      const top = el.getBoundingClientRect().top + window.scrollY;
      el.style.height = `${Math.max(360, window.innerHeight - top - BOTTOM_GAP)}px`;
      el.classList.add("is-locked");
    };
    fit();
    window.addEventListener("resize", fit);
    // The layout settles (sidebar, fonts) after the first paint.
    const late = setTimeout(fit, 300);
    return () => {
      window.removeEventListener("resize", fit);
      clearTimeout(late);
    };
  }, []);
  return ref;
};

// Page x of y · a–b of N <noun>, Prev / Next, Go to.
export const MasterPager = ({ pageNo, totalRows, perPage = MASTER_PER_PAGE, onPage, noun = "rows", children }) => {
  const [goTo, setGoTo] = useState("");
  const toast = useAlert();
  const totalPages = Math.max(1, Math.ceil((totalRows || 0) / perPage));
  // A page that isn't there (0, or past the last) goes to the nearest one
  // that is, and says so, instead of quietly doing nothing.
  const go = () => {
    if (goTo === "") return;
    const n = Number(goTo);
    if (n < 1 || n > totalPages) {
      const nearest = Math.min(Math.max(n, 1), totalPages);
      toast.warning(`There's no page ${n} — showing page ${nearest} of ${totalPages}.`);
      onPage(nearest);
    } else onPage(n);
    setGoTo("");
  };
  return (
    <div className="master-pager d-flex flex-wrap align-items-center justify-content-between gap-2 px-3 py-2 border-top">
      <span className="small text-muted">
        Page {Math.min(pageNo, totalPages)} of {totalPages}
        {totalRows > 0 && (
          <span className="ms-2">
            · {(pageNo - 1) * perPage + 1}–{Math.min(pageNo * perPage, totalRows)} of {totalRows} {noun}
          </span>
        )}
      </span>
      <div className="d-flex flex-wrap align-items-center gap-2">
        {children}
        <button
          type="button"
          className="btn btn-sm btn-outline-primary"
          style={{ minWidth: "84px" }}
          disabled={pageNo <= 1}
          onClick={() => onPage(Math.max(1, pageNo - 1))}
        >
          Prev
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-primary"
          style={{ minWidth: "84px" }}
          disabled={pageNo >= totalPages}
          onClick={() => onPage(Math.min(totalPages, pageNo + 1))}
        >
          Next
        </button>
        <span className="small text-muted ms-1">Go to</span>
        <input
          type="text"
          inputMode="numeric"
          aria-label="Go to page"
          className="form-control form-control-sm"
          style={{ width: "64px" }}
          maxLength={4}
          placeholder={String(pageNo)}
          value={goTo}
          onChange={(e) => setGoTo(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => e.key === "Enter" && go()}
        />
        <button type="button" className="btn btn-sm btn-primary" onClick={go}>
          Go
        </button>
      </div>
    </div>
  );
};
