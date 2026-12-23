/**
 * Setup No. list API — the PRESS, RIVET and SPM forms' Setup No. box
 * (Components/Production/SetupNoSelect.jsx). Each process has its own list,
 * one for every login (server/utils/setupNumbers.js).
 */
import api from "./index";
import { ENDPOINTS } from "./endpoints";

const PATHS = {
    press: ENDPOINTS.PRESS_SHEET.SETUP_NUMBERS,
    rivet: ENDPOINTS.RIVET_SHEET.SETUP_NUMBERS,
    spm: ENDPOINTS.SPM_SHEET.SETUP_NUMBERS,
};

const pathOf = (sheet) => {
    const path = PATHS[sheet];
    if (!path) throw new Error(`No Setup No. list for "${sheet}"`);
    return path;
};

// The list, in number order.
export const getSetupNumbers = async (sheet) => api.get(pathOf(sheet));

// "+ Add new" at the foot of the list. Returns the new list.
export const addSetupNumber = async (sheet, value) => api.post(pathOf(sheet), { value });

// "Remove existing" — entries already saved with the number keep it. Returns the new list.
export const removeSetupNumber = async (sheet, value) => api.delete(`${pathOf(sheet)}/${encodeURIComponent(value)}`);
