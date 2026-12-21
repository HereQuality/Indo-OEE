import React from "react";
import ExcelImportModal from "../Common/ExcelImportModal";
import { downloadOperatorTemplate, importMachineOperators } from "../../api/machineOperators.api";
import { activeText } from "../../utils/excelImport";

/**
 * Operators › Upload Excel: the same window as Machines'
 * (Common/ExcelImportModal) with the Add Operator form's fields. The template
 * has a column per process, so an operator gets as many processes as they work
 * in (a Yes under each). The server (utils/operatorImport.js) builds the
 * template and checks every row.
 */
const STEPS = [
  <>
    Download the template. <span className="fw-semibold text-danger">Operator Name (red, with a *)</span> is compulsory. Every process has its
    own <span className="fw-semibold text-primary">blue column</span>.
  </>,
  <>
    Fill one operator per row and save it: type the name, then put <span className="fw-semibold">Yes</span> under every process they work in —
    one, several or all (at least one). Leave Is Active blank for Yes. A name already in the software turns yellow: fine for a different person
    in another process, but don&apos;t add the same person again. The &quot;How to fill&quot; sheet has examples.
  </>,
  <>
    Upload it here. You&apos;ll see what will be added before anything is saved. Rows with a mistake are skipped and listed with the reason; the
    rest are still added. You can always add or edit operators by hand too.
  </>,
];

const COLUMNS = [
  // A minimum width so a name isn't squeezed mid-word beside many process tags.
  { label: "Operator Name", render: (r) => r.name, className: "fw-semibold text-break", style: { minWidth: 140 } },
  {
    label: "Process",
    // The same blue tags as the Operators list.
    render: (r) => (
      <div className="d-flex flex-wrap gap-1">
        {(r.processNames || []).map((n) => (
          <span key={n} className="badge bg-primary-subtle text-primary">{n}</span>
        ))}
      </div>
    ),
  },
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
