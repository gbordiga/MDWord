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

export type PrintPreviewAction = "print" | "close" | "cancel";
export type PrintPreviewDecision = "print" | "cancel";

export interface PrintJobCoordinator {
  run<T>(task: (context: { isSuperseded: () => boolean }) => Promise<T>): Promise<T>;
  waitForPreview(alreadyClosed?: boolean): Promise<PrintPreviewDecision>;
  finishPreview(action: PrintPreviewAction): void;
}

/** Serializes print/PDF jobs that share one BrowserWindow and cancels an open
 * Linux print preview whenever a newer job arrives so no IPC waiter is orphaned. */
export function createPrintJobCoordinator(): PrintJobCoordinator {
  let queue: Promise<void> = Promise.resolve();
  let latestSeq = 0;
  let activeWaiter: ((action: PrintPreviewAction) => void) | null = null;

  const finishPreview = (action: PrintPreviewAction): void => {
    const waiter = activeWaiter;
    activeWaiter = null;
    waiter?.(action);
  };

  return {
    run<T>(task: (context: { isSuperseded: () => boolean }) => Promise<T>): Promise<T> {
      const seq = ++latestSeq;
      finishPreview("cancel");
      const previous = queue;
      let release!: () => void;
      queue = new Promise<void>((resolve) => {
        release = resolve;
      });
      return previous
        .then(() => task({ isSuperseded: () => seq !== latestSeq }))
        .finally(() => {
          release();
        });
    },
    waitForPreview(alreadyClosed = false): Promise<PrintPreviewDecision> {
      finishPreview("cancel");
      if (alreadyClosed) return Promise.resolve("cancel");
      return new Promise((resolve) => {
        activeWaiter = (action) => {
          resolve(action === "print" ? "print" : "cancel");
        };
      });
    },
    finishPreview
  };
}
