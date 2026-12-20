import type { BrowserWindow, OpenDialogOptions, OpenDialogReturnValue, SaveDialogOptions, SaveDialogReturnValue } from "electron";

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
