import { syncDesktopMinimumWidth } from "./uiScale";

export const FALLBACK_WINDOWS_CAPTION_WIDTH = 138;

export type WindowControlsMode = "none" | "overlay";

export type WindowControlsSnapshot = {
  electron: boolean;
  overlaySupported: boolean;
  overlayVisible: boolean;
  innerWidth: number;
  titlebarX: number;
  titlebarWidth: number;
  windows: boolean;
};

export type WindowControlsState = {
  mode: WindowControlsMode;
  captionWidth: number;
  titlebarLeft: number;
};

const HIDDEN: WindowControlsState = { mode: "none", captionWidth: 0, titlebarLeft: 0 };

function positivePx(value: number): number {
  const rounded = Math.round(value);
  return rounded > 1 ? rounded : 0;
}

function positiveScale(scale: number): number {
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/**
 * The title bar is painted with CSS zoom. Overlay caption buttons are not.
 * Inverse zoom on the caption spacer keeps its specified width in window pixels.
 */
export function titleBarCaptionCounterZoom(uiScale: number): number {
  return 1 / positiveScale(uiScale);
}

/** Painted caption reserve in window pixels after title-bar zoom. */
export function paintedTitleBarCaptionWidth(
  captionCssWidth: number,
  titleBarZoom: number,
  captionZoom = 1
): number {
  const width = Number.isFinite(captionCssWidth) ? Math.max(0, captionCssWidth) : 0;
  return width * positiveScale(titleBarZoom) * positiveScale(captionZoom);
}

/**
 * Sidebar and Assistant sit on the right of the title bar. Overlay caption
 * buttons occupy that edge only when the window actually shows them.
 */
export function resolveWindowControls(input: WindowControlsSnapshot): WindowControlsState {
  if (!input.electron) return HIDDEN;
  if (!input.overlaySupported) {
    if (!input.windows) return HIDDEN;
    return { mode: "overlay", captionWidth: FALLBACK_WINDOWS_CAPTION_WIDTH, titlebarLeft: 0 };
  }
  if (!input.overlayVisible) return HIDDEN;
  const titlebarLeft = positivePx(input.titlebarX);
  const captionWidth = positivePx(input.innerWidth - input.titlebarX - input.titlebarWidth);
  if (captionWidth === 0 && titlebarLeft === 0) return HIDDEN;
  return { mode: "overlay", captionWidth, titlebarLeft };
}

function isElectronHost(): boolean {
  return typeof window !== "undefined" && Boolean(window.mdword);
}

function isWindowsHost(): boolean {
  return typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);
}

type TitlebarOverlay = {
  visible: boolean;
  getTitlebarAreaRect: () => { x: number; width: number };
  addEventListener: (type: "geometrychange", listener: () => void) => void;
  removeEventListener: (type: "geometrychange", listener: () => void) => void;
};

function titlebarOverlay(): TitlebarOverlay | null {
  if (typeof navigator === "undefined") return null;
  const overlay = (navigator as Navigator & { windowControlsOverlay?: TitlebarOverlay }).windowControlsOverlay;
  if (!overlay || typeof overlay.getTitlebarAreaRect !== "function") return null;
  return overlay;
}

function readOverlay(): { visible: boolean; titlebarX: number; titlebarWidth: number } | null {
  const overlay = titlebarOverlay();
  if (!overlay) return null;
  const rect = overlay.getTitlebarAreaRect();
  return {
    visible: Boolean(overlay.visible),
    titlebarX: rect.x,
    titlebarWidth: rect.width
  };
}

export function readWindowControlsSnapshot(): WindowControlsSnapshot {
  const overlay = readOverlay();
  return {
    electron: isElectronHost(),
    overlaySupported: overlay !== null,
    overlayVisible: overlay?.visible ?? false,
    innerWidth: typeof window !== "undefined" ? window.innerWidth : 0,
    titlebarX: overlay?.titlebarX ?? 0,
    titlebarWidth: overlay?.titlebarWidth ?? (typeof window !== "undefined" ? window.innerWidth : 0),
    windows: isWindowsHost()
  };
}

export function applyWindowControls(state: WindowControlsState = resolveWindowControls(readWindowControlsSnapshot())): WindowControlsState {
  if (typeof document === "undefined") return state;
  const root = document.documentElement;
  if (isElectronHost()) root.classList.add("mdword-electron");
  root.setAttribute("data-window-controls", state.mode);
  root.style.setProperty("--titlebar-caption-width", `${state.captionWidth}px`);
  root.style.setProperty("--titlebar-area-left", `${state.titlebarLeft}px`);
  syncDesktopMinimumWidth();
  return state;
}

export function subscribeWindowControls(): () => void {
  applyWindowControls();
  const overlay = titlebarOverlay();
  const onChange = () => {
    applyWindowControls();
  };
  overlay?.addEventListener("geometrychange", onChange);
  window.addEventListener("resize", onChange);
  return () => {
    overlay?.removeEventListener("geometrychange", onChange);
    window.removeEventListener("resize", onChange);
  };
}

if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  window.__MDWORD_APPLY_WINDOW_CONTROLS__ = applyWindowControls;
}
