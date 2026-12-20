import { describe, expect, it } from "vitest";
import {
  createPrintJobCoordinator,
  printCanceled,
  printPreviewAction,
  usesSystemPrintDialog
} from "./printJob";

describe("Linux print dialog", () => {
  it("opens the system dialog on Linux without a printer lookup", () => {
    expect(usesSystemPrintDialog("linux")).toBe(true);
    expect(usesSystemPrintDialog("win32")).toBe(false);
    expect(usesSystemPrintDialog("darwin")).toBe(false);
  });

  it("treats a dismissed dialog as a cancellation", () => {
    expect(printCanceled("Print job canceled")).toBe(true);
    expect(printCanceled("cancelled")).toBe(true);
    expect(printCanceled("Print job failed")).toBe(false);
    expect(printCanceled("No valid printers available")).toBe(false);
  });

  it("reads print and close from the preview toolbar", () => {
    expect(printPreviewAction("mdword://app/__print-preview/print")).toBe("print");
    expect(printPreviewAction("mdword://app/__print-preview/close")).toBe("close");
    expect(printPreviewAction("mdword://app/__print.html")).toBeNull();
  });
});

describe("print job coordinator", () => {
  it("cancels an open preview and cleans up before starting a second print", async () => {
    const coordinator = createPrintJobCoordinator();
    const events: string[] = [];
    let previewReady!: () => void;
    const firstWaiting = new Promise<void>((resolve) => {
      previewReady = resolve;
    });

    const first = coordinator.run(async () => {
      events.push("first:start");
      const waiter = coordinator.waitForPreview();
      previewReady();
      const choice = await waiter;
      events.push(`first:choice:${choice}`);
      events.push("first:cleanup");
      return choice;
    });

    await firstWaiting;

    const second = coordinator.run(async () => {
      events.push("second:start");
      const waiter = coordinator.waitForPreview();
      coordinator.finishPreview("print");
      const choice = await waiter;
      events.push(`second:choice:${choice}`);
      return choice;
    });

    await expect(first).resolves.toBe("cancel");
    await expect(second).resolves.toBe("print");
    expect(events).toEqual([
      "first:start",
      "first:choice:cancel",
      "first:cleanup",
      "second:start",
      "second:choice:print"
    ]);
  });

  it("cancels an open preview before a PDF export reuses the print window", async () => {
    const coordinator = createPrintJobCoordinator();
    const events: string[] = [];
    let previewReady!: () => void;
    const previewWaiting = new Promise<void>((resolve) => {
      previewReady = resolve;
    });

    const printJob = coordinator.run(async () => {
      events.push("print:show");
      const waiter = coordinator.waitForPreview();
      previewReady();
      const choice = await waiter;
      events.push(`print:hide:${choice}`);
      return choice;
    });

    await previewWaiting;

    const pdfJob = coordinator.run(async () => {
      events.push("pdf:render");
      return "pdf-bytes";
    });

    await expect(printJob).resolves.toBe("cancel");
    await expect(pdfJob).resolves.toBe("pdf-bytes");
    expect(events).toEqual(["print:show", "print:hide:cancel", "pdf:render"]);
  });

  it("marks an in-flight job as superseded when a newer job is queued before preview", async () => {
    const coordinator = createPrintJobCoordinator();
    let finishLoad!: () => void;
    const loading = new Promise<void>((resolve) => {
      finishLoad = resolve;
    });

    const first = coordinator.run(async ({ isSuperseded }) => {
      await loading;
      return isSuperseded();
    });

    const second = coordinator.run(async ({ isSuperseded }) => isSuperseded());
    finishLoad();

    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(false);
  });

  it("keeps the queue usable after a job throws", async () => {
    const coordinator = createPrintJobCoordinator();

    const failed = coordinator.run(async () => {
      throw new Error("boom");
    });
    const next = coordinator.run(async () => "ok");

    await expect(failed).rejects.toThrow("boom");
    await expect(next).resolves.toBe("ok");
  });

  it("cancels immediately when the preview window is already closed", async () => {
    const coordinator = createPrintJobCoordinator();
    await expect(coordinator.waitForPreview(true)).resolves.toBe("cancel");
  });
});
