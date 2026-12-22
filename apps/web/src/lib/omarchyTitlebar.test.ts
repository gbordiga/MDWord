import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { OMARCHY_TITLEBAR_BOOT_SCRIPT } from "./omarchyTitlebarBoot";

describe("Omarchy title bar boot", () => {
  it("marks the session before paint and keeps the title bar out of the Chromium caption", () => {
    expect(OMARCHY_TITLEBAR_BOOT_SCRIPT).toContain("omarchySession!==true");
    expect(OMARCHY_TITLEBAR_BOOT_SCRIPT).toContain("data-omarchy-session");
    const css = readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css).toContain("html[data-omarchy-session] .md-titlebar-drag");
    expect(css).toMatch(
      /html\[data-omarchy-session\] \.md-titlebar-drag \{[^}]*app-region: no-drag;/
    );
  });
});
