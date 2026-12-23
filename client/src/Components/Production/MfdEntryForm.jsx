import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { withControlId } from "./controlId";
import { operatorsForMachine } from "../../utils/operatorsForMachine";
import { vendorsForMachine } from "../../utils/vendorsFor";
import { Minus, Plus, Trash2 } from "lucide-react";
import { Col, Input, Label, Row } from "reactstrap";
import DatePicker from "../Common/DatePicker";
import TimePicker from "../Common/TimePicker";
import NumberInput from "./NumberInput";
import MachineStatusSelect from "./MachineStatusSelect";
import OeeCheck from "./OeeCheck";
import FormLine from "./FormLine";
import ManualShiftToggle from "./ManualShiftToggle";
import ShiftHoursInput from "./ShiftHoursInput";
import { activeShiftLock } from "../../utils/plannedShift";
import SearchablePartSelect from "./SearchablePartSelect";
import VendorSelect from "./VendorSelect";
import { useAlert } from "../../context/AlertContext";
import { stoppageNotice } from "../../utils/limitNotice";
import { ProductionMasterFields } from "./QuantityMaster";
import { fmtNum, fmtPct, isNonWorking, dayFiguresFor, metricsOver100, metricsAtOrUnder50, withDayFigures, normalizeTime, partCycleLabel } from "../../utils/productionSheet";
import { isEndBeforeStartMessage, isLiveMessage, stoppageLimitMin, withDecimalPlanned } from "../../utils/entryValidation";
import { MFD_MAX_SLOTS, MFD_STOPPAGE_FIELDS, fmtIdeal, fmtIdealPerHour, mfdDayCalc, mfdRowCalc } from "../../utils/mfdSheet";
import { MFD_DOWNTIME_KEYS } from "../../utils/mfdValidation";
import { hoursToHm, parseShiftHours } from "../../utils/shiftHours";

// The quantity boxes in the paper sheet's own words (Actual is the form's own:
// the paper has only ACTUAL OK and Rejected).
const QTY_LABELS = { actual: "Actual Quantity", ok: "ACTUAL OK Quantity", rejected: "Rejected Quantity" };

/**
 * components/Production/MfdEntryForm.jsx
 * ────────────────────────────────────────
 * The MODULAR FRAME DRILLING form — InjectionEntryForm's twin, with the same
 * behaviour: one block per entry behind its own "+", "Add another entry" for
 * several entries in one Save, one block open at a time, Save scrolling to the
 * first incomplete field, grey boxes calculated live, typed boxes capped so they
 * can't be typed past what is allowed (Actual Quantity within the IDEAL
 * Quantity rounded down; all downtime together within the Machine Shift — a
 * popup explains either limit with its figures).
 *
 * Its own:
 *  - One machine may take several entries on a date, at overlapping times (the
 *    paper has 4/B 08:15–18:55 alongside 14:50–15:25), so a machine already in
 *    this form can be picked again; up to MFD_MAX_SLOTS a machine a day.
 *  - Drawing No., Process, No. of Holes and Stroke Required come from the Part
 *    (grey, read-only); Total Cycle Time is filled in from it and can be changed.
 *  - Setting Time ON / OFF, optional.
 *  - The CNC Production Master (Actual and ACTUAL OK typed, Rejected = Actual −
 *    OK) and no Rejection Master: the sheet has no reject reasons, only REMARKS.
 *
 * The rules live in utils/mfdValidation.js; the figures in utils/mfdSheet.js.
 */

const labelClass = "form-label small text-muted mb-1";

// Column widths keyed to the modal's own width, not just the viewport's:
// Bootstrap's modal is only 500px wide until 992px, so `md` (768px) columns
// would squeeze four fields into ~110px each on an iPad in portrait. One per
// row on phones, two from `sm`, the full 4-/3-up layout only from `lg`.
const QUARTER = { xs: 12, sm: 6, lg: 3 };
const THIRD = { xs: 12, sm: 6, lg: 4 };
const HALF = { xs: 12, sm: 6 };
const FULL = { xs: 12 };

// A calculated (or copied, read-only) box — greyed so nobody tries to type in it.
const Calc = ({ label, value, cols = QUARTER, title }) => {
  const id = useId();
  return (
    <Col {...cols}>
      <div className="mb-1" title={title}>
        <Label htmlFor={id} className={labelClass}>{label}</Label>
        <Input id={id} type="text" bsSize="sm" value={value ?? ""} readOnly disabled className="bg-light" />
      </div>
    </Col>
  );
};

// A typed field. `fieldKey` is what Save's scroll-to-first-error looks for.
const Field = ({ label, required, error, children, cols = QUARTER, fieldKey }) => {
  const id = useId();
  return (
    <Col {...cols}>
      <div className="mb-1" data-field={fieldKey}>
        <Label htmlFor={id} className={labelClass}>
          {label} {required && <span className="text-danger">*</span>}
        </Label>
        {withControlId(children, id)}
        {error && <p className="text-danger mb-0 small mt-1">{error}</p>}
      </div>
    </Col>
  );
};

// The lines, in sheet order. `fields` lists the typed keys in each line, so a
// line containing a validation error can flag itself in its heading.
const LINES = [
  { id: 1, title: "Date, MC NO., Operator, Working Status", fields: ["date", "machine", "operator", "workingMode", "machineStatus"] },
  { id: 2, title: "Part Name, Drawing No., Process, Holes, Stroke, Total Cycle Time", fields: ["itemName", "vendor", "totalCycleSec"] },
  { id: 3, title: "Machine Time ON – OFF, Machine Shift Time", fields: ["machineOnTime", "machineOffTime"] },
  { id: 4, title: "Setting Time ON – OFF", fields: ["settingOnTime", "settingOffTime"] },
  { id: 5, title: "Production Master — Actual, ACTUAL OK, Rejected Quantity", fields: ["actualQty", "okQty"] },
  // Lunch / Tea sits beside Planned Operator Shift on the form, though it is
  // still just one of the downtime columns toward Total stoppage (see rowCalc) —
  // and the one IDEAL Quantity takes out.
  { id: 7, title: "Planned Operator Shift, Lunch / Tea / Washroom", fields: ["plannedOperatorShiftHours", "lunchMin"] },
  { id: 8, title: "Downtime (min)", fields: [...MFD_DOWNTIME_KEYS, "stoppageTotal", "otherMinRemark"] },
  { id: 12, title: "REMARKS", fields: ["remarks"] },
];

const findLine = (id) => LINES.find((l) => l.id === id);

// A titled box around one line's fields. Kept at module scope — defining it
// inside EntryBlock would make React see a brand-new component type on every
// keystroke and remount the whole subtree, dropping focus out of whatever input
// was being typed in.
const Line = ({ id, ...rest }) => <FormLine title={findLine(id).title} fields={findLine(id).fields} {...rest} />;

// Everything a block can hold beyond the machine itself — used to tell a
// collapsed block that still has typing in it from an untouched one.
const DATA_KEYS = LINES.flatMap((l) => l.fields).filter((k) => !["date", "machine", "workingMode", "stoppageTotal"].includes(k));

const hasData = (v) =>
  v.workingMode === "Non Working" || DATA_KEYS.some((k) => (Array.isArray(v[k]) ? v[k].length > 0 : v[k] !== "" && v[k] !== undefined && v[k] !== null));

// The downtime boxes, labelled like the sheet — every one but Lunch / Tea,
// which sits beside Planned Operator Shift.
const DOWNTIME_BOXES = MFD_STOPPAGE_FIELDS.filter((f) => f.key !== "lunchMin");
const LUNCH_LABEL = MFD_STOPPAGE_FIELDS.find((f) => f.key === "lunchMin").label;

const EntryBlock = ({
  values,
  errors,
  isSubmit,
  machines,
  items,
  operators,
  vendors,
  isEdit,
  index,
  canRemove,
  expanded,
  booked = [],
  plannedLock = null,
  // The block's full lock, manual tick included (plannedLock is null while it is on).
  shiftSetting = null,
  savedRows = [],
  onExpand,
  onChange,
  onItemSelect,
  onRemove,
  registerRef,
}) => {
  const { warning, notice } = useAlert();
  const opList = operatorsForMachine(operators, machines, values.machine);
  // Vendor Name shows only when this machine's process has vendors (Vendor
  // Master) — or the entry already names one, so editing never hides it.
  const blockVendors = vendorsForMachine(vendors, machines, values.machine);
  const showVendor = blockVendors.length > 0 || !!values.vendor;
  const nonWorking = isNonWorking(values);
  const calc = useMemo(() => mfdRowCalc(values), [values]);
  // Availability / Performance / Quality as Save will work them out (planned
  // shift converted from its typed decimal hours first) — any above 100% sends the
  // entry to Admin review, so it's flagged here before Save.
  // The day's OEE figures too (this machine's / worker's date, with the entries
  // already saved on it) — any above 100% also sends the entry to Admin review.
  const dayFigures = useMemo(
    () => dayFiguresFor(mfdDayCalc, withDecimalPlanned(values, plannedLock), savedRows.filter((r) => String(r.machine) === String(values.machine) && r.date === values.date)),
    [values, savedRows, plannedLock],
  );
  const oeeCalc = useMemo(() => withDayFigures(mfdRowCalc(withDecimalPlanned(values, plannedLock)), dayFigures, "machine"), [values, dayFigures, plannedLock]);
  const overMetrics = metricsOver100(oeeCalc);
  const lowMetrics = metricsAtOrUnder50(oeeCalc, { nonWorking });
  // The picked Part's own cycle time — what this entry's box was filled in
  // with, shown as a hint once the box has been changed for the day.
  const partCycle = useMemo(() => {
    const n = items.find((it) => it._id === values.item)?.totalCycleSec;
    return n === null || n === undefined || n === "" || !Number.isFinite(Number(n)) ? null : Number(n);
  }, [items, values.item]);

  // The most stoppage this entry can account for, against what's typed.
  const planned = useMemo(() => parseShiftHours(values.plannedOperatorShiftHours).hours, [values.plannedOperatorShiftHours]);
  const stoppageLimit = useMemo(() => stoppageLimitMin(withDecimalPlanned(values)), [values]);
  const machineShiftMin = calc.shiftHours === null || calc.shiftHours === undefined ? null : Math.round(calc.shiftHours * 60);
  // Not while OFF isn't after ON — that "shift" wraps past midnight, and the
  // OFF box already says what's wrong.
  const plannedBelowMachine = !isEndBeforeStartMessage(errors.machineOffTime) && planned !== null && machineShiftMin !== null && Math.round(planned * 60) < machineShiftMin;
  const overStoppage = stoppageLimit !== null && calc.totalStoppageMin > stoppageLimit;
  const otherDowntimeUsed = Number(values.otherMin) > 0;

  // What each downtime box may still take: whatever of the allowed stoppage the
  // others haven't used. No ceiling until the machine times are in, since the
  // allowance can't be worked out yet.
  const minutesBox = (key) => {
    const room =
      stoppageLimit === null
        ? 1440
        : Math.min(1440, Math.max(0, stoppageLimit - ((calc.totalStoppageMin || 0) - (Number(values[key]) || 0))));
    return {
      max: room,
      // Past the Machine Shift is a popup with the figures; the one-day cap
      // before the times are in stays a plain warning.
      onExceedMax: (max, typed) =>
        stoppageLimit === null
          ? warning("Downtime can't be more than 1440 minutes (a day).")
          : notice(
              ...stoppageNotice({
                limitMin: stoppageLimit,
                totalMin: (calc.totalStoppageMin || 0) - (Number(values[key]) || 0) + typed,
              }),
            ),
    };
  };

  // The time rules (OFF after ON, an operator on two machines at once) show as
  // soon as the times are picked (and a typed time that isn't one, or a machine
  // already full for the date, as soon as it's there); everything else waits
  // until Save has been pressed.
  const err = (key) => (isSubmit || isLiveMessage(errors[key]) ? errors[key] : undefined);

  // An OFF picker offers nothing at or before its ON time.
  const after = (on) => {
    const t = normalizeTime(on);
    if (!t) return null;
    const next = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + 1;
    return next >= 1440 ? null : `${String(Math.floor(next / 60)).padStart(2, "0")}:${String(next % 60).padStart(2, "0")}`;
  };
  const offEarliest = useMemo(() => after(values.machineOnTime), [values.machineOnTime]);
  const settingOffEarliest = useMemo(() => after(values.settingOnTime), [values.settingOnTime]);
  const errorCount = Object.keys(errors).length;
  const handle = (e) => onChange(index, e.target.name, e.target.value);

  // Picking a machine in a closed block opens its entry fields straight away —
  // no separate "+" press needed (the "+" stays for reopening a collapsed one).
  const handleMachine = (e) => {
    handle(e);
    if (!isEdit && !expanded && e.target.value) onExpand(index);
  };

  const machineSelect = (
    <Input type="select" bsSize="sm" name="machine" value={values.machine} onChange={handleMachine} disabled={isEdit} invalid={!!err("machine")}>
      <option value="">Select machine</option>
      {machines.map((m) => (
        <option key={m._id} value={m._id}>
          {m.machineName}
        </option>
      ))}
    </Input>
  );

  const removeButton = canRemove && (
    <button type="button" className="btn btn-sm btn-soft-danger btn-icon flex-shrink-0" title="Remove this entry" onClick={() => onRemove(index)}>
      <Trash2 size={16} className="text-danger" />
    </button>
  );

  // What a block that still needs something says about itself — the only
  // place a collapsed block can, since its fields are hidden.
  const incompleteBadge = isSubmit && errorCount > 0 && (
    <span className="badge bg-danger-subtle text-danger">
      Incomplete — {errorCount} field{errorCount === 1 ? "" : "s"} need{errorCount === 1 ? "s" : ""} attention
    </span>
  );

  // Collapsed: just the machine and its "+". A filled-in block gets a subtle
  // tint so "press + to reopen it" reads as "there's saved work here".
  if (!expanded) {
    return (
      <div
        ref={registerRef}
        data-entry-index={index}
        className={`entry-block-in border rounded mb-1 px-2 pt-1 transition-colors ${isSubmit && errorCount > 0 ? "border-danger" : ""} ${
          hasData(values) ? "bg-primary bg-opacity-10" : ""
        }`}
      >
        <Row className="align-items-start g-1">
          <Field label="MC NO." required error={err("machine")} cols={{ xs: 8, sm: 6, lg: 4 }} fieldKey="machine">
            {machineSelect}
          </Field>
          <Col xs={4} sm={6} lg={2}>
            <div className="mb-2">
              <Label className={`${labelClass} d-block`}>&nbsp;</Label>
              <div className="d-flex align-items-center gap-2">
                <button
                  type="button"
                  className="btn btn-primary d-inline-flex align-items-center justify-content-center p-0 flex-shrink-0 rounded-circle"
                  style={{ width: 32, height: 32 }}
                  onClick={() => onExpand(index)}
                  disabled={!values.machine}
                  title={values.machine ? "Open the entry fields" : "Select a machine first"}
                  aria-label="Open the entry fields"
                >
                  <Plus size={18} />
                </button>
                {removeButton}
              </div>
            </div>
          </Col>
          <Col xs={12}>
            <div className="text-muted small mt-n2 mb-2">
              {incompleteBadge ||
                (!machines.length
                  ? "No machines yet — add them to MODULAR FRAME DRILLING in Production › Machines."
                  : !values.machine
                    ? "Select a machine — its entry fields open automatically"
                    : hasData(values)
                      ? "Entry filled in — press + to reopen it"
                      : "Press + to fill this entry")}
            </div>
          </Col>
        </Row>
      </div>
    );
  }

  const machineLabel = machines.find((m) => m._id === values.machine)?.machineName;

  return (
    <div
      ref={registerRef}
      data-entry-index={index}
      data-expanded="true"
      className={`entry-block-in border rounded mb-2 transition-colors ${isSubmit && errorCount > 0 ? "border-danger" : "border-primary"}`}
    >
      <div className="d-flex align-items-center gap-2 px-2 py-1 bg-light border-bottom rounded-top">
        <button
          type="button"
          className="btn btn-sm btn-primary d-inline-flex align-items-center justify-content-center p-0 flex-shrink-0 rounded-circle"
          style={{ width: 24, height: 24 }}
          onClick={() => onExpand(isEdit ? index : null)}
          title="Collapse this entry"
          aria-label="Collapse this entry"
        >
          <Minus size={15} />
        </button>
        <span className="fw-semibold small text-truncate">
          {machineLabel ? `MC ${machineLabel}` : `Entry ${index + 1}`}
        </span>
        {incompleteBadge}
        <span className="ms-auto">{removeButton}</span>
      </div>

      <div className="p-2">
        <Line id={1} errors={errors} isSubmit={isSubmit} values={values}>
          <Row className="g-1">
            <Field label="Date" required error={err("date")} fieldKey="date">
              <DatePicker name="date" value={values.date} onChange={handle} hasError={!!err("date")} />
            </Field>
            <Field label="MC NO." required error={err("machine")} fieldKey="machine">
              {machineSelect}
            </Field>
            <Field label="Operator" required={!nonWorking} error={err("operator")} fieldKey="operator">
              <Input type="select" bsSize="sm" name="operator" value={values.operator} onChange={handle} invalid={!!err("operator")}>
                {/* A record whose operator has since been deactivated still has a
                    name typed here that this list won't contain — keep showing
                    that name rather than an empty box. */}
                <option value="">{values.operator && !opList.some((o) => o.name === values.operator) ? values.operator : "Select operator"}</option>
                {opList.map((o) => (
                  <option key={o._id} value={o.name}>
                    {o.name}
                  </option>
                ))}
              </Input>
            </Field>
            <Field label="Working Status" error={err("workingMode")} fieldKey="workingMode">
              <Input
                type="select"
                bsSize="sm"
                name="workingMode"
                value={values.workingMode || "Working"}
                onChange={(e) => {
                  handle(e);
                  // Working has no reason — drop any picked while it was Non Working.
                  if (e.target.value === "Working") onChange(index, "machineStatus", []);
                }}
              >
                <option value="Working">Working</option>
                <option value="Non Working">Non Working</option>
              </Input>
            </Field>
            {nonWorking && (
              <Field label="Reasons For Not Working" error={err("machineStatus")} fieldKey="machineStatus">
                <MachineStatusSelect value={values.machineStatus} onChange={(list) => onChange(index, "machineStatus", list)} remark={values.remarks} />
              </Field>
            )}
          </Row>
          {nonWorking && (
            <p className="text-muted small mb-2">
              <b>Non Working</b> — the machine did not run, so nothing else is needed. Pick a reason if you like (W.OFF and the like go
              in REMARKS) and press Save.
            </p>
          )}
        </Line>

        {!nonWorking && (
          <>
            {/* Manual Operator Shift (Process Master allows it): unlocks Planned Operator Shift below for this entry. */}
            <ManualShiftToggle lock={shiftSetting} checked={!!values.manualShift} onChange={(on) => onChange(index, "manualShift", on)} />
            <Line id={2} errors={errors} isSubmit={isSubmit} values={values}>
              <Row className="g-1">
                <Field label="Part Name" required error={err("itemName")} cols={{ xs: 12, lg: 9 }} fieldKey="itemName">
                  <SearchablePartSelect
                    items={items}
                    value={values.item || ""}
                    itemName={values.itemName}
                    onSelect={(itemId) => onItemSelect(index, itemId)}
                    invalid={!!err("itemName")}
                    label={partCycleLabel}
                  />
                </Field>
                <Field label="Total Cycle Time (Sec)" required error={err("totalCycleSec")} fieldKey="totalCycleSec">
                  <NumberInput name="totalCycleSec" value={values.totalCycleSec} onChange={handle} invalid={!!err("totalCycleSec")} />
                  {/* Filled in from the Part when picked; today's run may differ. */}
                  {!err("totalCycleSec") && partCycle !== null && Number(values.totalCycleSec) !== partCycle && (
                    <p className="text-muted small mb-0 mt-1">Part's usual: {fmtNum(partCycle)} sec</p>
                  )}
                </Field>
              </Row>
              {/* The Part's own figures, copied when it was picked — change them in Production › Parts. */}
              <Row className="g-1">
                <Calc label="Drawing No." value={values.drawingNo} title="From the Part" />
                <Calc label="Process" value={values.operation} title="From the Part" />
                <Calc label="No. of Holes in One Piece" value={fmtNum(values.noOfHoles === "" ? null : Number(values.noOfHoles))} title="From the Part" />
                <Calc label="Stroke Required for One Piece" value={fmtNum(values.strokeRequired === "" ? null : Number(values.strokeRequired))} title="From the Part" />
              </Row>
              {showVendor && (
                <Row className="g-1">
                  <Field label="Vendor Name" error={err("vendor")} cols={{ xs: 12, md: 6 }} fieldKey="vendor">
                    <VendorSelect
                      vendors={blockVendors}
                      value={values.vendor || ""}
                      vendorName={values.vendorName}
                      onSelect={(vendorId) => onChange(index, "vendor", vendorId)}
                      invalid={!!err("vendor")}
                    />
                  </Field>
                </Row>
              )}
            </Line>

            <Line id={3} errors={errors} isSubmit={isSubmit} values={values}>
              <Row className="g-1">
                <Field label="Machine Time ON" required error={err("machineOnTime")} cols={THIRD} fieldKey="machineOnTime">
                  <TimePicker name="machineOnTime" value={values.machineOnTime} onChange={handle} hasError={!!err("machineOnTime")} />
                </Field>
                <Field label="Machine Time OFF" required error={err("machineOffTime")} cols={THIRD} fieldKey="machineOffTime">
                  <TimePicker name="machineOffTime" value={values.machineOffTime} onChange={handle} hasError={!!err("machineOffTime")} minTime={offEarliest} />
                </Field>
                <Calc
                  label="Machine Shift Time (Hour)"
                  value={calc.shiftHours === null || calc.shiftHours === undefined ? "" : `${fmtNum(calc.shiftHours)} (${hoursToHm(calc.shiftHours)} hr)`}
                  cols={THIRD}
                  title="Machine Time OFF − Machine Time ON"
                />
              </Row>
              {booked.length > 0 && (
                <p className="text-muted small mb-1">
                  This machine already has on this date: <b>{booked.join(", ")}</b> — times may overlap on this sheet (up to {MFD_MAX_SLOTS}{" "}
                  entries a day).
                </p>
              )}
            </Line>

            <Line id={4} errors={errors} isSubmit={isSubmit} values={values} optional>
              <Row className="g-1">
                <Field label="Setting Time ON" error={err("settingOnTime")} cols={HALF} fieldKey="settingOnTime">
                  <TimePicker name="settingOnTime" value={values.settingOnTime} onChange={handle} hasError={!!err("settingOnTime")} />
                </Field>
                <Field label="Setting Time OFF" error={err("settingOffTime")} cols={HALF} fieldKey="settingOffTime">
                  <TimePicker
                    name="settingOffTime"
                    value={values.settingOffTime}
                    onChange={handle}
                    hasError={!!err("settingOffTime")}
                    minTime={settingOffEarliest}
                  />
                </Field>
              </Row>
            </Line>

            <Line id={5} errors={errors} isSubmit={isSubmit} values={values}>
              {/* Actual Quantity is capped at the IDEAL Quantity rounded down. */}
              <ProductionMasterFields values={values} calc={calc} err={err} onChange={handle} md={4} labels={QTY_LABELS} />
              <Row className="g-1">
                <Calc label="% OK Quantity" value={calc.pctOk === null || calc.pctOk === undefined ? "" : fmtPct(calc.pctOk)} cols={THIRD} title="ACTUAL OK Quantity ÷ Actual Quantity" />
                <Calc
                  label="IDEAL Quantity"
                  value={fmtIdeal(calc.idealQtyExact)}
                  cols={THIRD}
                  title="(Machine Shift min − Lunch / Tea min) × 60 ÷ Total Cycle Time — Actual Quantity can't be more than the whole number under it"
                />
                <Calc label="IDEAL Quantity/Hour" value={fmtIdealPerHour(calc.idealQtyPerHour)} cols={THIRD} title="IDEAL Quantity ÷ Machine Shift Time (hours)" />
                <Calc
                  label="Effective Machine Run Time (Hour)"
                  value={calc.effectiveHours === null || calc.effectiveHours === undefined ? "" : `${fmtNum(calc.effectiveHours)} (${hoursToHm(calc.effectiveHours)} hr)`}
                  cols={HALF}
                  title="ACTUAL OK Quantity × Total Cycle Time ÷ 3600"
                />
                <Calc
                  label="Efficiency (%)"
                  value={calc.efficiency === null || calc.efficiency === undefined ? "" : fmtPct(calc.efficiency)}
                  cols={HALF}
                  title="Effective Machine Run Time ÷ Machine Shift Time (hours)"
                />
              </Row>
              <OeeCheck over={overMetrics} low={lowMetrics} />
            </Line>

            <Line
              id={7}
              errors={errors}
              isSubmit={isSubmit}
              values={values}
              optional
              openByDefault={!plannedLock}
              countFields={["lunchMin"]}
              summary={plannedLock ? "Shift fixed — Lunch / Tea optional" : ""}
            >
              <Row className="g-1">
                <Field label="Planned Operator Shift (hours)" required error={err("plannedOperatorShiftHours")} cols={THIRD} fieldKey="plannedOperatorShiftHours">
                  <ShiftHoursInput
                    name="plannedOperatorShiftHours"
                    disabled={!!plannedLock}
                    value={values.plannedOperatorShiftHours}
                    onChange={handle}
                    invalid={!!err("plannedOperatorShiftHours")}
                    maxLength={5}
                    max={24}
                    onExceedMax={() => warning("Planned Operator Shift can't be more than 24 hours.")}
                  />
                  {!err("plannedOperatorShiftHours") && (
                    <p className={`mb-0 small mt-1 ${plannedBelowMachine ? "text-danger" : "text-muted"}`}>
                      {plannedBelowMachine
                        ? `Can't be less than Machine Shift (${hoursToHm(machineShiftMin / 60)}).`
                        : planned !== null
                          ? `= ${hoursToHm(planned)} hr`
                          : "Type hours:minutes — 7:45 is 7 h 45 min."}
                    </p>
                  )}
                  {plannedLock && (
                    <p className="text-muted small mb-0 mt-1">
                      {plannedLock.fromEntry
                        ? "Kept as this entry was saved — set by Process Master"
                        : plannedLock.locked
                          ? `Fixed at ${hoursToHm(plannedLock.hours)} hr — locked in Process Master`
                          : `Set to ${hoursToHm(plannedLock.hours)} hr in Process Master`}
                    </p>
                  )}
                </Field>
                <Field label={LUNCH_LABEL} error={err("lunchMin")} cols={THIRD} fieldKey="lunchMin">
                  <NumberInput name="lunchMin" value={values.lunchMin} onChange={handle} decimals={false} invalid={!!err("lunchMin")} {...minutesBox("lunchMin")} />
                </Field>
                <Calc
                  label="Downtime Allowed (min)"
                  value={stoppageLimit === null ? "" : String(stoppageLimit)}
                  cols={THIRD}
                  title="The Machine Shift in minutes: the most Lunch / Tea plus every downtime can add up to"
                />
              </Row>
            </Line>

            <Line id={8} errors={errors} isSubmit={isSubmit} values={values} optional>
              <Row className="g-1">
                {DOWNTIME_BOXES.map(({ key, label }) => (
                  <Field key={key} label={label} error={err(key)} fieldKey={key}>
                    <NumberInput name={key} value={values[key]} onChange={handle} decimals={false} invalid={!!err(key)} {...minutesBox(key)} />
                  </Field>
                ))}
              </Row>
              {/* Every downtime box, Lunch / Tea included, has to fit inside the
                  machine's own run, so the running total sits next to that allowance. */}
              <div className="mb-2 small" data-field="stoppageTotal">
                <span className="text-muted">Total stoppage (with Lunch / Tea): </span>
                <span className={overStoppage ? "text-danger fw-semibold" : "fw-semibold"}>{fmtNum(calc.totalStoppageMin) || 0} min</span>
                <span className="text-muted">
                  {stoppageLimit === null ? " — enter Machine Time ON/OFF to see the allowance" : ` of ${stoppageLimit} min allowed`}
                </span>
                {err("stoppageTotal") && <p className="text-danger mb-0 mt-1">{err("stoppageTotal")}</p>}
              </div>
              {otherDowntimeUsed && (
                <Row className="g-1">
                  <Field label="Remark for Others downtime" required error={err("otherMinRemark")} cols={FULL} fieldKey="otherMinRemark">
                    <Input
                      type="textarea"
                      bsSize="sm"
                      name="otherMinRemark"
                      value={values.otherMinRemark || ""}
                      onChange={handle}
                      maxLength={300}
                      placeholder="What was the “Others” downtime?"
                      invalid={!!err("otherMinRemark")}
                      style={{ height: "52px" }}
                    />
                  </Field>
                </Row>
              )}
            </Line>
          </>
        )}

        <Line id={12} errors={errors} isSubmit={isSubmit} values={values} optional>
          <div className="mb-2">
            <Label htmlFor={`remarks-${index}`} className={labelClass}>REMARKS</Label>
            <Input id={`remarks-${index}`} type="textarea" bsSize="sm" name="remarks" value={values.remarks} onChange={handle} maxLength={500} style={{ height: "60px" }} />
          </div>
        </Line>
      </div>
    </div>
  );
};

const MfdEntryForm = ({
  entries = [],
  errors = [],
  isSubmit = false,
  focusTarget = null,
  machines = [],
  items = [],
  operators = [],
  vendors = [],
  isEdit = false,
  booked = [],
  plannedLocks = [],
  savedRows = [],
  onChange,
  onItemSelect,
  onAdd,
  onRemove,
}) => {
  // Only one block is ever open at a time: opening one collapses whichever
  // else was open, so several "Add another entry" blocks behave like an
  // accordion instead of piling up expanded together. Editing shows a single
  // block, always open. "Add Entry" with a machine already chosen (the sheet's
  // Machine filter, or a restored draft) opens that block at once.
  const [expandedIndex, setExpandedIndex] = useState(() => {
    if (isEdit) return 0;
    const first = entries.findIndex((v) => v.machine);
    return first === -1 ? null : first;
  });

  // One scroll owned by the parent, not one independent effect per block: to
  // the newly opened block, or — when collapsing back to none — to whichever
  // block was just closed.
  const blockRefs = useRef({});
  const lastExpandedRef = useRef(expandedIndex);
  // Set while a failed Save is steering the scroll itself, so this block-level
  // scroll doesn't fight it.
  const focusScrollRef = useRef(false);
  useEffect(() => {
    if (focusScrollRef.current) {
      focusScrollRef.current = false;
    } else {
      const target = expandedIndex ?? lastExpandedRef.current;
      if (target !== null && target !== undefined) {
        blockRefs.current[target]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
    lastExpandedRef.current = expandedIndex;
  }, [expandedIndex]);

  // A failed Save hands over the first incomplete entry and field ({ index,
  // field, nonce }). Open that block, then scroll to the field once it has
  // rendered (a collapsed block only mounts its fields after opening) and put
  // the cursor in it.
  const rootRef = useRef(null);
  useEffect(() => {
    if (!focusTarget) return undefined;
    const { index, field } = focusTarget;
    if (!isEdit && expandedIndex !== index) {
      focusScrollRef.current = true;
      setExpandedIndex(index);
    }
    let tries = 0;
    let frame;
    const go = () => {
      const el = rootRef.current?.querySelector(`[data-entry-index="${index}"][data-expanded] [data-field="${field}"]`);
      if (!el) {
        tries += 1;
        if (tries < 20) frame = requestAnimationFrame(go);
        return;
      }
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.querySelector("input, select, textarea, button")?.focus({ preventScroll: true });
    };
    frame = requestAnimationFrame(go);
    return () => cancelAnimationFrame(frame);
    // Only a new request (its nonce) should steer the scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTarget?.nonce]);

  // Removing a block moves every block after it up one; the open one moves
  // with them rather than closing (and removing the open one closes it).
  const removeBlock = (i) => {
    setExpandedIndex((open) => (open === null || open < i ? open : open === i ? null : open - 1));
    onRemove(i);
  };

  // "Add another entry": once the new block is on screen, scroll to it and put
  // the cursor in its machine box.
  const askMachineFor = useRef(null);
  useEffect(() => {
    const index = askMachineFor.current;
    if (index === null || index !== entries.length - 1) return;
    askMachineFor.current = null;
    const frame = requestAnimationFrame(() => {
      const el = rootRef.current?.querySelector(`[data-entry-index="${index}"] [data-field="machine"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.querySelector("select")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [entries.length]);

  return (
    <div ref={rootRef}>
      {entries.map((values, i) => (
        <EntryBlock
          key={i}
          index={i}
          values={values}
          errors={errors[i] || {}}
          isSubmit={isSubmit}
          machines={machines}
          items={items}
          operators={operators}
          vendors={vendors}
          isEdit={isEdit}
          canRemove={!isEdit && entries.length > 1}
          expanded={isEdit || expandedIndex === i}
          booked={booked[i] || []}
          plannedLock={activeShiftLock(plannedLocks[i])}
          shiftSetting={plannedLocks[i] || null}
          savedRows={savedRows}
          onExpand={setExpandedIndex}
          onChange={onChange}
          onItemSelect={onItemSelect}
          onRemove={removeBlock}
          registerRef={(el) => {
            blockRefs.current[i] = el;
          }}
        />
      ))}

      {!isEdit && (
        <div className="d-flex flex-wrap align-items-center gap-2">
          <button
            type="button"
            className="btn btn-outline-primary d-inline-flex align-items-center gap-2"
            onClick={() => {
              // The new block stays closed and asks for its machine first (focus
              // goes to the machine box); it opens once one is picked.
              askMachineFor.current = entries.length;
              onAdd();
            }}
          >
            <Plus size={16} /> Add another entry
          </button>
          <span className="text-muted small">The same machine can take several entries a day, even at overlapping times.</span>
        </div>
      )}
    </div>
  );
};

export default MfdEntryForm;
