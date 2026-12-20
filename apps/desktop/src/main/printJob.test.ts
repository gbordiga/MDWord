import { describe, expect, it } from "vitest";
import { printCanceled, printerLookupFailed, shouldOpenSystemPrintDialog } from "./printJob";

describe("Linux print fallback", () => {
  it("opens the system dialog when Linux cannot list a printer", () => {
    expect(printerLookupFailed("Failed to enumerate printers")).toBe(true);
    expect(printerLookupFailed("No printers available on the network")).toBe(true);
    expect(shouldOpenSystemPrintDialog("linux", "Failed to enumerate printers")).toBe(true);
    expect(shouldOpenSystemPrintDialog("linux", "No printers available on the network")).toBe(true);
  });

  it("keeps the configured print job on other failures and other platforms", () => {
    expect(shouldOpenSystemPrintDialog("linux", "Invalid printer settings")).toBe(false);
    expect(shouldOpenSystemPrintDialog("win32", "Failed to enumerate printers")).toBe(false);
    expect(shouldOpenSystemPrintDialog("darwin", "No printers available on the network")).toBe(false);
  });

  it("treats a dismissed dialog as a cancellation", () => {
    expect(printCanceled("Print job canceled")).toBe(true);
    expect(printCanceled("cancelled")).toBe(true);
    expect(printCanceled("Print job failed")).toBe(false);
  });
});
