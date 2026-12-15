import React, { useState, useEffect, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, Pencil, Trash2 } from "lucide-react";
import { Card, CardBody, CardHeader, Col, Container, Modal, ModalBody, ModalFooter, ModalHeader, Label, Input, Row } from "reactstrap";
import DataTable from "react-data-table-component";
import DeleteModal from "../Components/Common/DeleteModal";
import ReferenceErrorModal from "../Components/Common/ReferenceErrorModal";
import MachineImportModal from "../Components/MachineImport/MachineImportModal";
import FormsHeader from "../Components/Common/FormsModalHeader";
import FormsFooter from "../Components/Common/FormAddFooter";
import FormUpdateFooter from "../Components/Common/FormUpdateFooter";
import { useAlert } from "../context/AlertContext";
import { MenuContext } from "../context/MenuContext";
import { useInvalidateMachines } from "../hooks/useMachines";
import { PROCESSES_QUERY_KEY, useProcesses, useInvalidateProcesses } from "../hooks/useProcesses";
import { createMachine, deleteMachine, getMachineById, updateMachine, searchMachines } from "../api/machines.api";
import { searchProcesses } from "../api/processes.api";
import { MASTER_PER_PAGE, MasterPager, useLockedCard } from "../Components/Common/MasterTable";

const initialState = {
  machineName: "",
  description: "",
  sequence: "",
  process: "",
  isActive: true,
};

const MachineMaster = () => {
  const toast = useAlert();
  // Sequence (a machine's place in the sheet order) is Super Admin's alone —
  // everyone else neither sees the column nor the box, and the server ignores
  // it if they send one anyway.
  const {
    currentPagePermissions = { read: true, write: true, edit: true, delete: true },
    isAdmin,
    getPermissionsForMenu,
    findMenuIdByUrl,
  } = useContext(MenuContext) || {};

  const [values, setValues] = useState(initialState);
  const [formErrors, setFormErrors] = useState({});
  const [isSubmit, setIsSubmit] = useState(false);
  const [filter, setFilter] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleteLoading, setIsDeleteLoading] = useState(false);

  const [machines, setMachines] = useState([]);
  const invalidateMachines = useInvalidateMachines();
  // The process a machine belongs to decides which dashboard it rolls up into.
  const { data: activeProcesses = [] } = useProcesses();
  const invalidateProcesses = useInvalidateProcesses();
  // Inactive processes too, so a machine still in a deactivated process shows
  // that process (marked inactive) instead of looking as if it had none. The
  // route behind this list is Process Master's, so it's only asked for by
  // someone who may open that page; anyone else gets the active ones.
  const canListAllProcesses = !!(isAdmin || getPermissionsForMenu?.(findMenuIdByUrl?.("/x/production/processes"))?.view);
  const { data: allProcesses } = useQuery({
    queryKey: [...PROCESSES_QUERY_KEY, "withInactive"],
    queryFn: async () => (await searchProcesses({ skip: 0, per_page: 1000 }))?.data?.data?.[0]?.data || [],
    enabled: canListAllProcesses,
    retry: false,
  });
  const processes = (canListAllProcesses && allProcesses) || activeProcesses;
  const processName = Object.fromEntries(
    processes.map((p) => [p._id, p.isActive === false ? `${p.processName} (inactive)` : p.processName]),
  );
  const [query, setQuery] = useState("");

  const [_id, set_Id] = useState("");
  const [remove_id, setRemove_id] = useState("");
  const [referenceModal, setReferenceModal] = useState(false);
  const [referenceData, setReferenceData] = useState(null);

  // null = closed, "add" or "edit"
  const [modalMode, setModalMode] = useState(null);
  const [modal_delete, setmodal_delete] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [totalRows, setTotalRows] = useState(0);
  const [pageNo, setPageNo] = useState(1);
  const [column, setcolumn] = useState();
  const [sortDirection, setsortDirection] = useState();
  const perPage = MASTER_PER_PAGE;
  const cardRef = useLockedCard();

  const closeModal = () => {
    setModalMode(null);
    setValues(initialState);
    setIsSubmit(false);
    setFormErrors({});
  };

  const openAdd = () => {
    setValues(initialState);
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
    getMachineById(id)
      .then((res) => {
        const m = res.data.data;
        setValues({
          machineName: m.machineName,
          description: m.description || "",
          // 0 = never positioned: shown blank, and saving leaves it at the end.
          sequence: m.sequence > 0 ? m.sequence : "",
          process: m.process || "",
          isActive: m.isActive,
        });
      })
      .catch(() => toast.error("Failed to fetch machine details"))
      .finally(() => setIsLoading(false));
  };

  const tog_delete = (id) => {
    setmodal_delete(!modal_delete);
    setRemove_id(id);
  };

  const handleChange = (e) => setValues({ ...values, [e.target.name]: e.target.value });

  // The Process picker: active processes, plus the one this machine is already
  // in if that one is inactive, so editing it never silently moves it out.
  const processOptions = processes.filter((p) => p.isActive !== false || p._id === values.process);
  const unknownProcess = !!values.process && !processes.some((p) => p._id === values.process);

  const validate = (v) => {
    const errors = {};
    if (!v.machineName.trim()) errors.machineName = "Machine No. is required!";
    else if (v.machineName.length > 20) errors.machineName = "Machine No. must not exceed 20 characters";
    if (isAdmin && v.sequence !== "" && !(Number.isInteger(Number(v.sequence)) && Number(v.sequence) >= 1)) {
      errors.sequence = "Sequence must be a whole number, 1 or more";
    }
    if (v.description && v.description.length > 200) errors.description = "Description must not exceed 200 characters";
    return errors;
  };

  // Once Save has been pressed, the messages follow the form as it is fixed.
  useEffect(() => {
    if (isSubmit) setFormErrors(validate(values));
  }, [values, isSubmit]);

  // A blank sequence is simply not sent: the server keeps the machine where it
  // is (or puts a new one at the end). Non-admins never send it at all.
  const payload = () => {
    const { sequence, ...rest } = values;
    return {
      ...rest,
      machineName: values.machineName.trim(),
      ...(isAdmin && sequence !== "" ? { sequence: Number(sequence) } : {}),
    };
  };

  const handleSave = (e) => {
    e.preventDefault();
    const errors = validate(values);
    setFormErrors(errors);
    setIsSubmit(true);
    if (Object.keys(errors).length) return;

    setIsLoading(true);
    const request = modalMode === "add" ? createMachine(payload()) : updateMachine(_id, payload());
    request
      .then(() => {
        toast.success(modalMode === "add" ? "Machine Added Successfully!" : "Machine Updated Successfully!");
        closeModal();
        fetchMachines();
        invalidateMachines();
        invalidateProcesses();
      })
      .catch((err) => toast.error(err?.response?.data?.message || "Failed to save machine. Please try again."))
      .finally(() => setIsLoading(false));
  };

  const handleDelete = (e) => {
    e.preventDefault();
    setIsDeleteLoading(true);
    deleteMachine(remove_id)
      .then((res) => {
        setmodal_delete(false);
        toast.success(res?.data?.message || "Machine Removed Successfully!");
        fetchMachines();
        invalidateMachines();
        invalidateProcesses();
      })
      .catch((err) => {
        setmodal_delete(false);
        if (err.response && err.response.status === 409) {
          setReferenceData(err.response.data);
          setReferenceModal(true);
        } else {
          toast.error("Failed to delete machine. Please try again.");
        }
      })
      .finally(() => setIsDeleteLoading(false));
  };

  useEffect(() => {
    const timeout = setTimeout(() => fetchMachines(), 500);
    return () => clearTimeout(timeout);
  }, [pageNo, column, sortDirection, query, filter]);

  const fetchMachines = async () => {
    setLoading(true);
    try {
      const response = await searchMachines({
        skip: Math.max(0, (pageNo - 1) * perPage),
        per_page: perPage,
        sorton: column,
        sortdir: sortDirection,
        match: query,
        // "Active only" off lists every machine, active or not.
        ...(filter ? { isActive: true } : {}),
      });
      const res = response.data.data[0];
      setTotalRows(res?.count || 0);
      setMachines(res?.data || []);
    } catch (error) {
      console.error("Error fetching machines:", error);
      setMachines([]);
    } finally {
      setLoading(false);
    }
  };

  const col = [
    // Numbered on from the previous page rather than starting at 1 again.
    { name: "Sr No", selector: (row, index) => (pageNo - 1) * perPage + index + 1, maxWidth: "20px" },
    {
      name: "Machine No.",
      selector: (row) => row.machineName,
      sortable: true,
      sortField: "machineName",
      minWidth: "130px",
      wrap: true,
    },
    // A machine's process stays named even after that process is deactivated.
    { name: "Process", selector: (row) => processName[row.process] || (row.process && processes.length ? "Inactive process" : "—"), minWidth: "130px", wrap: true },
    { name: "Description", selector: (row) => row.description || "", minWidth: "180px", wrap: true },
    ...(isAdmin
      ? [{ name: "Sequence", selector: (row) => (row.sequence > 0 ? row.sequence : "—"), sortable: true, sortField: "sequence", maxWidth: "120px" }]
      : []),
    { name: "Status", selector: (row) => (row.isActive ? "Active" : "Inactive"), minWidth: "110px" },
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
      minWidth: "140px",
    },
  ];

  document.title = `Machine Master | ${window.localStorage.getItem("companyName") || import.meta.env.VITE_APP_NAME}`;

  return (
    <React.Fragment>
      <div className="page-content">
        <Container fluid>
          <Row>
            <Col lg={12}>
              <Card innerRef={cardRef} className="master-locked">
                <CardHeader>
                  <FormsHeader
                    formName="Machine"
                    filter={filter}
                    handleFilter={(e) => {
                      setPageNo(1);
                      setFilter(e.target.checked);
                    }}
                    tog_list={openAdd}
                    setQuery={setQuery}
                    showAddButton={currentPagePermissions.create}
                    extraControls={
                      currentPagePermissions.create && (
                        <button
                          type="button"
                          onClick={() => setImportOpen(true)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold px-4 py-2.5 shadow-sm transition-colors shrink-0 w-full sm:w-auto"
                          data-testid="machine-import-open"
                        >
                          <FileSpreadsheet size={16} className="text-success" />
                          Upload Excel
                        </button>
                      )
                    }
                  />
                </CardHeader>
                <CardBody>
                  <div className="table-responsive table-card mt-1 mb-1 text-right">
                    <DataTable
                      columns={col}
                      data={machines}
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
                <MasterPager pageNo={pageNo} totalRows={totalRows} onPage={setPageNo} noun="machines" />
              </Card>
            </Col>
          </Row>
        </Container>
      </div>

      <Modal isOpen={modalMode !== null} toggle={closeModal} centered backdrop="static" scrollable>
        <ModalHeader className="p-3 border-bottom" toggle={closeModal}>
          {modalMode === "edit" ? "Update Machine" : "Add Machine"}
        </ModalHeader>
        <form noValidate onSubmit={handleSave}>
          <ModalBody>
            <Row>
              <Col md={isAdmin ? 6 : 12}>
                <div className="form-floating mb-3">
                  <Input type="text" name="machineName" value={values.machineName} onChange={handleChange} placeholder=" " maxLength={20} />
                  <Label>
                    Machine No. <span className="text-danger">*</span>
                  </Label>
                  {isSubmit && <p className="text-danger">{formErrors.machineName}</p>}
                </div>
              </Col>
              {isAdmin && (
                <Col md={6}>
                  <div className="form-floating mb-3">
                    <Input type="number" name="sequence" value={values.sequence} onChange={handleChange} placeholder=" " min={1} step={1} />
                    <Label>Sequence (position)</Label>
                    {isSubmit && <p className="text-danger">{formErrors.sequence}</p>}
                  </div>
                </Col>
              )}
            </Row>
            {isAdmin && (
              <div className="form-text mt-n2 mb-3">
                Position in the sheet order (1 = first) — other machines shift to make room. Leave blank to keep the current position; a new machine goes last.
              </div>
            )}
            <div className="form-floating mb-3">
              <Input type="select" name="process" value={values.process} onChange={handleChange}>
                <option value="">Not in any process</option>
                {processOptions.map((p) => (
                  <option key={p._id} value={p._id}>
                    {processName[p._id]}
                  </option>
                ))}
                {unknownProcess && <option value={values.process}>Current process (inactive)</option>}
              </Input>
              <Label>Process (dashboard it appears on)</Label>
            </div>
            <div className="form-floating mb-3">
              <Input type="text" name="description" value={values.description} onChange={handleChange} placeholder=" " maxLength={200} />
              <Label>Description</Label>
              {isSubmit && <p className="text-danger">{formErrors.description}</p>}
            </div>
            <div className="mb-3">
              <Input
                type="checkbox"
                className="form-check-input"
                name="isActive"
                checked={values.isActive}
                onChange={(e) => setValues({ ...values, isActive: e.target.checked })}
              />
              <Label className="form-check-label ms-1">Is Active</Label>
            </div>
          </ModalBody>
          <ModalFooter>
            {modalMode === "edit" ? (
              <FormUpdateFooter handleUpdate={handleSave} handleUpdateCancel={closeModal} isLoading={isLoading} />
            ) : (
              <FormsFooter handleSubmit={handleSave} handleSubmitCancel={closeModal} isLoading={isLoading} />
            )}
          </ModalFooter>
        </form>
      </Modal>

      <MachineImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        showSequence={!!isAdmin}
        onImported={() => {
          fetchMachines();
          invalidateMachines();
          invalidateProcesses();
        }}
      />

      <DeleteModal
        show={modal_delete}
        handleDelete={handleDelete}
        toggle={(e) => {
          e?.preventDefault?.();
          setmodal_delete(false);
        }}
        setmodal_delete={setmodal_delete}
        disabled={isDeleteLoading}
        deactivates={!!machines.find((r) => r._id === remove_id)?.isActive}
      />

      {referenceModal && (
        <ReferenceErrorModal
          isOpen={referenceModal}
          toggle={() => {
            setReferenceModal(false);
            setReferenceData(null);
          }}
          title="Cannot Delete Machine"
          referenceData={referenceData}
        />
      )}
    </React.Fragment>
  );
};

export default MachineMaster;
