import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Container, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import * as XLSX from "xlsx";
import { CUSTOM_MOU_MAX, STD_MOUS } from "../Components/Kpi/AddObjectivesModal";
import CompanyFiguresSheet from "../Components/Kpi/CompanyFiguresSheet";
import CompanyYearlySheet from "../Components/Kpi/CompanyYearlySheet";
import ExcelImportModal from "../Components/Kpi/ExcelImportModal";
import useDragScroll from "../Components/Kpi/useDragScroll";
import { DatePicker, HowItWorks } from "../Components/Kpi/kpiBits";
import { useAlert } from "../context/AlertContext";
import { MenuContext } from "../context/MenuContext";
import { getCompanySummary, importCompanyHistory, saveCompanyFigureUnit, saveCompanyFigures } from "../api/kpi.api";
import { MONTHS, thisMonth, thisYear, yearOptions } from "../utils/kpi";
import { FIGURES, LAKH, METRICS, companyGrid, figureCellKey, labelOf, saveBody, unitOfFigure, yearlyRows } from "../utils/companyMetrics";

/**
 * Data Entry › Company Level Objective — the company's monthly figures for a
 * year in the layout of its own sheet, turned like the KPI sheet: a row per
 * figure (RM, FG, WIP, Total Inventory, Total Sales, Inventory Turnover, Total
 * Salary, Labour Productivity, Electricity Bill, Electricity Performance, On
 * Time Delivery, Customer Complaints), a column per month, then the Year.
 * Type in the boxes and Save; money is typed and shown in Lakhs (stored in ₹).
 * Like the KPI sheet: the Date in the sheet's header picks the year and one
 * month or a range (kept in the address — ?month=&to=), and each row's pencil
 * changes its MOU. Under it, the sheet's Yearly tab: a row per April–March
 * year ("Avg 22-23"), each figure that year's monthly average.
 */
const HELP = [
  "A row per figure, a column per month — the same figures as the company's Company Level Objective sheet. Date (in the sheet's header) picks the year and one month, or a Range — Range › All 12 months shows the whole year with its Year column.",
  "The pencil on a figure changes its MOU — the KPI sheet's list (%, Nos., Ratio, Rs, Days, Yes/No) or one you type. The heading and how its boxes are typed follow it; the figures stay as typed.",
  "Type a month's figure in its box; the boxes you change turn blue. Save figures sends them all; Discard drops them. A blank box clears that month's figure.",
  "Money (RM, FG, WIP, Sales, Salary, Electricity Bill) is in Lakhs — 221.93 means ₹2,21,93,000. On Time Delivery is 0–100%. Customer Complaints is a count.",
  "The Auto rows are worked out: Total Inventory = RM + FG + WIP; Inventory Turnover = Total Sales × 12 ÷ Total Inventory; Labour Productivity = Total Sales ÷ Total Salary; Electricity Performance = Total Sales ÷ Electricity Bill.",
  "Year: Sales, Salary, Electricity Bill and Complaints are the year's total; RM, FG, WIP, Total Inventory, On Time Delivery and the ratios are the average of the filled months.",
  "Yearly (under the sheet) is the company sheet's Yearly tab: a row per April–March year — Avg 22-23 is Apr 2022 – Mar 2023 — and each figure is the average of that year's months that have it, Total Sales too. The Auto ones are worked out month by month, then averaged.",
  "Upload Excel loads old months from the company's sheet (a row per month, like Apr-22); Download Excel saves this year in this layout, with the Yearly table on a second tab.",
];

const MONEY = new Set(METRICS.filter((m) => m.unit === "₹").map((m) => m.key));
const IMPORT_COLUMNS = [
  { key: "month", label: "Month", required: true, hint: "Apr-22, Apr 2022 or 2022-04 — the month with its year" },
  ...METRICS.map((m) => ({ key: m.key, label: m.label, number: true, hint: m.unit === "₹" ? "in Lakhs" : m.unit === "%" ? "0–100" : "number", hideInPreview: !["sales", "salary", "electricityBill", "onTimeDelivery"].includes(m.key) })),
];
const IMPORT_SAMPLE = { month: "Apr-22", rmValue: 200, fgValue: 77, wipValue: 175, sales: 221.93, salary: 18.8, electricityBill: 1.5, onTimeDelivery: 90, customerComplaints: 3 };

// An uploaded row's money (Lakhs) → rupees, as the server stores it. Anything
// that isn't a plain number is passed on as typed, so the server names it.
const rowInRupees = (r) => {
  const out = { ...r };
  for (const k of MONEY) {
    const t = String(r[k] ?? "").replace(/,/g, "").trim();
    if (t !== "" && Number.isFinite(Number(t))) out[k] = Math.round(Number(t) * LAKH * 100) / 100;
  }
  return out;
};

const CompanyObjective = () => {
  const toast = useAlert();
  const { currentPagePermissions = { view: true, create: true, edit: true, delete: true } } = useContext(MenuContext) || {};
  const canWrite = !!(currentPagePermissions.create || currentPagePermissions.edit);
  const [year, setYearRaw] = useState(thisYear());
  // Date: one month (this month by default) or a range month..to — in the address, like the KPI page.
  const [searchParams, setSearchParams] = useSearchParams();
  const urlMonth = Number(searchParams.get("month"));
  const month = Number.isInteger(urlMonth) && urlMonth >= 1 && urlMonth <= 12 ? urlMonth : thisMonth();
  const urlTo = Number(searchParams.get("to"));
  const toMonth = Number.isInteger(urlTo) && urlTo > month && urlTo <= 12 ? urlTo : month;
  const setRange = useCallback((from, to) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    if (from === thisMonth() && !(to > from)) next.delete("month"); else next.set("month", String(from));
    if (to > from) next.set("to", String(to)); else next.delete("to");
    return next;
  }, { replace: true }), [setSearchParams]);
  const [figure, setFigure] = useState(null); // the pencil's figure: { f, unit, custom }
  const [figureSaving, setFigureSaving] = useState(false);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [edits, setEdits] = useState({});
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // Hand cursor on the sheet: press and drag moves the months sideways — from a box too.
  useDragScroll(".co-page", { boxes: ".co-sheet .kpi-cell__input" });

  const load = async () => {
    setLoading(true);
    try {
      const res = await getCompanySummary(year);
      setSummary(res?.data?.data || null);
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not load the company figures");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [year]); // eslint-disable-line react-hooks/exhaustive-deps

  const monthly = useMemo(() => summary?.monthly || [], [summary]);
  const units = useMemo(() => summary?.figureUnits || {}, [summary]);
  const grid = useMemo(() => companyGrid(monthly, edits, units), [monthly, edits, units]);
  const monthHasData = useMemo(() => MONTHS.map((_, i) => grid.rows.some((r) => !r.figure.derived && r.months[i] !== null && r.months[i] !== undefined)), [grid]);
  const years = useMemo(() => yearOptions([...(summary?.figureYears || []), year]), [summary, year]);
  const dirty = grid.dirty;

  useEffect(() => {
    if (!dirty.length) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty.length]);

  // The Date: a month (or a range) of a year. A new year clears the unsaved boxes — ask first.
  const toYear = (y) => {
    if (y === year) return true;
    if (dirty.length && !window.confirm(`${dirty.length} figure${dirty.length === 1 ? " is" : "s are"} typed but not saved. Change the year and lose ${dirty.length === 1 ? "it" : "them"}?`)) return false;
    setEdits({});
    setYearRaw(y);
    return true;
  };
  const pickDate = (y, m) => { if (toYear(y)) setRange(m, m); };
  const pickRange = (y, from, to) => { if (toYear(y)) setRange(from, to); };
  const datePicker = <DatePicker compact years={years} year={year} month={month} to={toMonth} hasData={monthHasData} onPick={pickDate} onPickRange={pickRange} />;

  // ── a figure's pencil: its MOU ──
  const openFigure = (f) => {
    const unit = unitOfFigure(f, units);
    setFigure({ f, unit, custom: !STD_MOUS.includes(unit) });
  };
  const saveFigure = async () => {
    const unit = String(figure?.unit || "").trim();
    if (!unit) return toast.error(figure?.custom ? "Type the MOU — e.g. Kg, Hours" : "Pick the MOU");
    setFigureSaving(true);
    try {
      const res = await saveCompanyFigureUnit(figure.f.key, unit);
      toast.success(res?.data?.message || "MOU saved");
      setFigure(null);
      await load();
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not save the MOU");
    } finally {
      setFigureSaving(false);
    }
  };

  const onCell = (key, month, text) => setEdits((e) => ({ ...e, [figureCellKey(key, month)]: text }));

  const save = async () => {
    if (grid.bad) return toast.error(`${grid.bad} box${grid.bad === 1 ? " has" : "es have"} a figure that isn't right — fix the red box${grid.bad === 1 ? "" : "es"} first`);
    setSaving(true);
    try {
      const res = await saveCompanyFigures(year, saveBody(dirty, units));
      toast.success(res?.data?.message || "Figures saved");
      await load();
      setEdits({});
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not save the figures");
    } finally {
      setSaving(false);
    }
  };

  // The saved figures in this layout: a row per figure, a column per month, then the Year.
  const downloadExcel = () => {
    const { rows } = companyGrid(monthly, {}, units);
    const n = (f, v) => (v === null || v === undefined ? "" : Number(Number(v).toFixed(Math.max(f.dp, 2))));
    const aoa = [
      ["Figure", ...MONTHS.map((m) => `${m} - ${year}`), "Year", "Year is"],
      ...rows.map((r) => [labelOf(r.figure, r.unit), ...r.months.map((v) => n(r.figure, v)), n(r.figure, r.year), r.figure.agg === "sum" ? "Total" : "Average"]),
      [],
      ["Worked out: Total Inventory = RM + FG + WIP · Inventory Turnover = Total Sales × 12 ÷ Total Inventory · Labour Productivity = Total Sales ÷ Total Salary · Electricity Performance = Total Sales ÷ Electricity Bill"],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [{ wch: 40 }, ...MONTHS.map(() => ({ wch: 12 })), { wch: 12 }, { wch: 9 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Company ${year}`);
    // The Yearly tab: a row per April–March year, each figure its months' average.
    const yearly = XLSX.utils.aoa_to_sheet([
      ["Year", ...FIGURES.map((f) => labelOf(f, unitOfFigure(f, units))), "Months"],
      ...yearlyRows(summary?.yearly).map((r) => [r.label, ...FIGURES.map((f) => n(f, r.cells[f.key])), r.months]),
    ]);
    yearly["!cols"] = [{ wch: 12 }, ...FIGURES.map(() => ({ wch: 14 })), { wch: 8 }];
    XLSX.utils.book_append_sheet(wb, yearly, "Yearly");
    XLSX.writeFile(wb, `Company-Level-Objective-${year}.xlsx`);
  };

  return (
    <Container fluid className="px-2 px-md-3 co-page">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
        <div>
          <h4 className="mb-0">Company Level Objective</h4>
          <div className="text-muted small">Stock, sales, salary, electricity, delivery and complaints, month by month</div>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-outline-success btn-sm d-inline-flex align-items-center gap-1" onClick={downloadExcel} disabled={!summary} data-testid="co-excel"><FileSpreadsheet size={16} /> Download Excel</button>
          {canWrite && <button type="button" className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1" onClick={() => setImportOpen(true)}><Upload size={16} /> Upload Excel</button>}
        </div>
      </div>
      <HowItWorks storageKey="company-objective-help" items={HELP} />

      <CompanyFiguresSheet year={year} month={month} toMonth={toMonth} datePicker={datePicker} grid={grid} monthly={monthly} edits={edits} onCell={onCell} canEdit={canWrite} onEditFigure={openFigure} loading={loading} />

      <CompanyYearlySheet yearly={summary?.yearly} units={units} loading={loading} />

      {canWrite && dirty.length > 0 && (
        <div className="kpi-savebar" role="status" data-testid="co-savebar">
          <div>
            <strong>{dirty.length} change{dirty.length === 1 ? "" : "s"}</strong> not saved yet
            {grid.bad > 0 && <span className="ms-2 text-warning">· {grid.bad} box{grid.bad === 1 ? "" : "es"} not right</span>}
          </div>
          <div className="d-flex gap-2">
            <button type="button" className="btn btn-sm btn-outline-light" onClick={() => setEdits({})} disabled={saving}>Discard</button>
            <button type="button" className="btn btn-sm btn-success" onClick={save} disabled={saving || grid.bad > 0} data-testid="co-save">{saving ? "Saving…" : "Save figures"}</button>
          </div>
        </div>
      )}

      <Modal isOpen={Boolean(figure)} toggle={() => !figureSaving && setFigure(null)} centered data-testid="co-mou-modal">
        <ModalHeader toggle={() => !figureSaving && setFigure(null)}>Edit — {figure?.f.name}</ModalHeader>
        <ModalBody>
          <Label for="co-mou" className="fw-semibold">MOU</Label>
          <Input id="co-mou" type="select" value={figure?.custom ? "__custom" : figure?.unit || ""} onChange={(e) => setFigure((x) => ({ ...x, ...(e.target.value === "__custom" ? { custom: true, unit: "" } : { custom: false, unit: e.target.value }) }))} disabled={figureSaving}>
            <option value="" disabled>Pick the MOU</option>
            {STD_MOUS.map((u) => <option key={u} value={u}>{u}</option>)}
            <option value="__custom">Custom…</option>
          </Input>
          {figure?.custom && <Input id="co-mou-custom" className="mt-2" maxLength={CUSTOM_MOU_MAX} value={figure.unit} onChange={(e) => setFigure((x) => ({ ...x, unit: e.target.value.slice(0, CUSTOM_MOU_MAX) }))} placeholder="Type MOU, e.g. Rs. (Lakhs)" aria-label="Custom MOU" autoFocus={!figure.unit} disabled={figureSaving} />}
          <div className="small text-muted mt-2">
            The heading and how its boxes are typed follow the MOU{figure?.f.derived ? "" : " (e.g. % up to 100, Nos. whole numbers)"}; the figures stay as typed.
            {figure?.f.mou && figure.unit !== figure.f.mou && <> The sheet's MOU is <strong>{figure.f.mou}</strong>{figure.f.mou.endsWith(".") ? "" : "."}</>}
          </div>
          {figure?.f.mou && figure.unit !== figure.f.mou && (
            <button type="button" className="btn btn-link btn-sm px-0 mt-1" onClick={() => setFigure((x) => ({ ...x, unit: x.f.mou, custom: !STD_MOUS.includes(x.f.mou) }))} disabled={figureSaving}>Use the sheet's MOU ({figure.f.mou})</button>
          )}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="btn btn-light" onClick={() => setFigure(null)} disabled={figureSaving}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={saveFigure} disabled={figureSaving} data-testid="co-mou-save">{figureSaving ? "Saving…" : "Update"}</button>
        </ModalFooter>
      </Modal>

      <ExcelImportModal
        isOpen={importOpen}
        toggle={() => { setImportOpen(false); load(); }}
        title="Upload old company figures from Excel"
        intro="Load past months from the company's sheet — one row per month (Month like Apr-22), money in Lakhs. Total Inventory and the ratios are worked out, so those columns are skipped. Blank cells leave a stored figure as it is."
        columns={IMPORT_COLUMNS}
        sample={IMPORT_SAMPLE}
        templateName="Company-figures-upload-template"
        onImport={async (rows) => {
          try {
            const res = await importCompanyHistory(rows.map(rowInRupees));
            toast.success(res?.data?.message || "Loaded");
            return res?.data?.data || { imported: 0, errors: [] };
          } catch (ex) {
            toast.error(ex?.response?.data?.message || "Could not import");
            return { imported: 0, errors: [{ row: "-", message: ex?.response?.data?.message || "Could not import" }] };
          }
        }}
      />
    </Container>
  );
};

export default CompanyObjective;
