import {
  omarchyThemeCssVars,
  parseOmarchyWindowTheme,
  type OmarchyWindowTheme
} from "@mdword/shared";

const VAR_NAMES = [
  "--md-bg",
  "--md-surface",
  "--md-chrome",
  "--md-ink",
  "--md-muted",
  "--md-line",
  "--md-accent",
  "--md-selection",
  "--md-danger",
  "--md-success",
  "--md-warning",
  "--md-orange",
  "--md-on-accent",
  "--md-soft"
];

/** Apply a validated Omarchy palette to the window chrome. Null restores MDWord's own light chrome. */
export function applyOmarchyWindowTheme(value: unknown): OmarchyWindowTheme | null {
  if (typeof document === "undefined") return null;
  const root = document.documentElement;
  const theme = parseOmarchyWindowTheme(value);
  if (!theme) {
    delete root.dataset.omarchyTheme;
    for (const name of VAR_NAMES) root.style.removeProperty(name);
    return null;
  }
  root.dataset.omarchyTheme = theme.mode;
  const vars = omarchyThemeCssVars(theme);
  for (const [name, color] of Object.entries(vars)) root.style.setProperty(name, color);
  return theme;
}

export function startOmarchyWindowTheme(): () => void {
  const host = typeof window === "undefined" ? undefined : window.mdword?.app;
  if (!host?.getOmarchyTheme) return () => undefined;
  void host.getOmarchyTheme().then((theme) => applyOmarchyWindowTheme(theme)).catch(() => undefined);
  return host.onOmarchyTheme?.((theme) => {
    applyOmarchyWindowTheme(theme);
  }) ?? (() => undefined);
}
