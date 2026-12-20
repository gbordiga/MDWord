/** On Linux, any print() option makes Electron look up a printer before the
 * dialog. That lookup fails when CUPS has no printer, and the dialog never
 * opens. An empty options object skips the lookup. The page size stays in the
 * document's @page CSS, and print backgrounds stay on through print-color-adjust. */
export function usesSystemPrintDialog(platform: string): boolean {
  return platform === "linux";
}

export function printCanceled(reason: string): boolean {
  return /cancel/i.test(reason);
}

export const PRINT_PREVIEW_PRINT_URL = "mdword://app/__print-preview/print";
export const PRINT_PREVIEW_CLOSE_URL = "mdword://app/__print-preview/close";

/** Preview toolbar actions are navigations the print window never actually loads. */
export function printPreviewAction(url: string): "print" | "close" | null {
  if (url === PRINT_PREVIEW_PRINT_URL || url.startsWith(`${PRINT_PREVIEW_PRINT_URL}?`)) return "print";
  if (url === PRINT_PREVIEW_CLOSE_URL || url.startsWith(`${PRINT_PREVIEW_CLOSE_URL}?`)) return "close";
  return null;
}
