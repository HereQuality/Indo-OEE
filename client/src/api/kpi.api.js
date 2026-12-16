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
// The company's standard set (the KPI sheet): what's still missing for a year, and load it.
export const getKpiStandardPlan = async (params) => api.get(ENDPOINTS.KPI.OBJECTIVES_STANDARD, { params });
export const applyKpiStandard = async (data) => api.post(ENDPOINTS.KPI.OBJECTIVES_STANDARD, data);
export const getKpiCarryPlan = async (params) => api.get(ENDPOINTS.KPI.OBJECTIVES_CARRY, { params });
export const applyKpiCarry = async (data) => api.post(ENDPOINTS.KPI.OBJECTIVES_CARRY, data);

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
