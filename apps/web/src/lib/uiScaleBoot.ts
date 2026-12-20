import { DEFAULT_UI_SCALE, MAX_UI_SCALE, MIN_UI_SCALE, UI_SCALE_STORAGE_KEY } from "./uiScale";

/** Runs before paint so a saved interface scale does not flash at 100%. */
export const UI_SCALE_BOOT_SCRIPT = `(function(){try{var scale=${DEFAULT_UI_SCALE};var raw=localStorage.getItem("${UI_SCALE_STORAGE_KEY}");if(raw){var value=Number(raw);if(isFinite(value)){scale=Math.min(${MAX_UI_SCALE},Math.max(${MIN_UI_SCALE},Math.round(value*10)/10));}}document.documentElement.style.setProperty("--ui-scale",String(scale));document.documentElement.dataset.uiScale=String(scale)}catch(e){document.documentElement.style.setProperty("--ui-scale","${DEFAULT_UI_SCALE}")}})();`;
