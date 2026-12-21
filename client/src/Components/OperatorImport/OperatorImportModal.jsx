import React from "react";
import ExcelImportModal from "../Common/ExcelImportModal";
import { downloadOperatorTemplate, importMachineOperators } from "../../api/machineOperators.api";
import { activeText, listText } from "../../utils/excelImport";

/**
 * Operators › Upload Excel: the same window as Machines'
 * (Common/ExcelImportModal) with the Add Operator form's fields. The server
 * (utils/operatorImport.js) builds the template and checks every row.
 */
const STEPS = [
  <>
    Download the template. Columns in <span className="fw-semibold text-danger">red with a *</span> (Operator Name and Process) are compulsory;
    grey ones can be left blank.
  </>,
  <>
    Fill one operator per row and save it. Click any cell for a tip; Process, Process 2, Process 3 and Is Active have drop-downs. A name already
    in the software turns yellow: fine for a different person in another process, but don&apos;t add the same person again. The &quot;How to
    fill&quot; sheet has an example row.
  </>,
  <>
    Upload it here. You&apos;ll see what will be added before anything is saved. Rows with a mistake are skipped and listed with the reason; the
    rest are still added. You can always add or edit operators by hand too.
  </>,
];

const COLUMNS = [
  { label: "Operator Name", render: (r) => r.name, className: "fw-semibold text-break" },
  { label: "Process", render: (r) => listText(r.processNames) },
  { label: "Active", render: (r) => activeText(r.isActive) },
];

const OperatorImportModal = ({ isOpen, onClose, onImported }) => (
  <ExcelImportModal
    isOpen={isOpen}
    onClose={onClose}
    onImported={onImported}
    noun="operator"
    title="Upload operators from Excel"
    testId="operator-import"
    steps={STEPS}
    downloadTemplate={downloadOperatorTemplate}
    upload={importMachineOperators}
    columns={COLUMNS}
  />
);

export default OperatorImportModal;
