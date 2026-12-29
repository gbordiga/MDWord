export const THEME_PAGE_STORAGE_KEY = "mdword-theme-page";

export function readThemePage(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(THEME_PAGE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function applyThemePage(enabled: boolean): void {
  if (typeof document === "undefined") return;
  if (enabled) document.documentElement.dataset.themePage = "true";
  else delete document.documentElement.dataset.themePage;
}

export function writeThemePage(enabled: boolean): void {
  applyThemePage(enabled);
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(THEME_PAGE_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    /* ignore storage errors */
  }
}
