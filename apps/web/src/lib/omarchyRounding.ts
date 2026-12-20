const MAX_ROUNDING = 64;

export function parseHyprlandRounding(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MAX_ROUNDING) return null;
  return value;
}

/** Apply Hyprland's window rounding to the chrome. Null restores MDWord's own corner radii. */
export function applyHyprlandRounding(value: unknown): number | null {
  if (typeof document === "undefined") return null;
  const root = document.documentElement;
  const radius = parseHyprlandRounding(value);
  if (radius === null) {
    delete root.dataset.hyprlandRounding;
    root.style.removeProperty("--md-radius");
    root.style.removeProperty("--md-radius-small");
    return null;
  }
  root.dataset.hyprlandRounding = String(radius);
  root.style.setProperty("--md-radius", `${radius}px`);
  root.style.setProperty("--md-radius-small", `${Math.min(4, radius)}px`);
  return radius;
}

export function startHyprlandRounding(): () => void {
  const host = typeof window === "undefined" ? undefined : window.mdword?.app;
  if (!host?.getOmarchyRounding) return () => undefined;
  void host.getOmarchyRounding().then((radius) => applyHyprlandRounding(radius)).catch(() => undefined);
  return host.onOmarchyRounding?.((radius) => {
    applyHyprlandRounding(radius);
  }) ?? (() => undefined);
}
