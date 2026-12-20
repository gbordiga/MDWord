/** Electron asks the OS for a printer before it opens the dialog when print()
 * is given any option. On Linux that lookup fails when CUPS has no printer,
 * and the dialog never appears. An empty options object skips the lookup. */
export function printerLookupFailed(reason: string): boolean {
  return (
    reason === "Failed to enumerate printers" ||
    reason === "No printers available on the network"
  );
}

export function printCanceled(reason: string): boolean {
  return /cancel/i.test(reason);
}

export function shouldOpenSystemPrintDialog(platform: string, reason: string): boolean {
  return platform === "linux" && printerLookupFailed(reason);
}
