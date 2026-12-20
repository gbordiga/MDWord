import type { BrowserWindow, OpenDialogOptions, OpenDialogReturnValue, SaveDialogOptions, SaveDialogReturnValue } from "electron";

/**
 * Ask GTK to use the desktop file-chooser portal. This has to run before
 * Electron starts, or the process keeps the in-app GTK dialog.
 * An explicit GTK_USE_PORTAL value is left alone.
 */
export function enableLinuxPortalFileDialogs(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env
): void {
  if (platform !== "linux") return;
  if (env.GTK_USE_PORTAL != null && env.GTK_USE_PORTAL !== "") return;
  env.GTK_USE_PORTAL = "1";
}

export function dialogParent(win: BrowserWindow | null): BrowserWindow | undefined {
  if (!win || win.isDestroyed()) return undefined;
  return win;
}

export async function showOpenFileDialog(
  show: {
    (options: OpenDialogOptions): Promise<OpenDialogReturnValue>;
    (window: BrowserWindow, options: OpenDialogOptions): Promise<OpenDialogReturnValue>;
  },
  win: BrowserWindow | null,
  options: OpenDialogOptions
): Promise<OpenDialogReturnValue> {
  const parent = dialogParent(win);
  return parent ? show(parent, options) : show(options);
}

export async function showSaveFileDialog(
  show: {
    (options: SaveDialogOptions): Promise<SaveDialogReturnValue>;
    (window: BrowserWindow, options: SaveDialogOptions): Promise<SaveDialogReturnValue>;
  },
  win: BrowserWindow | null,
  options: SaveDialogOptions
): Promise<SaveDialogReturnValue> {
  const parent = dialogParent(win);
  return parent ? show(parent, options) : show(options);
}
