/**
 * Machine Operator Master API Service
 *
 * The shop-floor operator list behind Production Data Entry's "Operator"
 * dropdown. Deliberately separate from operators.api.js, which talks to the
 * platform's people/login records (employeeCode, departments, roles).
 */
import api from "./index";
import { ENDPOINTS } from "./endpoints";
import { saveDownload } from "./saveDownload";

export const createMachineOperator = async (data) => api.post(ENDPOINTS.MACHINE_OPERATORS.BASE, data);
export const getAllMachineOperators = async () => api.get(ENDPOINTS.MACHINE_OPERATORS.BASE);
export const getMachineOperatorById = async (id) => api.get(ENDPOINTS.MACHINE_OPERATORS.BY_ID(id));
export const updateMachineOperator = async (id, data) => api.put(ENDPOINTS.MACHINE_OPERATORS.BY_ID(id), data);
export const deleteMachineOperator = async (id) => api.delete(ENDPOINTS.MACHINE_OPERATORS.BY_ID(id));
export const searchMachineOperators = async (params) => api.post(ENDPOINTS.MACHINE_OPERATORS.SEARCH, params);

// Excel upload, as on Machines. The template's columns are the Add Operator
// form's fields, with the compulsory ones in red. Downloaded through the browser.
export const downloadOperatorTemplate = async () => {
  const res = await api.get(ENDPOINTS.MACHINE_OPERATORS.IMPORT_TEMPLATE, { responseType: "blob", timeout: 60000 });
  saveDownload(res.data, "Operators-template.xlsx");
  return res;
};

// dryRun = true only checks the file: { ready, errors, total }. Without it the
// good rows are added: { imported, errors, total }.
export const importMachineOperators = async (file, dryRun = false) => {
  const fd = new FormData();
  fd.append("file", file);
  if (dryRun) fd.append("dryRun", "true");
  return api.post(ENDPOINTS.MACHINE_OPERATORS.IMPORT, fd, { headers: { "Content-Type": "multipart/form-data" }, timeout: 120000 });
};
