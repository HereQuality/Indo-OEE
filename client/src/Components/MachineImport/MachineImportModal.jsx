import React from "react";
import ExcelImportModal from "../Common/ExcelImportModal";
import { downloadMachineTemplate, importMachines } from "../../api/machines.api";
import { activeText, sequenceText } from "../../utils/excelImport";

/**
 * Machines › Upload Excel: the shared window (Common/ExcelImportModal) with
 * the Add Machine form's fields. Sequence is shown only to Super Admin, whose
 * template has it.
 */
const STEPS = [
  <>
    Download the template. Columns in <span className="fw-semibold text-danger">red with a *</span> are compulsory; grey ones can be left blank.
  </>,
  <>
    Fill one machine per row and save it. Click any cell for a tip; Process and Is Active have drop-downs, and Excel warns you straight away
    about a Machine No. that is too long, repeated or already in the software. The &quot;How to fill&quot; sheet has an example row.
  </>,
  <>
    Upload it here. You&apos;ll see what will be added before anything is saved. Rows with a mistake are skipped and listed with the reason; the
    rest are still added. You can always add or edit machines by hand too.
  </>,
];

const MachineImportModal = ({ isOpen, onClose, onImported, showSequence }) => (
  <ExcelImportModal
    isOpen={isOpen}
    onClose={onClose}
    onImported={onImported}
    noun="machine"
    title="Upload machines from Excel"
    testId="machine-import"
    steps={STEPS}
    downloadTemplate={downloadMachineTemplate}
    upload={importMachines}
    columns={[
      { label: "Machine No.", render: (r) => r.machineName, className: "fw-semibold" },
      { label: "Process", render: (r) => r.processName || "—" },
      { label: "Description", render: (r) => r.description || "", className: "text-break" },
      { label: "Active", render: (r) => activeText(r.isActive) },
      ...(showSequence ? [{ label: "Sequence", render: (r) => sequenceText(r.sequence) }] : []),
    ]}
  />
);

export default MachineImportModal;
