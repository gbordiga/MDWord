import { getHost } from "./host";

export const MIN_UI_SCALE = 0.5;
export const MAX_UI_SCALE = 1.5;
export const UI_SCALE_STEP = 0.1;
export const DEFAULT_UI_SCALE = 1;
export const UI_SCALE_STORAGE_KEY = "mdword-ui-scale";
export const TITLEBAR_HEIGHT = 40;
/** Narrowest desktop window that still keeps a document tab and the ribbon scroll buttons. */
export const DESKTOP_MIN_WIDTH = 320;
/** Floor used when the scaled minimum would otherwise collapse the window. */
export const DESKTOP_MIN_WIDTH_FLOOR = 160;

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

function chromeTextScale(): number {
  if (typeof document === "undefined") return 1;
  const value = Number(document.documentElement.dataset.omarchyChromeScale ?? "1");
  return Number.isFinite(value) && value > 0 ? value : 1;
}

/** User zoom times the Omarchy text-size scale, when that session set one. */
export function composedUiScale(scale: number, chromeScale = chromeTextScale()): number {
  const chrome = Number.isFinite(chromeScale) && chromeScale > 0 ? chromeScale : 1;
  return Math.round(clampUiScale(scale) * chrome * 1000) / 1000;
}

export function titleBarOverlayHeight(scale: number): number {
  return Math.min(64, Math.max(20, Math.round(TITLEBAR_HEIGHT * scale)));
}

export function desktopMinimumWidth(scale: number, captionWidth = 0, titlebarLeft = 0): number {
  const chrome = Math.round(DESKTOP_MIN_WIDTH * scale);
  return chrome + Math.max(0, Math.round(captionWidth)) + Math.max(0, Math.round(titlebarLeft));
}

function readCssPx(name: string): number {
  if (typeof document === "undefined") return 0;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name);
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : 0;
}

/** Keep the desktop window wide enough for the scaled chrome and any caption buttons. */
export function syncDesktopMinimumWidth(): void {
  const setMinimumWidth = getHost().app?.setMinimumWidth;
  if (!setMinimumWidth || typeof document === "undefined") return;
  const scale = composedUiScale(parseUiScale(document.documentElement.dataset.uiScale ?? null));
  const width = Math.min(1600, Math.max(DESKTOP_MIN_WIDTH_FLOOR, desktopMinimumWidth(scale, readCssPx("--titlebar-caption-width"), readCssPx("--titlebar-area-left"))));
  void setMinimumWidth(width).catch(() => undefined);
}

export function applyUiScale(scale: number): number {
  const next = clampUiScale(scale);
  const painted = composedUiScale(next);
  if (typeof document !== "undefined") {
    document.documentElement.style.setProperty("--ui-scale", String(painted));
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
  if (overlay) void overlay(titleBarOverlayHeight(painted)).catch(() => undefined);
  syncDesktopMinimumWidth();
  return next;
}
