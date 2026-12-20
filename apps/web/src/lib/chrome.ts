import { isNativeApp } from "./native";
import { COMPACT_MAX_WIDTH } from "./chromeBoot";

export type ChromeMode = "desktop" | "mobile";
export { CHROME_BOOT_SCRIPT, COMPACT_MAX_WIDTH } from "./chromeBoot";

function isElectronHost(): boolean {
  return typeof window !== "undefined" && Boolean(window.mdword);
}

export function resolveChromeMode(input?: {
  electron?: boolean;
  native?: boolean;
  width?: number;
  coarsePointer?: boolean;
  hoverNone?: boolean;
}): ChromeMode {
  const electron = input?.electron ?? isElectronHost();
  if (electron) return "desktop";
  const native = input?.native ?? isNativeApp();
  if (native) return "mobile";
  const width = input?.width ?? (typeof window !== "undefined" ? window.innerWidth : COMPACT_MAX_WIDTH + 1);
  if (width > COMPACT_MAX_WIDTH) return "desktop";
  const coarsePointer =
    input?.coarsePointer ??
    (typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);
  const hoverNone =
    input?.hoverNone ?? (typeof window !== "undefined" && window.matchMedia("(hover: none)").matches);
  return coarsePointer || hoverNone ? "mobile" : "desktop";
}

export function applyChromeMode(mode: ChromeMode = resolveChromeMode()): ChromeMode {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-chrome", mode);
  }
  return mode;
}

export function isMobileChrome(): boolean {
  if (typeof document !== "undefined") {
    const attr = document.documentElement.dataset.chrome;
    if (attr === "mobile") return true;
    if (attr === "desktop") return false;
  }
  return resolveChromeMode() === "mobile";
}
