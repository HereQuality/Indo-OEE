import React, { useEffect, useMemo, useState } from "react";
import Select from "react-select";
import { Eye, PencilLine } from "lucide-react";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { getKpiDepartmentAccess, saveKpiDepartmentAccess } from "../../api/kpi.api";
import { useAlert } from "../../context/AlertContext";

/**
 * KPI › Who can see / Who can edit — Super Admin / Full access pick, from a
 * dropdown of every login (many at once), who sees one department's KPI and
 * who may change it. An editor sees it too. Super Admin and Full access logins
 * see and edit every department; people whose Employee record is in the
 * department see and edit it already — both show as fixed chips.
 */
const label = (p) => `${p.employeeName}${p.employeeCode ? ` (${p.employeeCode})` : ""}`;
const lockNote = (p) => (p.seesAll ? "Super Admin / Full access" : p.fromRecord ? "Employee record" : "");

const selectStyles = {
  menuPortal: (b) => ({ ...b, zIndex: 2000 }),
  option: (b, { isSelected, isFocused }) => ({ ...b, backgroundColor: isFocused ? "#f1f3fd" : isSelected ? "#fafbff" : "#fff", color: "#1f2a4d" }),
  multiValue: (b, { data }) => (data.isFixed ? { ...b, backgroundColor: "#eef2ff" } : b),
  multiValueLabel: (b, { data }) => (data.isFixed ? { ...b, color: "#4f46e5", fontWeight: 600, paddingRight: 8 } : b),
  multiValueRemove: (b, { data }) => (data.isFixed ? { ...b, display: "none" } : b),
};

const KpiAccessModal = ({ isOpen, toggle, department, onSaved }) => {
  const toast = useAlert();
  const [people, setPeople] = useState([]);
  const [viewers, setViewers] = useState(new Set());
  const [editors, setEditors] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !department?._id) return;
    setBusy(true);
    getKpiDepartmentAccess(department._id)
      .then((res) => {
        const list = res?.data?.data?.people || res?.data?.people || [];
        setPeople(list);
        setViewers(new Set(list.filter((p) => p.granted || p.canEdit).map((p) => String(p._id))));
        setEditors(new Set(list.filter((p) => p.canEdit).map((p) => String(p._id))));
      })
      .catch((ex) => { toast.error(ex?.response?.data?.message || "Could not load the logins"); toggle(); })
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, department?._id]);

  const locked = (p) => p.seesAll || p.fromRecord;
  const options = useMemo(
    () => people.map((p) => ({ value: String(p._id), label: label(p), meta: [p.username, p.role, lockNote(p)].filter(Boolean).join(" · "), isFixed: locked(p) })),
    [people],
  );
  const valueOf = (set) => options.filter((o) => o.isFixed || set.has(o.value));

  // Fixed chips can't be removed; picking an editor makes them a viewer too,
  // and taking someone off "see" takes them off "edit".
  const onViewers = (picked) => {
    const ids = new Set((picked || []).filter((o) => !o.isFixed).map((o) => o.value));
    setViewers(ids);
    setEditors((e) => new Set([...e].filter((id) => ids.has(id))));
  };
  const onEditors = (picked) => {
    const ids = new Set((picked || []).filter((o) => !o.isFixed).map((o) => o.value));
    setEditors(ids);
    setViewers((v) => new Set([...v, ...ids]));
  };

  const seeing = options.filter((o) => o.isFixed || viewers.has(o.value)).length;
  const editing = options.filter((o) => o.isFixed || editors.has(o.value)).length;

  const save = async () => {
    setSaving(true);
    try {
      const res = await saveKpiDepartmentAccess(department._id, { viewerIds: [...viewers], editorIds: [...editors] });
      toast.success(res?.data?.message || "Saved");
      onSaved?.();
      toggle();
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const formatOptionLabel = (o, { context, selectValue }) =>
    context === "menu" ? (
      <div className="kpi-access__opt">
        <input type="checkbox" readOnly tabIndex={-1} checked={o.isFixed || (selectValue || []).some((v) => v.value === o.value)} disabled={o.isFixed} aria-hidden="true" />
        <span className="kpi-access__opt-text">
          <strong>{o.label}</strong>
          {o.meta && <span className="text-muted small">{o.meta}</span>}
        </span>
      </div>
    ) : (
      o.label
    );

  const field = (id, Icon, title, hint, set, onChange, count, testid) => (
    <div className="kpi-access__box h-100" data-testid={`${testid}-box`}>
      <div className="kpi-access__box-head">
        <span className="kpi-access__box-icon"><Icon size={16} /></span>
        <label htmlFor={id} className="fw-semibold mb-0">{title}</label>
        <span className="kpi-access__count ms-auto" data-testid={`${testid}-count`}>{count} of {options.length} IDs</span>
      </div>
      <div className="small text-muted mb-2">{hint}</div>
      <Select
        inputId={id}
        isMulti
        isClearable={false}
        closeMenuOnSelect={false}
        hideSelectedOptions={false}
        classNamePrefix="select"
        options={options}
        isOptionDisabled={(o) => o.isFixed}
        value={valueOf(set)}
        onChange={onChange}
        formatOptionLabel={formatOptionLabel}
        isLoading={busy}
        isDisabled={busy || saving}
        placeholder="Select IDs…"
        noOptionsMessage={() => "No ID found"}
        menuPortalTarget={typeof document !== "undefined" ? document.body : null}
        styles={selectStyles}
        getOptionValue={(o) => o.value}
        filterOption={(o, q) => `${o.data.label} ${o.data.meta}`.toLowerCase().includes(q.toLowerCase())}
      />
    </div>
  );

  return (
    <Modal isOpen={isOpen} toggle={toggle} centered scrollable size="lg" data-testid="kpi-access-modal">
      <ModalHeader toggle={toggle}>KPI access · {department?.departmentName}</ModalHeader>
      <ModalBody>
        <p className="small text-muted mb-3">
          Every ID in the company is listed — new IDs show up here by themselves. This setting is for the department: whoever changes it, it changes for everyone. IDs that already have access (Super Admin, Full access, or Employee record in {department?.departmentName}) are ticked and greyed.
        </p>
        <div className="row g-3">
          <div className="col-12 col-md-6">
            {field("kpi-access-see", Eye, "View", "Can open this department's KPI. Can't change it.", viewers, onViewers, seeing, "kpi-access-see")}
          </div>
          <div className="col-12 col-md-6">
            {field("kpi-access-edit", PencilLine, "Edit", "Can add and change objectives and type monthly figures. Edit includes View.", editors, onEditors, editing, "kpi-access-edit")}
          </div>
        </div>
      </ModalBody>
      <ModalFooter>
        <button type="button" className="btn btn-light" onClick={toggle} disabled={saving}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving || busy} data-testid="kpi-access-save">{saving ? "Saving…" : "Save"}</button>
      </ModalFooter>
    </Modal>
  );
};

export default KpiAccessModal;
