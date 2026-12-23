import React, { useState } from "react";
import Select, { components } from "react-select";
import { Input, Label, Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { Plus, Trash2 } from "lucide-react";
import { useAlert } from "../../context/AlertContext";
import { useSetupNumbers } from "../../hooks/useSetupNumbers";
import { addSetupNumber, removeSetupNumber } from "../../api/setupNumbers.api";

/**
 * components/Production/SetupNoSelect.jsx
 * ─────────────────────────────────────────
 * The Setup No. box of the PRESS, RIVET and SPM forms (`sheet` = "press",
 * "rivet", "spm"; `processName` names it in the Add window). Opening it shows
 * every number on that process's list (its own list, one for every login —
 * server/utils/setupNumbers.js) and, at the foot of the list, two buttons:
 *   + Add new        — type a number; it joins the list and is picked here.
 *   Remove existing  — each number with its own Remove button. Entries already
 *                      saved with a removed number keep it.
 * A number this entry has that is no longer on the list still shows in the box.
 */

const SETUP_NO_MAX = 40;

const serverMessage = (err, fallback) => err?.response?.data?.message || fallback;

// The list, then the two buttons — outside the scrolling part, so they stay in
// view at the foot of a long list.
const MenuList = (props) => {
  const { onAddNew, onRemoveExisting, canRemove } = props.selectProps;
  return (
    <>
      <components.MenuList {...props}>{props.children}</components.MenuList>
      <div className="setup-no-actions">
        <button type="button" className="btn btn-sm btn-outline-primary" onClick={onAddNew} data-testid="setup-no-add">
          <Plus size={14} /> Add new
        </button>
        <button type="button" className="btn btn-sm btn-outline-danger" onClick={onRemoveExisting} disabled={!canRemove} data-testid="setup-no-remove">
          <Trash2 size={14} /> Remove existing
        </button>
      </div>
    </>
  );
};

const SetupNoSelect = ({ sheet, processName, value, onChange, invalid, id }) => {
  const toast = useAlert();
  const { list, isLoading, setList } = useSetupNumbers(sheet);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mode, setMode] = useState(null); // "add" | "remove" | null
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(""); // the number being added / removed

  const options = list.map((s) => ({ value: s, label: s }));
  const selected = value ? { value, label: value } : null;

  const open = (m) => {
    setMenuOpen(false);
    setTyped("");
    setProblem("");
    setMode(m);
  };
  const close = () => {
    if (!busy) setMode(null);
  };

  const add = async () => {
    const v = typed.replace(/\s+/g, " ").trim();
    if (!v) {
      setProblem("Type the setup no. to add");
      return;
    }
    if (list.some((s) => s.toLowerCase() === v.toLowerCase())) {
      setProblem(`Setup No. ${v} is already in the list`);
      return;
    }
    setBusy(v);
    setProblem("");
    try {
      const { data } = await addSetupNumber(sheet, v);
      setList(data.data || []);
      onChange(data.value || v);
      toast.success(data.message || `Setup No. ${v} added`);
      setMode(null);
    } catch (err) {
      setProblem(serverMessage(err, "Couldn't add it. Please try again."));
    } finally {
      setBusy("");
    }
  };

  const remove = async (s) => {
    setBusy(s);
    setProblem("");
    try {
      const { data } = await removeSetupNumber(sheet, s);
      setList(data.data || []);
      if (value === s) onChange("");
      toast.success(`Setup No. ${s} removed`);
    } catch (err) {
      setProblem(serverMessage(err, "Couldn't remove it. Please try again."));
    } finally {
      setBusy("");
    }
  };

  // Enter adds — without the PRESS form behind this box seeing the key (React
  // passes events up through the popup to the form it opened from).
  const onKeyDown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    if (!busy) add();
  };

  return (
    <>
      <Select
        classNamePrefix="select"
        inputId={id}
        aria-label="Setup No."
        options={options}
        value={selected}
        onChange={(picked) => onChange(picked ? picked.value : "")}
        isClearable
        isSearchable={false}
        isLoading={isLoading}
        placeholder="Select setup no."
        noOptionsMessage={() => "No setup numbers yet — add one below"}
        components={{ MenuList }}
        menuIsOpen={menuOpen}
        onMenuOpen={() => setMenuOpen(true)}
        onMenuClose={() => setMenuOpen(false)}
        onAddNew={() => open("add")}
        onRemoveExisting={() => open("remove")}
        canRemove={list.length > 0}
        menuPlacement="auto"
        // Same layer and height as the Part Name list (SearchablePartSelect.jsx).
        menuPortalTarget={typeof document !== "undefined" ? document.body : null}
        menuPosition="fixed"
        maxMenuHeight={Math.min(240, Math.round((typeof window !== "undefined" ? window.visualViewport?.height || window.innerHeight : 700) * 0.35))}
        styles={{
          menuPortal: (base) => ({ ...base, zIndex: 2000 }),
          control: (base) => (invalid ? { ...base, borderColor: "#dc3545" } : base),
          option: (base) => ({ ...base, padding: "8px 12px" }),
        }}
      />

      <Modal isOpen={mode === "add"} toggle={close} centered autoFocus={false} zIndex={2100}>
        <ModalHeader toggle={close}>Add a Setup No.</ModalHeader>
        <ModalBody>
          <Label htmlFor="setup-no-new" className="form-label">
            New setup no.
          </Label>
          <Input
            id="setup-no-new"
            data-testid="setup-no-input"
            autoFocus
            value={typed}
            maxLength={SETUP_NO_MAX}
            placeholder="e.g. 6"
            invalid={!!problem}
            onChange={(e) => {
              setTyped(e.target.value);
              setProblem("");
            }}
            onKeyDown={onKeyDown}
          />
          {problem && <p className="text-danger small mb-0 mt-1">{problem}</p>}
          <p className="text-muted small mb-0 mt-2">
            It joins the list for every {processName} entry and is picked for this one.
            {list.length > 0 && ` In the list now: ${list.join(", ")}.`}
          </p>
        </ModalBody>
        <ModalFooter>
          <button type="button" className="btn btn-light" onClick={close} disabled={!!busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary d-inline-flex align-items-center gap-1" onClick={add} disabled={!!busy} data-testid="setup-no-add-save">
            <Plus size={16} /> {busy ? "Adding…" : "Add"}
          </button>
        </ModalFooter>
      </Modal>

      <Modal isOpen={mode === "remove"} toggle={close} centered scrollable zIndex={2100}>
        <ModalHeader toggle={close}>Remove a Setup No.</ModalHeader>
        <ModalBody>
          <p className="text-muted small">Removing a number stops it being offered for new entries. Entries already saved with it keep it.</p>
          {problem && <p className="text-danger small">{problem}</p>}
          {list.length === 0 ? (
            <p className="text-muted mb-0">The list is empty. Use &quot;+ Add new&quot; to add a setup no.</p>
          ) : (
            <div className="setup-no-remove-list">
              {list.map((s) => (
                <div key={s} className="setup-no-remove-row">
                  <span className="fw-semibold">{s}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger d-inline-flex align-items-center gap-1"
                    onClick={() => remove(s)}
                    disabled={!!busy}
                    aria-label={`Remove setup no. ${s}`}
                    data-testid={`setup-no-remove-${s}`}
                  >
                    <Trash2 size={14} /> {busy === s ? "Removing…" : "Remove"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="btn btn-primary" onClick={close} disabled={!!busy}>
            Done
          </button>
        </ModalFooter>
      </Modal>
    </>
  );
};

export default SetupNoSelect;
