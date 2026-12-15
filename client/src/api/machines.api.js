/**
 * Machines API Service (Production > Machines)
 */
import api from "./index";
import { ENDPOINTS } from "./endpoints";

export const createMachine = async (data) => api.post(ENDPOINTS.MACHINES.BASE, data);

// Active machines in sheet order.
export const getAllMachines = async () => api.get(ENDPOINTS.MACHINES.BASE);

export const getMachineById = async (id) => api.get(ENDPOINTS.MACHINES.BY_ID(id));

export const updateMachine = async (id, data) => api.put(ENDPOINTS.MACHINES.BY_ID(id), data);

export const deleteMachine = async (id) => api.delete(ENDPOINTS.MACHINES.BY_ID(id));

export const searchMachines = async (params) => api.post(ENDPOINTS.MACHINES.SEARCH, params);

// Excel upload. The template's columns are the Add Machine form's fields, with
// the compulsory ones in red. Downloaded through the browser as an .xlsx.
export const downloadMachineTemplate = async () => {
  const res = await api.get(ENDPOINTS.MACHINES.IMPORT_TEMPLATE, { responseType: "blob", timeout: 60000 });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = "Machines-template.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return res;
};

// dryRun = true only checks the file: { ready, errors, total }. Without it the
// good rows are added: { imported, errors, total }.
export const importMachines = async (file, dryRun = false) => {
  const fd = new FormData();
  fd.append("file", file);
  if (dryRun) fd.append("dryRun", "true");
  return api.post(ENDPOINTS.MACHINES.IMPORT, fd, { headers: { "Content-Type": "multipart/form-data" }, timeout: 120000 });
};
