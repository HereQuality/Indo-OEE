import { useEffect } from "react";

/**
 * Hand cursor + drag to scroll left/right. Anywhere inside `rootSelector` that
 * scrolls sideways (the KPI sheet, the dashboard and graph tables, the
 * department strip on a narrow screen) shows a grab hand on hover; press and
 * drag moves it left or right. Inputs, buttons, links and selects keep their
 * normal behaviour, so typing figures in the sheet still works.
 *
 * `boxes` (a selector, e.g. the Company Level Objective sheet's figure boxes):
 * a drag may start on one of these too — a click still opens the box for
 * typing; press and move drags the sheet instead. A box being typed in keeps
 * its own drag (selecting its text).
 */
const SKIP = "input, textarea, select, button, a, label, [contenteditable='true'], .select__control, .select__menu";

const scrollerOf = (el, root) => {
  for (let e = el; e && e !== root.parentElement; e = e.parentElement) {
    if (!(e instanceof HTMLElement)) continue;
    const ox = getComputedStyle(e).overflowX;
    if ((ox === "auto" || ox === "scroll") && e.scrollWidth > e.clientWidth + 1) return e;
  }
  return null;
};

export default function useDragScroll(rootSelector, { boxes = "" } = {}) {
  useEffect(() => {
    const root = document.querySelector(rootSelector);
    if (!root) return undefined;
    let hovered = null;
    let drag = null;

    const onOver = (ev) => {
      if (drag) return;
      const s = scrollerOf(ev.target, root);
      if (s === hovered) return;
      hovered?.classList.remove("drag-scroll");
      hovered = s;
      hovered?.classList.add("drag-scroll");
    };
    const onDown = (ev) => {
      if (ev.button !== 0) return;
      const box = boxes ? ev.target.closest(boxes) : null;
      if (box ? box === document.activeElement : ev.target.closest(SKIP)) return;
      const s = scrollerOf(ev.target, root);
      if (!s) return;
      drag = { s, x: ev.clientX, left: s.scrollLeft, moved: false, box };
    };
    const onMove = (ev) => {
      if (!drag) return;
      const dx = ev.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 4) return;
      if (!drag.moved) {
        drag.moved = true;
        drag.s.classList.add("is-dragging");
        // Started on a box: it was a drag, not a click into the box.
        if (drag.box) { drag.box.blur(); window.getSelection?.()?.removeAllRanges(); }
      }
      drag.s.scrollLeft = drag.left - dx;
      ev.preventDefault();
    };
    const onUp = () => {
      if (!drag) return;
      const { s, moved } = drag;
      s.classList.remove("is-dragging");
      drag = null;
      if (moved) {
        // A drag is not a click: swallow the click that follows the release.
        const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
        window.addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
      }
    };

    root.addEventListener("mouseover", onOver);
    root.addEventListener("mousedown", onDown);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      root.removeEventListener("mouseover", onOver);
      root.removeEventListener("mousedown", onDown);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      hovered?.classList.remove("drag-scroll");
    };
  }, [rootSelector, boxes]);
}
