import { describe, expect, it } from "vitest";
import { printCanceled, usesSystemPrintDialog } from "./printJob";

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
});
