import { getHost } from "./host";

export const MIN_UI_SCALE = 0.8;
export const MAX_UI_SCALE = 1.5;
export const UI_SCALE_STEP = 0.1;
export const DEFAULT_UI_SCALE = 1;
export const UI_SCALE_STORAGE_KEY = "mdword-ui-scale";
export const TITLEBAR_HEIGHT = 40;
/** Narrowest desktop window that still shows the title-bar actions and a document tab. */
export const DESKTOP_MIN_WIDTH = 500;

export type UiScaleAction = "in" | "out" | "reset";

export function clampUiScale(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return Math.min(MAX_UI_SCALE, Math.max(MIN_UI_SCALE, rounded));
}

export function nextUiScale(current: number, direction: 1 | -1): number {
  return clampUiScale(current + direction * UI_SCALE_STEP);
}

export function parseUiScale(raw: string | null | undefined): number {
  if (raw == null || raw === "") return DEFAULT_UI_SCALE;
  const value = Number(raw);
  if (!Number.isFinite(value)) return DEFAULT_UI_SCALE;
  return clampUiScale(value);
}

export function readStoredUiScale(): number {
  if (typeof localStorage === "undefined") return DEFAULT_UI_SCALE;
  try {
    return parseUiScale(localStorage.getItem(UI_SCALE_STORAGE_KEY));
  } catch {
    return DEFAULT_UI_SCALE;
  }
}

/** Ctrl/Cmd with +, -, or 0. Shift is allowed so Ctrl+Shift+= still zooms in. */
export function uiScaleShortcut(event: {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  code: string;
  key: string;
}): UiScaleAction | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  if (event.code === "Equal" || event.code === "NumpadAdd" || event.key === "+" || event.key === "=") return "in";
  if (event.code === "Minus" || event.code === "NumpadSubtract" || event.key === "-" || event.key === "_") return "out";
  if (event.code === "Digit0" || event.code === "Numpad0") return "reset";
  return null;
}

export function titleBarOverlayHeight(scale: number): number {
  return Math.round(TITLEBAR_HEIGHT * clampUiScale(scale));
}

export function desktopMinimumWidth(scale: number, captionWidth = 0, titlebarLeft = 0): number {
  const chrome = Math.round(DESKTOP_MIN_WIDTH * clampUiScale(scale));
  return chrome + Math.max(0, Math.round(captionWidth)) + Math.max(0, Math.round(titlebarLeft));
}

function readCssPx(name: string): number {
  if (typeof document === "undefined") return 0;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name);
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : 0;
}

/** Keep the desktop window wide enough for the scaled title bar and any caption buttons. */
export function syncDesktopMinimumWidth(): void {
  const setMinimumWidth = getHost().app?.setMinimumWidth;
  if (!setMinimumWidth || typeof document === "undefined") return;
  const scale = parseUiScale(document.documentElement.dataset.uiScale ?? null);
  const width = desktopMinimumWidth(scale, readCssPx("--titlebar-caption-width"), readCssPx("--titlebar-area-left"));
  void setMinimumWidth(width).catch(() => undefined);
}

export function applyUiScale(scale: number): number {
  const next = clampUiScale(scale);
  if (typeof document !== "undefined") {
    document.documentElement.style.setProperty("--ui-scale", String(next));
    document.documentElement.dataset.uiScale = String(next);
  }
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(UI_SCALE_STORAGE_KEY, String(next));
    } catch {
      /* private mode can refuse storage */
    }
  }
  const overlay = getHost().app.setTitleBarOverlayHeight;
  if (overlay) void overlay(titleBarOverlayHeight(next)).catch(() => undefined);
  syncDesktopMinimumWidth();
  return next;
}
