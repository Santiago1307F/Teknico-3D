// Estado compartido: configuración y materiales (cargados una vez y refrescados al cambiar).
import { api } from './api.js';

let settingsP = null;
let materialsP = null;

export function getSettings(force = false) {
  if (force || !settingsP) settingsP = api('/settings').catch((e) => { settingsP = null; throw e; });
  return settingsP;
}
export function setSettingsCache(s) { settingsP = Promise.resolve(s); }

export function getMaterials(force = false) {
  if (force || !materialsP) materialsP = api('/materials').catch((e) => { materialsP = null; throw e; });
  return materialsP;
}
export function invalidateMaterials() { materialsP = null; }
