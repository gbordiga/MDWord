import {
  omarchyChromeScale,
  parseOmarchyChromeStyle,
  type OmarchyChromeStyle
} from "@mdword/shared";
import { applyUiScale } from "./uiScale";
import { useApp } from "./store";

/** Apply the Omarchy interface font, Source monospace font, and text size. */
export function applyOmarchyChromeStyle(value: unknown): OmarchyChromeStyle | null {
  if (typeof document === "undefined") return null;
  const root = document.documentElement;
  const style = parseOmarchyChromeStyle(value);
  if (!style) {
    delete root.dataset.omarchyChrome;
    delete root.dataset.omarchyChromeScale;
    root.style.removeProperty("--md-chrome-font");
    root.style.removeProperty("--md-omarchy-source-font");
    root.style.removeProperty("--md-chrome-scale");
    useApp.getState().setChromeScale(1);
    applyUiScale(useApp.getState().uiScale);
    return null;
  }
  const scale = omarchyChromeScale(style.baseSize);
  root.dataset.omarchyChrome = "on";
  root.dataset.omarchyChromeScale = String(scale);
  root.style.setProperty("--md-chrome-font", `"${style.fontFamily}", sans-serif`);
  if (style.sourceFontFamily) {
    root.style.setProperty("--md-omarchy-source-font", `"${style.sourceFontFamily}", monospace`);
  } else {
    root.style.removeProperty("--md-omarchy-source-font");
  }
  root.style.setProperty("--md-chrome-scale", String(scale));
  useApp.getState().setChromeScale(scale);
  applyUiScale(useApp.getState().uiScale);
  return style;
}

export function startOmarchyChromeStyle(): () => void {
  const host = typeof window === "undefined" ? undefined : window.mdword?.app;
  if (!host?.getOmarchyChrome) return () => undefined;
  void host.getOmarchyChrome().then((style) => applyOmarchyChromeStyle(style)).catch(() => undefined);
  return host.onOmarchyChrome?.((style) => {
    applyOmarchyChromeStyle(style);
  }) ?? (() => undefined);
}
