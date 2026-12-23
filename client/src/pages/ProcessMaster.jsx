import React, { useState, useEffect, useContext, useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { ExternalLink, Pencil, Trash2 } from "lucide-react";
import { Card, CardBody, CardHeader, Col, Container, Modal, ModalBody, ModalFooter, ModalHeader, Label, Input, Row } from "reactstrap";
import DataTable from "react-data-table-component";
import Select from "react-select";
import DeleteModal from "../Components/Common/DeleteModal";
import FormsHeader from "../Components/Common/FormsModalHeader";
import FormsFooter from "../Components/Common/FormAddFooter";
import FormUpdateFooter from "../Components/Common/FormUpdateFooter";
import WidgetPicker from "../Components/ProcessDashboard/WidgetPicker";
import "../Components/ProcessDashboard/processDashboard.css";
import { useAlert } from "../context/AlertContext";
import { MenuContext } from "../context/MenuContext";
import { useMachines, useInvalidateMachines } from "../hooks/useMachines";
import { useInvalidateProcesses, useProcesses } from "../hooks/useProcesses";
import { createProcess, deleteProcess, getProcessById, updateProcess, searchProcesses, getShiftAccess, setShiftAccess } from "../api/processes.api";
import { getAllMenus, getAllMenuGroups } from "../api/menus.api";
import { CHARTS_BY_KEY, DEFAULT_CHARTS, DEFAULT_STATS, STATS_BY_KEY, resolveWidgets } from "../utils/processDashboard";
import { toRolePath } from "../utils/roleUrl";
import NumberInput from "../Components/Production/NumberInput";
import { LOCKED_SHIFT_HOURS } from "../utils/plannedShift";
import { guardEscape } from "../utils/modalEscape";
import { MASTER_PER_PAGE, MasterPager, useLockedCard } from "../Components/Common/MasterTable";
import useDragScroll from "../Components/Kpi/useDragScroll";

// The fewest Operator Planned Shift hours the server accepts (models/Process.js).
const MIN_SHIFT_HOURS = 0.25;

// "Role: Supervisor, Asha" — a process's OEE review approvers (reviewApproverNames from the server).
export const approverText = (row) => {
  const n = row?.reviewApproverNames || {};
  return [...(n.roles || []).map((r) => `Role: ${r}`), ...(n.operators || [])].join(", ");
};

/**
 * Production > Processes.
 *
 * A process (VMC, PRESS, TRAUB M/C…) is what the Production Dashboard is
 * organised around. Here each one gets its machines, and the KPI tiles and
 * graphs its own dashboard shows — picked from a gallery with an example of
 * each. Processes are listed in the order they were created; there is no
 * sequence.
 */
const initialState = {
  processName: "",
  description: "",
  machineIds: [],
  stats: DEFAULT_STATS,
  charts: DEFAULT_CHARTS,
  // Which existing sidebar page this process's own data entry happens on —
  // that page's own menuUrl (e.g. "/hqepl/production/cnc-data-entry"), or ""
  // for not linked yet. `dataEntryMenuLabel` is that page's display name,
  // kept alongside purely so a non-admin (who can't fetch the menu list —
  // see the isAdmin-gated effect below) can still see what it's linked to,
  // read-only.
  dataEntryMenu: "",
  dataEntryMenuLabel: "",
  // Operator Planned Shift for every entry on this process's machines — locked
  // at 12 h by default; unlocked, the hours set here. Admin / Super Admin only.
  plannedShiftLocked: true,
  plannedShiftHours: LOCKED_SHIFT_HOURS,
  // While locked: may an entry still carry hours typed by hand (the entry
  // form's "manual shift" tick)? Such entries always go to OEE Review.
  manualShiftAllowed: false,
  // Who approves this process's OEE reviews: operators by id, and whole roles.
  reviewApproverIds: [],
  reviewApproverRoleIds: [],
  isActive: true,
};

const ProcessMaster = () => {
  const toast = useAlert();
  const { currentPagePermissions = { read: true, write: true, edit: true, delete: true }, isAdmin } = useContext(MenuContext) || {};
  // Admin / Super Admin — the only ones who may change the Operator Planned Shift.
  // Who may lock / unlock the Planned Shift: the Super Admin picks them (list below).
  const [shiftAccess, setShiftAccessState] = useState({ canChange: false, isSuperAdmin: false, canSetApprovers: false, configured: true, operators: [], roles: [], selected: [], selectedRoles: [] });
  // The saved approvers by name — what a non-admin (who can't list people) sees.
  const [approverNames, setApproverNames] = useState({ operators: [], roles: [] });
  const [shiftPick, setShiftPick] = useState([]);
  const [savingAccess, setSavingAccess] = useState(false);
  const canSetShift = shiftAccess.canChange;
  const shiftAccessOptions = useMemo(
    () => [
      { label: "Roles — everyone with the role", options: shiftAccess.roles.map((r) => ({ value: `role:${r._id}`, label: r.name })) },
      { label: "People", options: shiftAccess.operators.map((o) => ({ value: `op:${o._id}`, label: o.username ? `${o.name} (${o.username})` : o.name })) },
    ],
    [shiftAccess.roles, shiftAccess.operators],
  );
  const loadShiftAccess = () =>
    getShiftAccess()
      .then((res) => {
        const d = res?.data?.data || {};
        setShiftAccessState({ canChange: !!d.canChange, isSuperAdmin: !!d.isSuperAdmin, canSetApprovers: !!d.canSetApprovers, configured: d.configured !== false, operators: d.operators || [], roles: d.roles || [], selected: d.selected || [], selectedRoles: d.selectedRoles || [] });
        setShiftPick([...(d.selectedRoles || []).map((id) => `role:${id}`), ...(d.selected || []).map((id) => `op:${id}`)]);
      })
      .catch(() => {});
  useEffect(() => { loadShiftAccess(); }, []);
  const saveShiftAccess = async () => {
    setSavingAccess(true);
    try {
      await setShiftAccess(
        shiftPick.filter((k) => k.startsWith("op:")).map((k) => k.slice(3)),
        shiftPick.filter((k) => k.startsWith("role:")).map((k) => k.slice(5)),
      );
      toast.success("Access saved");
      await loadShiftAccess();
    } catch (ex) {
      toast.error(ex?.response?.data?.message || "Could not save access");
    } finally {
      setSavingAccess(false);
    }
  };
  const { roleSlug } = useParams();

  const [values, setValues] = useState(initialState);
  const [formErrors, setFormErrors] = useState({});
  const [isSubmit, setIsSubmit] = useState(false);
  const [filter, setFilter] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleteLoading, setIsDeleteLoading] = useState(false);

  const [processes, setProcesses] = useState([]);
  const { data: machines = [] } = useMachines();
  const invalidateMachines = useInvalidateMachines();
  const invalidateProcesses = useInvalidateProcesses();
  // Every active process — not `processes` above, which is only this table's own
  // rows (searched, filtered, paged), so it can't say whether a machine's process
  // exists.
  const { data: activeProcesses = [] } = useProcesses();
  const [query, setQuery] = useState("");

  // Every page a process could point its Data Entry Page at, for that
  // picker — a process links to one, not the other way round, so this list
  // is the same regardless of which process is being edited. A "page" here
  // is either a MenuMaster item (sits under some sidebar group) or a
  // MenuGroupMaster top-level link (like "CNC Data Entry" itself) — both are
  // real, navigable pages, so both are offered, keyed by their own menuUrl
  // rather than a Mongo _id (see the doc comment on Process.dataEntryMenu
  // for why). GET /menus and /menu-groups are Super Admin-only server-side
  // (menu structure is a Super Admin capability, same as the dashboard KPI
  // picker below), so this is skipped entirely for anyone else — calling it
  // unconditionally 403'd for every non-admin who opened this page.
  const [menus, setMenus] = useState([]);
  const [menuGroups, setMenuGroups] = useState([]);
  useEffect(() => {
    if (!isAdmin) return;
    getAllMenus()
      .then((res) => setMenus((res?.data?.data || []).filter((m) => m.isActive && m.menuUrl)))
      .catch(() => setMenus([]));
    getAllMenuGroups()
      .then((res) => setMenuGroups((res?.data?.data || []).filter((g) => g.isActive && g.isLink && g.menuUrl)))
      .catch(() => setMenuGroups([]));
  }, [isAdmin]);
  // Only data entry pages (their menuUrl says "data-entry") are offered — not
  // Home, Support, Menu Master and the like — plus whatever page this process
  // is already linked to, so editing it never silently unlinks it.
  const menuOptions = useMemo(() => {
    const pages = [
      ...menuGroups.map((g) => ({ value: g.menuUrl, label: g.menuGroupName })),
      ...menus.map((m) => ({ value: m.menuUrl, label: m.menuName })),
    ];
    const options = pages.filter((o) => o.value.includes("data-entry") || o.value === values.dataEntryMenu);
    if (values.dataEntryMenu && !options.some((o) => o.value === values.dataEntryMenu)) {
      options.push({ value: values.dataEntryMenu, label: values.dataEntryMenuLabel || values.dataEntryMenu });
    }
    return options;
  }, [menus, menuGroups, values.dataEntryMenu, values.dataEntryMenuLabel]);

  const [_id, set_Id] = useState("");
  const [remove_id, setRemove_id] = useState("");

  // null = closed, "add" or "edit"
  const [modalMode, setModalMode] = useState(null);
  const [modal_delete, setmodal_delete] = useState(false);

  const [loading, setLoading] = useState(false);
  const [totalRows, setTotalRows] = useState(0);
  const [pageNo, setPageNo] = useState(1);
  const [column, setcolumn] = useState();
  const [sortDirection, setsortDirection] = useState();
  const perPage = MASTER_PER_PAGE;
  const cardRef = useLockedCard();
  // Hand cursor on the table: press and drag to move it left / right.
  useDragScroll(".process-master-page");

  const closeModal = () => {
    setModalMode(null);
    setValues(initialState);
    setIsSubmit(false);
    setFormErrors({});
  };

  const openAdd = () => {
    setValues(initialState);
    setApproverNames({ operators: [], roles: [] });
    setIsSubmit(false);
    setFormErrors({});
    setModalMode("add");
  };

  const openEdit = (id) => {
    set_Id(id);
    setIsSubmit(false);
    setFormErrors({});
    setModalMode("edit");
    setIsLoading(true);
    getProcessById(id)
      .then((res) => {
        const p = res.data.data;
        setValues({
          processName: p.processName,
          description: p.description || "",
          machineIds: (p.machines || []).map((m) => m._id),
          stats: resolveWidgets(p.stats, STATS_BY_KEY, DEFAULT_STATS).map((w) => w.key),
          charts: resolveWidgets(p.charts, CHARTS_BY_KEY, DEFAULT_CHARTS).map((w) => w.key),
          dataEntryMenu: p.dataEntryMenu || "",
          dataEntryMenuLabel: p.dataEntryMenuLabel || "",
          plannedShiftLocked: p.plannedShiftLocked !== false,
          plannedShiftHours: p.plannedShiftHours ?? LOCKED_SHIFT_HOURS,
          manualShiftAllowed: p.manualShiftAllowed === true,
          reviewApproverIds: (p.reviewApprovers?.operators || []).map(String),
          reviewApproverRoleIds: (p.reviewApprovers?.roles || []).map(String),
          isActive: p.isActive,
        });
        setApproverNames({ operators: p.reviewApproverNames?.operators || [], roles: p.reviewApproverNames?.roles || [] });
      })
      .catch(() => toast.error("Failed to fetch process details"))
      .finally(() => setIsLoading(false));
  };

  const tog_delete = (id) => {
    setmodal_delete(!modal_delete);
    setRemove_id(id);
  };

  const handleChange = (e) => setValues({ ...values, [e.target.name]: e.target.value });

  const validate = (v) => {
    const errors = {};
    if (!v.processName.trim()) errors.processName = "Process name is required!";
    else if (v.processName.length > 40) errors.processName = "Process name must not exceed 40 characters";
    if (v.description && v.description.length > 200) errors.description = "Description must not exceed 200 characters";
    // Compulsory — but only someone who can pick is held to it; anyone else
    // doesn't send the list, and the process keeps what it has.
    if (shiftAccess.canSetApprovers && !(v.reviewApproverIds || []).length && !(v.reviewApproverRoleIds || []).length) {
      errors.reviewApprovers = "Pick at least one OEE Review approver / higher authority";
    }
    if (v.plannedShiftLocked) {
      const h = Number(v.plannedShiftHours);
      if (v.plannedShiftHours === "" || !Number.isFinite(h) || h < MIN_SHIFT_HOURS || h > 24) {
        errors.plannedShiftHours = `Shift hours must be at least ${MIN_SHIFT_HOURS} and at most 24`;
      }
    }
    return errors;
  };

  // Once Save has been pressed, the messages follow the form as it is fixed.
  useEffect(() => {
    if (isSubmit) setFormErrors(validate(values));
  }, [values, isSubmit]);

  const payload = () => ({
    ...values,
    // Only someone who can pick the approvers sends them (the server rejects an empty list).
    ...(shiftAccess.canSetApprovers ? {} : { reviewApproverIds: undefined, reviewApproverRoleIds: undefined }),
    processName: values.processName.trim(),
    plannedShiftLocked: values.plannedShiftLocked !== false,
    plannedShiftHours: values.plannedShiftHours === "" ? LOCKED_SHIFT_HOURS : Number(values.plannedShiftHours),
    manualShiftAllowed: values.manualShiftAllowed === true,
  });

  const handleSave = (e) => {
    e.preventDefault();
    const errors = validate(values);
    setFormErrors(errors);
    setIsSubmit(true);
    if (Object.keys(errors).length) return;

    setIsLoading(true);
    const request = modalMode === "add" ? createProcess(payload()) : updateProcess(_id, payload());
    request
      .then(() => {
        toast.success(modalMode === "add" ? "Process Added Successfully!" : "Process Updated Successfully!");
        closeModal();
        fetchProcesses();
        invalidateProcesses();
        invalidateMachines();
      })
      .catch((err) => toast.error(err?.response?.data?.message || "Failed to save process. Please try again."))
      .finally(() => setIsLoading(false));
  };

  const handleDelete = (e) => {
    e.preventDefault();
    setIsDeleteLoading(true);
    deleteProcess(remove_id)
      .then((res) => {
        toast.success(res?.data?.message || "Process Removed Successfully!");
        fetchProcesses();
        invalidateProcesses();
        invalidateMachines();
      })
      .catch(() => toast.error("Failed to delete process. Please try again."))
      .finally(() => {
        setmodal_delete(false);
        setIsDeleteLoading(false);
      });
  };

  useEffect(() => {
    const timeout = setTimeout(() => fetchProcesses(), 500);
    return () => clearTimeout(timeout);
  }, [pageNo, column, sortDirection, query, filter]);

  const fetchProcesses = async () => {
    setLoading(true);
    try {
      const response = await searchProcesses({
        skip: Math.max(0, (pageNo - 1) * perPage),
        per_page: perPage,
        sorton: column,
        sortdir: sortDirection,
        match: query,
        // "Active only" off lists every process, active or not.
        ...(filter ? { isActive: true } : {}),
      });
      const res = response.data.data[0];
      setTotalRows(res?.count || 0);
      setProcesses(res?.data || []);
    } catch (error) {
      console.error("Error fetching processes:", error);
      setProcesses([]);
    } finally {
      setLoading(false);
    }
  };

  // A machine lives in one process, so the picker lists only machines that are
  // free (in no process) or already in THIS one — a machine that belongs to another
  // process isn't offered here; take it out of that process first. One whose
  // process has since been deactivated counts as free, since no dashboard shows it.
  // (`_id` is only this process's while editing — Add leaves the last one behind.)
  const machineOptions = useMemo(() => {
    const here = modalMode === "edit" ? String(_id) : "";
    const activeIds = new Set(activeProcesses.map((p) => String(p._id)));
    return machines
      .filter((m) => !m.process || String(m.process) === here || !activeIds.has(String(m.process)))
      .map((m) => ({ value: m._id, label: m.machineName }));
  }, [machines, activeProcesses, _id, modalMode]);

  const col = [
    // Numbered on from the previous page rather than starting at 1 again.
    { name: "Sr No", selector: (row, index) => (pageNo - 1) * perPage + index + 1, maxWidth: "20px" },
    { name: "Process", selector: (row) => row.processName, sortable: true, sortField: "processName", minWidth: "140px", wrap: true },
    {
      name: "Machines",
      cell: (row) =>
        row.machines?.length ? (
          <span className="d-flex flex-wrap gap-1 py-1">
            {row.machines.map((m) => (
              m.isActive === false ? (
                // A deactivated machine stays in the process but is not on the dashboard or in its machine count.
                <span key={m._id} className="badge bg-light border fw-normal text-decoration-line-through machine-inactive" title="Inactive - not counted on the dashboard">
                  {m.machineName} <span className="text-decoration-none d-inline-block fst-italic">(inactive)</span>
                </span>
              ) : (
                <span key={m._id} className="badge bg-light text-body border fw-semibold">{m.machineName}</span>
              )
            ))}
          </span>
        ) : (
          <span className="text-muted">None assigned</span>
        ),
      minWidth: "220px",
      grow: 2,
    },
    // Dashboard customization and the Data Entry Page link are Super
    // Admin-only capabilities (see the isAdmin-gated Select above) — a
    // non-admin can't act on either from here, so these columns are just
    // noise for them.
    ...(isAdmin
      ? [
          {
            name: "Dashboard",
            selector: (row) =>
              `${resolveWidgets(row.stats, STATS_BY_KEY, DEFAULT_STATS).length} KPI tiles · ${resolveWidgets(row.charts, CHARTS_BY_KEY, DEFAULT_CHARTS).length} graphs`,
            minWidth: "150px",
            wrap: true,
          },
          {
            name: "Data Entry Page",
            cell: (row) =>
              row.dataEntryMenu ? (
                <Link
                  to={toRolePath(row.dataEntryMenu, roleSlug)}
                  className="d-inline-flex align-items-center gap-1 text-decoration-none"
                  title={`Open ${row.dataEntryMenuLabel}`}
                >
                  {row.dataEntryMenuLabel} <ExternalLink size={13} />
                </Link>
              ) : (
                <span className="text-muted">Not linked</span>
              ),
            minWidth: "160px",
            wrap: true,
          },
        ]
      : []),
    {
      name: "OEE Review approver",
      selector: (row) => approverText(row),
      cell: (row) => {
        const t = approverText(row);
        return t ? <span>{t}</span> : <span className="text-warning-emphasis fw-semibold">Not picked yet</span>;
      },
      minWidth: "180px",
      wrap: true,
    },
    {
      name: "Planned Shift",
      selector: (row) => (row.plannedShiftLocked === false ? "Unlocked · manual" : `Locked · ${row.plannedShiftHours ?? LOCKED_SHIFT_HOURS} hr${row.manualShiftAllowed ? " · manual allowed" : ""}`),
      minWidth: "140px",
      wrap: true,
    },
    { name: "Status", selector: (row) => (row.isActive ? "Active" : "Inactive"), maxWidth: "110px" },
    {
      name: "Action",
      cell: (row) => (
        <div className="d-flex gap-2">
          {currentPagePermissions.edit && (
            <button className="btn btn-sm btn-soft-success btn-icon fs-14" title="Edit" onClick={() => openEdit(row._id)}>
              <Pencil size={16} className="text-success" />
            </button>
          )}
          {currentPagePermissions.delete && (
            <button className="btn btn-sm btn-soft-danger btn-icon fs-14" title="Remove" onClick={() => tog_delete(row._id)}>
              <Trash2 size={16} className="text-danger" />
            </button>
          )}
        </div>
      ),
      minWidth: "120px",
    },
  ];

  document.title = `Process Master | ${window.localStorage.getItem("companyName") || import.meta.env.VITE_APP_NAME}`;

  return (
    <React.Fragment>
      <div className="page-content process-master-page">
        <Container fluid>
          <Row>
            <Col lg={12}>
              <Card innerRef={cardRef} className="master-locked">
                <CardHeader>
                  <FormsHeader
                    formName="Process"
                    filter={filter}
                    handleFilter={(e) => {
                      setPageNo(1);
                      setFilter(e.target.checked);
                    }}
                    tog_list={openAdd}
                    setQuery={setQuery}
                    showAddButton={currentPagePermissions.create}
                  />
                </CardHeader>
                <CardBody>
                  <div className="table-responsive table-card mt-1 mb-1 text-right">
                    <DataTable
                      columns={col}
                      data={processes}
                      progressPending={loading}
                      sortServer
                      onSort={(c, dir) => {
                        setcolumn(c.sortField);
                        setsortDirection(dir);
                      }}
                      fixedHeader
                      fixedHeaderScrollHeight="100%"
                    />
                  </div>
                </CardBody>
                <MasterPager pageNo={pageNo} totalRows={totalRows} onPage={setPageNo} noun="processes" />
              </Card>
            </Col>
          </Row>
        </Container>
      </div>

      {/* guardEscape: Escape that only closes the machine / page picker's open
          list leaves the form open. */}
      <Modal isOpen={modalMode !== null} toggle={guardEscape(closeModal)} centered size="xl" scrollable backdrop="static">
        <ModalHeader className="p-3 border-bottom" toggle={closeModal}>
          {modalMode === "edit" ? "Update Process" : "Add Process"}
        </ModalHeader>
        <ModalBody>
          <form noValidate onSubmit={handleSave}>
            <div className="form-floating mb-3">
              <Input type="text" name="processName" value={values.processName} onChange={handleChange} placeholder=" " maxLength={40} />
              <Label>
                Process Name <span className="text-danger">*</span>
              </Label>
              {isSubmit && <p className="text-danger">{formErrors.processName}</p>}
            </div>
            <div className="form-floating mb-3">
              <Input type="text" name="description" value={values.description} onChange={handleChange} placeholder=" " maxLength={200} />
              <Label>Description</Label>
              {isSubmit && <p className="text-danger">{formErrors.description}</p>}
            </div>
            <div className="mb-3">
              <Label className="mb-1">Machines in this process</Label>
              <Select
                isMulti
                classNamePrefix="select"
                options={machineOptions}
                value={machineOptions.filter((o) => values.machineIds.includes(o.value))}
                onChange={(picked) => setValues({ ...values, machineIds: (picked || []).map((o) => o.value) })}
                placeholder="Select machines…"
                noOptionsMessage={() =>
                  machines.length ? "No free machines — the rest are already in a process" : "No machines — add them in Production › Machines"
                }
                closeMenuOnSelect={false}
              />
              <div className="text-muted small mt-1">
                Entries made on these machines are what this process's dashboard shows. A machine already in another process isn't listed — take it out of that process first.
              </div>
            </div>

            <div className="mb-3">
              <Label className="mb-1">Data Entry Page</Label>
              {isAdmin ? (
                <Select
                  classNamePrefix="select"
                  isClearable
                  options={menuOptions}
                  value={menuOptions.find((o) => o.value === values.dataEntryMenu) || null}
                  onChange={(picked) =>
                    setValues({ ...values, dataEntryMenu: picked?.value || "", dataEntryMenuLabel: picked?.label || "" })
                  }
                  placeholder="Not linked to a page"
                  noOptionsMessage={() => "No pages — add one in Operator Management › Menus"}
                />
              ) : (
                // Picking a page means browsing the full menu list, which is
                // a Super Admin-only capability server-side — a non-admin
                // just sees what's already linked, unchangeable here.
                <Input type="text" value={values.dataEntryMenuLabel || "Not linked to a page"} disabled />
              )}
              <div className="text-muted small mt-1">
                The existing sidebar page where this process's own entries get typed in — that page then scopes
                itself to this process's machines instead of offering every process's.
              </div>
            </div>

            <div className="mb-3" data-testid="review-approvers">
              <Label className="mb-1">
                OEE Review approver / higher authority <span className="text-danger">*</span>
              </Label>
              {shiftAccess.canSetApprovers ? (
                <Select
                  isMulti
                  classNamePrefix="select"
                  options={shiftAccessOptions}
                  value={shiftAccessOptions
                    .flatMap((g) => g.options)
                    .filter((o) => (o.value.startsWith("op:") ? values.reviewApproverIds.includes(o.value.slice(3)) : values.reviewApproverRoleIds.includes(o.value.slice(5))))}
                  onChange={(picked) =>
                    setValues({
                      ...values,
                      reviewApproverIds: (picked || []).filter((o) => o.value.startsWith("op:")).map((o) => o.value.slice(3)),
                      reviewApproverRoleIds: (picked || []).filter((o) => o.value.startsWith("role:")).map((o) => o.value.slice(5)),
                    })
                  }
                  placeholder="Select roles or people…"
                  noOptionsMessage={() => "Nothing to pick"}
                  closeMenuOnSelect={false}
                />
              ) : (
                <Input
                  type="text"
                  disabled
                  value={[...approverNames.roles.map((r) => `Role: ${r}`), ...approverNames.operators].join(", ") || "Super Admin and Full access users only"}
                />
              )}
              {formErrors.reviewApprovers && <div className="text-danger small mt-1">{formErrors.reviewApprovers}</div>}
              <div className="text-muted small mt-1">
                Compulsory. Every entry of this process that goes to OEE Review (Availability, Performance, Quality or an OEE figure above 100%, or at
                50% and under) — whoever fills it in — goes to the people picked here: they see it on their OEE Review page, get the "review
                needed" notification, and approve or reject it. The page opens for them on its own, with no Manage Role tick needed. Super Admin
                and Full access users review every process anyway.
                {!shiftAccess.canSetApprovers && " Only a Full access user or Super Admin can change this."}
              </div>
            </div>

            {/* Same gate as the live dashboard's own Customize button (see
                ProcessDashboard.jsx) — dashboard layout is a Super Admin
                call, not something every process editor should be able to
                rearrange. A non-admin still creates/edits everything else on
                this form; they just get whatever stats/charts the process
                already has (or the defaults, until an admin sets it). */}
            <div className="mb-3 border rounded p-2">
              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-1">
                <Label className="mb-0 fw-semibold">Operator Planned Shift</Label>
                {canSetShift ? (
                  <div className="form-check form-switch mb-0">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      role="switch"
                      id="planned-shift-lock"
                      checked={values.plannedShiftLocked}
                      onChange={(e) => setValues({ ...values, plannedShiftLocked: e.target.checked })}
                    />
                    <label className="form-check-label small" htmlFor="planned-shift-lock">
                      {values.plannedShiftLocked ? "Locked" : "Unlocked"}
                    </label>
                  </div>
                ) : (
                  <span className="badge bg-secondary-subtle text-secondary-emphasis">
                    {values.plannedShiftLocked ? `Locked · ${values.plannedShiftHours} hr` : "Unlocked · typed on each entry"}
                  </span>
                )}
              </div>
              {values.plannedShiftLocked && canSetShift && (
                <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                  <span className="small fw-semibold">Shift hours</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={MIN_SHIFT_HOURS}
                    max="24"
                    step="0.25"
                    className="form-control form-control-sm"
                    style={{ width: 96 }}
                    aria-label="Locked shift hours"
                    onWheel={(e) => e.currentTarget.blur()}
                    value={values.plannedShiftHours}
                    onChange={(e) => setValues({ ...values, plannedShiftHours: e.target.value })}
                  />
                  <span className="small text-muted">hr</span>
                  {[8, 12, 24].map((h) => (
                    <button key={h} type="button" className={`btn btn-sm ${Number(values.plannedShiftHours) === h ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => setValues({ ...values, plannedShiftHours: h })}>
                      {h}
                    </button>
                  ))}
                </div>
              )}
              {formErrors.plannedShiftHours && <div className="text-danger small mb-2">{formErrors.plannedShiftHours}</div>}
              <div className="text-muted small mb-2">
                Planned Operator Shift for this process's machines. Locked: the
                hours below, fixed on every entry. Unlocked: the hours are typed by hand on each data entry. Entries already saved keep their own value.
                {!canSetShift && " You have not been given access to change this. Ask the Super Admin."}
              </div>
              {shiftAccess.isSuperAdmin && (
                <div className="border-top pt-2">
                  <Label className="mb-1 small fw-semibold">Who can lock / unlock the Planned Shift</Label>
                  <Select
                    isMulti
                    classNamePrefix="select"
                    options={shiftAccessOptions}
                    value={shiftAccessOptions.flatMap((g) => g.options).filter((o) => shiftPick.includes(o.value))}
                    onChange={(picked) => setShiftPick((picked || []).map((o) => o.value))}
                    placeholder="Select roles or people…"
                    noOptionsMessage={() => "Nothing to pick"}
                    closeMenuOnSelect={false}
                  />
                  <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
                    <button type="button" className="btn btn-sm btn-primary" onClick={saveShiftAccess} disabled={savingAccess}>
                      {savingAccess ? "Saving…" : "Save access"}
                    </button>
                    <span className="text-muted small">
                      Every role and every active operator is listed, and new ones appear automatically. The Super Admin can always do this. {shiftAccess.configured === false ? "Until you save, Full access users can too." : "Applies to all processes."}
                    </span>
                  </div>
                </div>
              )}
              {/* Manual Operator Shift: even while locked, this process's data
                  entry may type one entry's own hours (server/utils/plannedShift.js).
                  Saved with the process, by whoever may lock / unlock. */}
              {values.plannedShiftLocked && (
                <div className="border-top pt-2 mt-2" data-testid="manual-shift-allowed-box">
                  <div className="form-check mb-1">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id="manual-shift-allowed"
                      checked={!!values.manualShiftAllowed}
                      disabled={!canSetShift}
                      onChange={(e) => setValues({ ...values, manualShiftAllowed: e.target.checked })}
                    />
                    <label className="form-check-label small fw-semibold" htmlFor="manual-shift-allowed">
                      Allow manual Operator Planned Shift in data entry
                    </label>
                  </div>
                  <div className="text-muted small">
                    Even while the shift is locked, this process's data entry form offers an "Enter manual Operator Planned Shift" tick: the person
                    entering can type that entry's own hours, and its figures are worked out on them. Every such entry goes to OEE Review, and counts in
                    the daily and weekly totals only once its approver approves it.
                  </div>
                </div>
              )}
            </div>

            {isAdmin && (
              <div className="mb-3">
                <Label className="mb-1 d-block fw-semibold">Dashboard — what this process shows</Label>
                <div className="text-muted small mb-3">Tick the KPI tiles and graphs this process's dashboard should show. Ticked cards are numbered in the order they appear — use the arrows to move one earlier or later.</div>
                <WidgetPicker stats={values.stats} charts={values.charts} onChange={({ stats, charts }) => setValues({ ...values, stats, charts })} />
              </div>
            )}

            <div>
              <Input
                type="checkbox"
                className="form-check-input"
                name="isActive"
                checked={values.isActive}
                onChange={(e) => setValues({ ...values, isActive: e.target.checked })}
              />
              <Label className="form-check-label ms-1">Is Active</Label>
            </div>
          </form>
        </ModalBody>
        <ModalFooter>
          {modalMode === "edit" ? (
            <FormUpdateFooter handleUpdate={handleSave} handleUpdateCancel={closeModal} isLoading={isLoading} />
          ) : (
            <FormsFooter handleSubmit={handleSave} handleSubmitCancel={closeModal} isLoading={isLoading} />
          )}
        </ModalFooter>
      </Modal>

      <DeleteModal
        show={modal_delete}
        handleDelete={handleDelete}
        toggle={(e) => {
          e?.preventDefault?.();
          setmodal_delete(false);
        }}
        setmodal_delete={setmodal_delete}
        disabled={isDeleteLoading}
        deactivates={!!processes.find((r) => r._id === remove_id)?.isActive}
      />
    </React.Fragment>
  );
};

export default ProcessMaster;
