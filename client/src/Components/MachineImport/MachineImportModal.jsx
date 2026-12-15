import React, { useRef, useState } from "react";
import { Alert, Button, Modal, ModalBody, ModalFooter, ModalHeader, Spinner, Table } from "reactstrap";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { downloadMachineTemplate, importMachines } from "../../api/machines.api";
import { useAlert } from "../../context/AlertContext";
import { IMPORT_ACCEPT, activeText, importFileProblem, previewSummary, resultSummary, sequenceText } from "../../utils/machineImport";

/**
 * Machines › Upload Excel.
 *   1. Download the template: the Add Machine fields as columns, compulsory
 *      ones in red with a *, plus a "How to fill" sheet.
 *   2. Pick the filled file. The server checks it and nothing is saved yet;
 *      the window lists what will be added and which rows are skipped and why.
 *   3. "Add N machines" saves the good rows. Rows with a problem are left out.
 */
const MachineImportModal = ({ isOpen, onClose, onImported, showSequence }) => {
  const toast = useAlert();
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(""); // "template" | "check" | "import"

  const reset = () => {
    setFile(null);
    setPreview(null);
    setProblem("");
    if (inputRef.current) inputRef.current.value = "";
  };

  const close = () => {
    if (busy === "import") return;
    reset();
    onClose();
  };

  const serverMessage = (err, fallback) => err?.response?.data?.message || fallback;

  // A failed blob download carries its JSON message as a Blob.
  const blobMessage = async (err, fallback) => {
    try {
      const text = await err?.response?.data?.text?.();
      return JSON.parse(text).message || fallback;
    } catch {
      return serverMessage(err, fallback);
    }
  };

  const getTemplate = async () => {
    setBusy("template");
    try {
      await downloadMachineTemplate();
    } catch (err) {
      toast.error(await blobMessage(err, "Couldn't download the template. Please try again."));
    } finally {
      setBusy("");
    }
  };

  const pickFile = async (e) => {
    const picked = e.target.files?.[0] || null;
    setPreview(null);
    setFile(picked);
    const why = importFileProblem(picked);
    setProblem(picked ? why || "" : "");
    if (!picked || why) return;
    setBusy("check");
    try {
      const res = await importMachines(picked, true);
      setPreview(res.data.data);
    } catch (err) {
      setProblem(serverMessage(err, "That file couldn't be checked. Please try again."));
    } finally {
      setBusy("");
    }
  };

  const addMachines = async () => {
    setBusy("import");
    try {
      const res = await importMachines(file, false);
      const data = res.data.data || {};
      if (data.imported) toast.success(resultSummary(data));
      else toast.error(resultSummary(data));
      onImported?.();
      if (data.errors?.length) {
        // Leave the window open on what was skipped, so it can be fixed.
        setPreview({ ready: [], errors: data.errors, done: data.imported });
      } else {
        reset();
        onClose();
      }
    } catch (err) {
      toast.error(serverMessage(err, "Upload failed. Please try again."));
    } finally {
      setBusy("");
    }
  };

  const ready = preview?.ready || [];
  const errors = preview?.errors || [];

  return (
    <Modal isOpen={isOpen} toggle={close} centered backdrop="static" scrollable size="lg" data-testid="machine-import">
      <ModalHeader className="p-3 border-bottom" toggle={close}>
        Upload machines from Excel
      </ModalHeader>
      <ModalBody>
        <ol className="ps-3 mb-3 small list-decimal">
          <li>
            Download the template. Columns in <span className="fw-semibold text-danger">red with a *</span> are compulsory; grey ones can be left blank.
          </li>
          <li>
            Fill one machine per row and save it. Click any cell for a tip; Process and Is Active have drop-downs, and Excel
            warns you straight away about a Machine No. that is too long, repeated or already in the software. The &quot;How to
            fill&quot; sheet has an example row.
          </li>
          <li>
            Upload it here. You&apos;ll see what will be added before anything is saved. Rows with a mistake are skipped and listed
            with the reason; the rest are still added. You can always add or edit machines by hand too.
          </li>
        </ol>

        <div className="d-flex flex-column flex-sm-row gap-2 mb-3">
          <Button color="light" className="border d-inline-flex align-items-center justify-content-center gap-2" onClick={getTemplate} disabled={!!busy}>
            {busy === "template" ? <Spinner size="sm" /> : <Download size={16} />}
            Download template
          </Button>
          <Button color="primary" className="d-inline-flex align-items-center justify-content-center gap-2" onClick={() => inputRef.current?.click()} disabled={!!busy}>
            {busy === "check" ? <Spinner size="sm" /> : <Upload size={16} />}
            {file ? "Choose another file" : "Choose filled Excel"}
          </Button>
          <input ref={inputRef} type="file" accept={IMPORT_ACCEPT} className="d-none" onChange={pickFile} data-testid="machine-import-file" />
        </div>

        {file && (
          <div className="d-flex align-items-center gap-2 small text-muted mb-2 text-break">
            <FileSpreadsheet size={16} className="text-success flex-shrink-0" />
            {file.name}
          </div>
        )}

        {problem && <Alert color="danger" className="py-2 small">{problem}</Alert>}
        {busy === "check" && <div className="small text-muted">Checking the file…</div>}

        {preview && (
          <div data-testid="machine-import-preview">
            {preview.done != null ? (
              <Alert color={preview.done ? "success" : "warning"} className="py-2 small">
                {resultSummary({ imported: preview.done, errors })}. Fix the rows below in the file and upload it again — machines already added will be reported as existing.
              </Alert>
            ) : (
              <Alert color={ready.length ? "info" : "warning"} className="py-2 small">
                {previewSummary(preview)}.
              </Alert>
            )}

            {ready.length > 0 && (
              <>
                <h6 className="mt-3 mb-2">Will be added</h6>
                <div className="table-responsive">
                  <Table size="sm" bordered className="small align-middle mb-0">
                    <thead className="table-light">
                      <tr>
                        <th>Row</th>
                        <th>Machine No.</th>
                        <th>Process</th>
                        <th>Description</th>
                        <th>Active</th>
                        {showSequence && <th>Sequence</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {ready.map((r) => (
                        <tr key={r.row}>
                          <td>{r.row}</td>
                          <td className="fw-semibold">{r.machineName}</td>
                          <td>{r.processName || "—"}</td>
                          <td className="text-break">{r.description || ""}</td>
                          <td>{activeText(r.isActive)}</td>
                          {showSequence && <td>{sequenceText(r.sequence)}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              </>
            )}

            {errors.length > 0 && (
              <>
                <h6 className="mt-3 mb-2 text-danger">Skipped rows</h6>
                <ul className="list-unstyled small mb-0" data-testid="machine-import-errors">
                  {errors.map((e) => (
                    <li key={`${e.row}-${e.message}`} className="border-start border-3 border-danger ps-2 mb-1">
                      <span className="fw-semibold">Row {e.row}:</span> {e.message}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </ModalBody>
      <ModalFooter className="flex-column flex-sm-row">
        <Button color="light" onClick={close} disabled={busy === "import"}>
          Close
        </Button>
        {ready.length > 0 && (
          <Button color="success" className="d-inline-flex align-items-center justify-content-center gap-2" onClick={addMachines} disabled={!!busy}>
            {busy === "import" && <Spinner size="sm" />}
            Add {ready.length} machine{ready.length === 1 ? "" : "s"}
          </Button>
        )}
      </ModalFooter>
    </Modal>
  );
};

export default MachineImportModal;
