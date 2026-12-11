import React from "react";
import { AlertTriangle } from "lucide-react";
import { OEE_METRIC_LABELS } from "../../utils/productionSheet";

/**
 * components/Production/OeeCheck.jsx
 * ─────────────────────────────────────
 * The live warning on every sheet's entry form when this entry's
 * Availability / Performance / Quality (rowCalc's own figures, still worked out
 * and saved — just not shown as boxes) or any OEE figure of its day (the
 * Productivity figures on a worker sheet — see withDayFigures) goes above 100%
 * (`over`) or lands at 50% or under (`low`): the entry still saves, but goes
 * to Admin review — the figure is never capped. Both are metric keys
 * (metricsOver100 / metricsAtOrUnder50 in utils/productionSheet.js).
 */
const names = (keys) => keys.map((k) => OEE_METRIC_LABELS[k] || k).join(", ");

const OeeCheck = ({ over = [], low = [] }) => {
  const reasons = [over.length ? `${names(over)} above 100%` : "", low.length ? `${names(low)} 50% or under` : ""].filter(Boolean);
  return (
    <div className="mb-2">
      {reasons.length > 0 && (
        <p className="d-flex align-items-start gap-2 small bg-warning-subtle text-warning-emphasis rounded px-2 py-1 mt-1 mb-0" role="status">
          <AlertTriangle size={15} className="flex-shrink-0 mt-1" />
          <span>
            {reasons.join("; ")} — this entry will still save, but goes to Admin review. Check the cycle time, quantities and
            stoppage.
          </span>
        </p>
      )}
    </div>
  );
};

export default OeeCheck;
