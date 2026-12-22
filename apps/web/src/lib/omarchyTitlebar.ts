/** Mark an Omarchy session so the title bar leaves window actions to the compositor. */
export function applyOmarchySession(value: unknown): boolean {
  if (typeof document === "undefined") return false;
  const root = document.documentElement;
  if (value === true) {
    root.dataset.omarchySession = "on";
    return true;
  }
  delete root.dataset.omarchySession;
  return false;
}

export function startOmarchyTitlebar(): () => void {
  const host = typeof window === "undefined" ? undefined : window.mdword?.app;
  applyOmarchySession(host?.omarchySession === true);
  return () => undefined;
}
