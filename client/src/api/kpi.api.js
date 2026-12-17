/**
 * KPI API (Data Entry › KPI and Company Level Objective)
 */
import api from "./index";
import { ENDPOINTS } from "./endpoints";

// { year, department? } → objectives with their 12 months of OK Qty, plus the
// departments this person may use.
export const getKpiObjectives = async (params) => api.get(ENDPOINTS.KPI.OBJECTIVES, { params });
export const createKpiObjective = async (data) => api.post(ENDPOINTS.KPI.OBJECTIVES, data);
export const updateKpiObjective = async (id, data) => api.put(ENDPOINTS.KPI.OBJECTIVE(id), data);
export const deleteKpiObjective = async (id) => api.delete(ENDPOINTS.KPI.OBJECTIVE(id));
// Many objectives of one department at once: { department, year, objectives: [...] }.
export const createKpiObjectives = async (data) => api.post(ENDPOINTS.KPI.OBJECTIVES_BULK, data);
// The figures typed on the sheet grid: [{ id, month, value }] (blank clears).
export const saveKpiMonthly = async (values) => api.put(ENDPOINTS.KPI.OBJECTIVES_MONTHLY, { values });
export const getKpiCarryPlan = async (params) => api.get(ENDPOINTS.KPI.OBJECTIVES_CARRY, { params });
export const applyKpiCarry = async (data) => api.post(ENDPOINTS.KPI.OBJECTIVES_CARRY, data);

// A KPI download, made by the server so the website and the app get the very same file
// (server utils/kpiExport.js), saved through the browser as `filename`:
//   { year, department, kind: "sheet" }                                  the sheet's Excel
//   { year, department?, kind: "figures", format: "xlsx" | "pdf", ids, how } Figures by month
export const downloadKpiFile = async (params, filename) => {
  const res = await api.get(ENDPOINTS.KPI.OBJECTIVES_EXPORT, { params, responseType: "blob", timeout: 120000 });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return res;
};

// A failed download's message: the error comes back as a Blob holding the server's JSON.
export const downloadError = async (ex, fallback) => {
  try {
    const data = ex?.response?.data;
    const body = data instanceof Blob ? JSON.parse(await data.text()) : data;
    return body?.message || fallback;
  } catch {
    return fallback;
  }
};

// KPI › Who can see (Super Admin / Full access): the logins that see a department's KPI.
export const getKpiDepartmentAccess = async (id) => api.get(ENDPOINTS.KPI.DEPARTMENT_ACCESS(id));
// { viewerIds, editorIds } — the logins picked to see the department's KPI, and to edit it.
export const saveKpiDepartmentAccess = async (id, { viewerIds, editorIds }) => api.put(ENDPOINTS.KPI.DEPARTMENT_ACCESS(id), { viewerIds, editorIds });

export const getCompanySummary = async (year) => api.get(ENDPOINTS.KPI.COMPANY, { params: { year } });
export const createCompanyObjective = async (data) => api.post(ENDPOINTS.KPI.COMPANY, data);
export const updateCompanyObjective = async (id, data) => api.put(ENDPOINTS.KPI.COMPANY_ONE(id), data);
export const deleteCompanyObjective = async (id) => api.delete(ENDPOINTS.KPI.COMPANY_ONE(id));

// Old Excel figures: rows → { imported, created?, errors: [{ row, message }] }.
export const importKpiObjectives = async (rows) => api.post(ENDPOINTS.KPI.OBJECTIVES_IMPORT, { rows });
export const importCompanyHistory = async (rows) => api.post(ENDPOINTS.KPI.COMPANY_IMPORT, { rows });
// One month's business figures: { year, month, values: { sales, salary, … } }.
export const saveCompanyMonthly = async (data) => api.put(ENDPOINTS.KPI.COMPANY_MONTHLY, data);

// Delete Department on the KPI page: off this login's page only — others still see it.
export const hideKpiDepartment = async (id) => api.post(ENDPOINTS.KPI.DEPARTMENT_HIDE(id));
