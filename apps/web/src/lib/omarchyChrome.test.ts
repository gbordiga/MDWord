import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { OMARCHY_CHROME_BOOT_SCRIPT } from "./omarchyChromeBoot";

describe("Omarchy chrome boot", () => {
  it("applies a validated font and leaves the document page on its own face", () => {
    expect(OMARCHY_CHROME_BOOT_SCRIPT).toContain("data-omarchy-chrome");
    expect(OMARCHY_CHROME_BOOT_SCRIPT).toContain("--md-chrome-font");
    expect(OMARCHY_CHROME_BOOT_SCRIPT).toContain('sans-serif');
    expect(OMARCHY_CHROME_BOOT_SCRIPT).toContain("--md-omarchy-source-font");
    const css = readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css).toContain("html[data-omarchy-chrome] .md-ui-scale");
    expect(css).toContain("html[data-omarchy-chrome] .page-inner");
    expect(css).toContain("Aptos, Calibri, Carlito");
    expect(css).toContain("--md-source-font: var(--md-omarchy-source-font");
    expect(css).not.toContain("--md-source-font: var(--md-chrome-font)");
  });
});
