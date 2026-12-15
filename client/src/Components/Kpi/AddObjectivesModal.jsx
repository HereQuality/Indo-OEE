import React, { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Copy, Plus, Trash2 } from "lucide-react";
import { Col, Input, Label, Modal, ModalBody, ModalFooter, ModalHeader, Row } from "reactstrap";
import Select from "react-select";
import { YearSelect } from "./kpiBits";
import { useAlert } from "../../context/AlertContext";
import { createKpiObjective, createKpiObjectives, updateKpiObjective } from "../../api/kpi.api";
import { DIRECTIONS, ENTRY_UOMS, ROLLUPS, SOURCES, UOMS, defaultRollup, yearRange } from "../../utils/kpi";

/**
 * Add Objective(s) / Update Objective. Pick the department first, then type
 * one objective — or as many as you like with "Add another" — and save them
 * together. Each one says where its figure comes from (typed each month, the
 * KPI sheet's way, or the OK Qty of ticked processes), its unit, which way is
 * better, and its Target / Baseline. Editing opens the same row for one.
 */
export const blankRow = () => ({ objective: "", source: "manual", unit: "%", direction: "up", rollup: "avg", processes: [], okQtyUom: "Qty", target: "", targetUom: "Qty", baseline: "", baselineUom: "Qty", targetPeriod: "Monthly", owner: "", remarks: "", more: false });

export const rowFromObjective = (o) => ({
  objective: o.objective || "",
  source: o.source === "manual" ? "manual" : "entries",
  unit: o.unit || "Nos.",
  direction: o.direction || "up",
  rollup: o.rollup || defaultRollup(o.unit || "Nos."),
  processes: (o.processes || []).map((p) => String(p._id || p)),
  okQtyUom: o.okQtyUom || "Qty",
  target: o.target?.value ?? "",
  targetUom: o.target?.uom || "Qty",
  baseline: o.baseline?.value ?? "",
  baselineUom: o.baseline?.uom || "Qty",
  targetPeriod: o.targetPeriod || "Monthly",
  owner: o.owner || "",
  remarks: o.remarks || "",
  more: !!(o.owner || o.remarks || o.targetPeriod === "Yearly"),
});

// The body one row sends (the server's pickObjective shape).
export const rowToBody = (r) => {
  const manual = r.source === "manual";
  return {
    objective: r.objective.trim(),
    source: r.source,
    unit: manual ? r.unit : "Qty",
    direction: manual ? r.direction : "up",
    rollup: manual ? r.rollup : "sum",
    processes: manual ? [] : r.processes,
    okQtyUom: manual ? r.unit : r.okQtyUom,
    target: { value: r.target, uom: manual ? r.unit : r.targetUom },
    baseline: { value: r.baseline, uom: manual ? r.unit : r.baselineUom },
    targetPeriod: r.targetPeriod,
    owner: r.owner.trim(),
    remarks: r.remarks.trim(),
  };
};

// What's wrong with a row before it's sent, or null.
export const rowProblem = (r) => {
  if (!r.objective.trim()) return "Type the objective";
  if (r.source === "entries" && !r.processes.length) return "Tick at least one process — its OK Qty is what the objective counts";
  if (r.source === "entries" && r.target === "") return "Type the Target — Achievement is measured against it";
  for (const [label, v] of [["Target", r.target], ["Baseline", r.baseline]]) {
    if (v === "" || v === null || v === undefined) continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return `${label} must be a number of 0 or more`;
    if (r.source === "manual" && r.unit === "Yes/No" && n !== 0 && n !== 1) return `${label}: a Yes/No figure is 1 (Yes) or 0 (No)`;
    if (r.source === "manual" && r.unit === "%" && n > 100) return `${label}: a % can't be over 100`;
  }
  return null;
};

const UnitButtons = ({ units, value, onChange, label }) => (
  <div className="d-flex flex-wrap gap-1" role="group" aria-label={label}>
    {units.map((u) => (
      <button key={u} type="button" className={`btn btn-sm ${value === u ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => onChange(u)} aria-pressed={value === u}>{u}</button>
    ))}
  </div>
);

const AddObjectivesModal = ({ isOpen, toggle, year, departments, departmentId, canAddAnyDepartment, processes, existing, onSaved, onAddDepartment }) => {
  const toast = useAlert();
  const [dept, setDept] = useState("");
  const [yr, setYr] = useState(year);
  const [rows, setRows] = useState([blankRow()]);
  const [saving, setSaving] = useState(false);
  const [badRow, setBadRow] = useState(null);
  const editing = !!existing;

  useEffect(() => {
    if (!isOpen) return;
    setBadRow(null);
    if (existing) {
      setDept(String(existing.department?._id || existing.department));
      setYr(existing.year);
      setRows([rowFromObjective(existing)]);
    } else {
      setDept(departmentId || (departments.length === 1 ? String(departments[0]._id) : ""));
      setYr(year);
      setRows([blankRow()]);
    }
  }, [isOpen, existing, departmentId, year, departments]);

  // "+ Add department" from inside: the page makes it and hands the id back.
  useEffect(() => { if (isOpen && departmentId && !existing) setDept((d) => d || departmentId); }, [departmentId, isOpen, existing]);

  const update = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setUnit = (i, unit) => update(i, { unit, rollup: defaultRollup(unit) });
  const remove = (i) => setRows((rs) => (rs.length === 1 ? [blankRow()] : rs.filter((_, j) => j !== i)));
  const duplicate = (i) => setRows((rs) => [...rs.slice(0, i + 1), { ...rs[i], objective: "" }, ...rs.slice(i + 1)]);
  const add = () => setRows((rs) => [...rs, { ...blankRow(), source: rs[rs.length - 1]?.source || "manual", unit: rs[rs.length - 1]?.unit || "%", rollup: rs[rs.length - 1]?.rollup || "avg" }]);

  const processOptions = (processes || []).filter((p) => p.isActive !== false).map((p) => ({ value: String(p._id), label: p.processName }));

  const save = async () => {
    if (!dept) return toast.error("Select the department first");
    for (let i = 0; i < rows.length; i++) {
      const problem = rowProblem(rows[i]);
      if (problem) { setBadRow(i); return toast.error(rows.length > 1 ? `Objective ${i + 1}: ${problem}` : problem); }
    }
    const names = rows.map((r) => r.objective.trim().toLowerCase());
    const dup = names.findIndex((n, i) => names.indexOf(n) !== i);
    if (dup >= 0) { setBadRow(dup); return toast.error(`Objective ${dup + 1}: "${rows[dup].objective.trim()}" is typed twice`); }
    setSaving(true);
    setBadRow(null);
    try {
      if (editing) {
        await updateKpiObjective(existing._id, { ...rowToBody(rows[0]), department: dept, year: yr });
        toast.success("Objective updated");
      } else if (rows.length === 1) {
        await createKpiObjective({ ...rowToBody(rows[0]), department: dept, year: yr });
        toast.success("Objective added");
      } else {
        const res = await createKpiObjectives({ department: dept, year: yr, objectives: rows.map(rowToBody) });
        toast.success(res?.data?.message || `${rows.length} objectives added`);
      }
      onSaved?.(yr, dept);
      toggle();
    } catch (ex) {
      if (Number.isInteger(ex?.response?.data?.row)) setBadRow(ex.response.data.row);
      toast.error(ex?.response?.data?.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const deptName = departments.find((d) => String(d._id) === dept)?.departmentName;

  return (
    <Modal isOpen={isOpen} toggle={toggle} centered scrollable size="lg" data-testid="kpi-objectives-modal">
      <ModalHeader toggle={toggle}>{editing ? "Update Objective" : "Add Objectives"}</ModalHeader>
      <ModalBody>
        <Row className="align-items-end">
          <Col xs="12" sm="8" className="mb-3">
            <Label htmlFor="kpi-department" className="mb-1">1. Department <span className="text-danger">*</span></Label>
            <Input id="kpi-department" type="select" value={dept} disabled={editing ? !canAddAnyDepartment : !canAddAnyDepartment && departments.length === 1} onChange={(e) => setDept(e.target.value)}>
              <option value="">Select department</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.departmentName}</option>)}
            </Input>
            {canAddAnyDepartment && onAddDepartment && !editing && (
              <button type="button" className="btn btn-sm btn-link p-0 mt-1 text-decoration-none d-inline-flex align-items-center gap-1" onClick={onAddDepartment}><Plus size={14} /> New department</button>
            )}
          </Col>
          <Col xs="12" sm="4" className="mb-3">
            <Label htmlFor="kpi-year" className="mb-1">Year</Label>
            <YearSelect id="kpi-year" years={yearRange([yr])} value={yr} onChange={setYr} />
          </Col>
        </Row>

        <div className="d-flex align-items-center justify-content-between mb-2">
          <div className="fw-semibold">2. {editing ? "The objective" : `Objectives${deptName ? ` for ${deptName}` : ""}`} <span className="text-muted fw-normal small">{editing ? "" : `· ${rows.length} so far`}</span></div>
        </div>
        {!dept && <div className="alert alert-light border py-2 small mb-2">Pick the department first — the objectives below are added to it.</div>}

        {rows.map((r, i) => {
          const manual = r.source === "manual";
          return (
            <div key={i} className={`border rounded p-2 p-sm-3 mb-2 ${badRow === i ? "border-danger" : ""}`} data-testid="kpi-objective-row">
              <div className="d-flex align-items-start gap-2 mb-2">
                {!editing && <span className="badge bg-secondary-subtle text-secondary-emphasis mt-2">{i + 1}</span>}
                <div className="flex-grow-1">
                  <Label htmlFor={`kpi-objective-${i}`} className="mb-1 small">Objective <span className="text-danger">*</span></Label>
                  <Input id={`kpi-objective-${i}`} value={r.objective} maxLength={200} autoFocus={i === rows.length - 1 && !editing} onChange={(e) => update(i, { objective: e.target.value })} placeholder={manual ? "e.g. 5S, ERP Compliance, No. of Grievances" : "e.g. Increase OK output of CNC"} />
                </div>
                {!editing && (
                  <div className="d-flex gap-1 mt-4">
                    <button type="button" className="btn btn-sm btn-light border" title="Copy this row" aria-label={`Copy objective ${i + 1}`} onClick={() => duplicate(i)}><Copy size={14} /></button>
                    <button type="button" className="btn btn-sm btn-light border text-danger" title="Remove this row" aria-label={`Remove objective ${i + 1}`} onClick={() => remove(i)}><Trash2 size={14} /></button>
                  </div>
                )}
              </div>
              <Row>
                <Col xs="12" md="6" className="mb-2">
                  <Label className="mb-1 small">Figure comes from</Label>
                  <div className="d-flex flex-wrap gap-1" role="group" aria-label="Figure comes from">
                    {SOURCES.map((s) => (
                      <button key={s.value} type="button" className={`btn btn-sm ${r.source === s.value ? "btn-dark" : "btn-outline-secondary"}`} aria-pressed={r.source === s.value} onClick={() => update(i, { source: s.value })} title={s.hint}>{s.label}</button>
                    ))}
                  </div>
                  <div className="text-muted small mt-1">{SOURCES.find((s) => s.value === r.source)?.hint}</div>
                </Col>
                <Col xs="12" md="6" className="mb-2">
                  {manual ? (
                    <>
                      <Label className="mb-1 small">Unit</Label>
                      <UnitButtons units={UOMS.filter((u) => u !== "Qty")} value={r.unit} onChange={(u) => setUnit(i, u)} label="Unit" />
                    </>
                  ) : (
                    <>
                      <Label className="mb-1 small">Processes <span className="text-danger">*</span></Label>
                      <Select isMulti classNamePrefix="select" options={processOptions} value={processOptions.filter((p) => r.processes.includes(p.value))} onChange={(picked) => update(i, { processes: (picked || []).map((p) => p.value) })} placeholder="Select processes…" closeMenuOnSelect={false} />
                    </>
                  )}
                </Col>
              </Row>
              <Row>
                {manual && (
                  <Col xs="12" md="4" className="mb-2">
                    <Label className="mb-1 small">Better when</Label>
                    <div className="d-flex flex-wrap gap-1" role="group" aria-label="Better when">
                      {DIRECTIONS.map((d) => (
                        <button key={d.value} type="button" className={`btn btn-sm ${r.direction === d.value ? "btn-primary" : "btn-outline-secondary"}`} aria-pressed={r.direction === d.value} onClick={() => update(i, { direction: d.value })}>{d.label}</button>
                      ))}
                    </div>
                  </Col>
                )}
                <Col xs="6" md="4" className="mb-2">
                  <Label htmlFor={`kpi-target-${i}`} className="mb-1 small">Target {!manual && <span className="text-danger">*</span>} {manual && <span className="text-muted">({r.unit})</span>}</Label>
                  <div className="d-flex gap-1">
                    <Input id={`kpi-target-${i}`} type="number" inputMode="decimal" min="0" step="any" value={r.target} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => update(i, { target: e.target.value })} placeholder={manual ? "blank = just track" : "Value"} />
                    {!manual && <UnitButtons units={ENTRY_UOMS} value={r.targetUom} onChange={(u) => update(i, { targetUom: u })} label="Target unit" />}
                  </div>
                </Col>
                <Col xs="6" md="4" className="mb-2">
                  <Label htmlFor={`kpi-baseline-${i}`} className="mb-1 small">Baseline {manual && <span className="text-muted">({r.unit})</span>}</Label>
                  <div className="d-flex gap-1">
                    <Input id={`kpi-baseline-${i}`} type="number" inputMode="decimal" min="0" step="any" value={r.baseline} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => update(i, { baseline: e.target.value })} placeholder="Where you are today" />
                    {!manual && <UnitButtons units={ENTRY_UOMS} value={r.baselineUom} onChange={(u) => update(i, { baselineUom: u })} label="Baseline unit" />}
                  </div>
                </Col>
              </Row>
              <button type="button" className="btn btn-link btn-sm p-0 text-decoration-none d-inline-flex align-items-center gap-1" onClick={() => update(i, { more: !r.more })} aria-expanded={r.more}>
                {r.more ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {r.more ? "Fewer options" : "More options"} <span className="text-muted">(target period, year total, owner, remarks)</span>
              </button>
              {r.more && (
                <Row className="mt-2">
                  <Col xs="12" md="6" className="mb-2">
                    <Label htmlFor={`kpi-period-${i}`} className="mb-1 small">Target is</Label>
                    <Input id={`kpi-period-${i}`} type="select" bsSize="sm" value={r.targetPeriod} onChange={(e) => update(i, { targetPeriod: e.target.value })}>
                      <option value="Monthly">Monthly — each month is compared with it</option>
                      <option value="Yearly">Yearly — the year so far is compared with it</option>
                    </Input>
                  </Col>
                  <Col xs="12" md="6" className="mb-2">
                    {manual ? (
                      <>
                        <Label htmlFor={`kpi-rollup-${i}`} className="mb-1 small">Year figure</Label>
                        <Input id={`kpi-rollup-${i}`} type="select" bsSize="sm" value={r.rollup} onChange={(e) => update(i, { rollup: e.target.value })}>
                          {ROLLUPS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                        </Input>
                      </>
                    ) : (
                      <>
                        <Label htmlFor={`kpi-okuom-${i}`} className="mb-1 small">OK Qty shown as</Label>
                        <Input id={`kpi-okuom-${i}`} type="select" bsSize="sm" value={r.okQtyUom} onChange={(e) => update(i, { okQtyUom: e.target.value })}>
                          <option value="Qty">Qty — the count</option>
                          <option value="%">% — Quality %, OK ÷ (OK + Rejected)</option>
                        </Input>
                      </>
                    )}
                  </Col>
                  <Col xs="12" md="6" className="mb-2">
                    <Label htmlFor={`kpi-owner-${i}`} className="mb-1 small">Owner</Label>
                    <Input id={`kpi-owner-${i}`} bsSize="sm" value={r.owner} maxLength={100} onChange={(e) => update(i, { owner: e.target.value })} placeholder="Who is responsible" />
                  </Col>
                  <Col xs="12" md="6" className="mb-2">
                    <Label htmlFor={`kpi-remarks-${i}`} className="mb-1 small">Remarks</Label>
                    <Input id={`kpi-remarks-${i}`} bsSize="sm" value={r.remarks} maxLength={500} onChange={(e) => update(i, { remarks: e.target.value })} placeholder="How it will be achieved, review dates" />
                  </Col>
                </Row>
              )}
            </div>
          );
        })}
        {!editing && (
          <button type="button" className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1" onClick={add} data-testid="kpi-add-another">
            <Plus size={15} /> Add another objective
          </button>
        )}
      </ModalBody>
      <ModalFooter>
        <button type="button" className="btn btn-light" onClick={toggle} disabled={saving}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving}>
          {saving ? "Saving…" : editing ? "Update" : rows.length > 1 ? `Save ${rows.length} objectives` : "Save"}
        </button>
      </ModalFooter>
    </Modal>
  );
};

export default AddObjectivesModal;
