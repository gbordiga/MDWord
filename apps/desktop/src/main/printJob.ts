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
