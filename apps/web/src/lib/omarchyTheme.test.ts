import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseOmarchyWindowTheme } from "@mdword/shared";
import { OMARCHY_THEME_BOOT_SCRIPT } from "./omarchyThemeBoot";

function readOmarchyThemeCss(): string {
  return readFileSync(path.resolve(__dirname, "../app/omarchy-theme.css"), "utf8").replaceAll(
    "\r\n",
    "\n"
  );
}

function expectOmarchyScrollbarCss(css: string): void {
  const sheet = css.replaceAll("\r\n", "\n");
  expect(sheet).toContain(
    "html[data-omarchy-theme] * {\n  scrollbar-color: color-mix(in srgb, var(--md-ink) 30%, transparent)"
  );
  expect(sheet).toContain("color-mix(in srgb, var(--md-ink) 12%, transparent)");
  expect(sheet).toContain("html[data-omarchy-theme] *::-webkit-scrollbar-thumb");
  expect(sheet).toContain(
    "html[data-omarchy-theme] .page-inner * {\n  scrollbar-color: color-mix(in srgb, #2b2b2b 30%, transparent)"
  );
  expect(sheet).toContain("color-mix(in srgb, #2b2b2b 12%, transparent)");
  expect(sheet).toContain("html[data-omarchy-theme] .page-inner *::-webkit-scrollbar-thumb");
  expect(sheet).toContain('html[data-omarchy-theme] [class*="scrollbar-width:none"]');
  expect(sheet).toContain("scrollbar-width: none");
}

describe("Omarchy theme boot", () => {
  it("only applies a palette of hex colors", () => {
    expect(OMARCHY_THEME_BOOT_SCRIPT).toContain("data-omarchy-theme");
    expect(OMARCHY_THEME_BOOT_SCRIPT).toContain("--md-chrome");
    expect(
      parseOmarchyWindowTheme({
        mode: "dark",
        background: "#1a1b26",
        darkBackground: "#13141c",
        darkerBackground: "#0e0e14",
        lighterBackground: "#24283b",
        foreground: "#a9b1d6",
        darkForeground: "#565f89",
        muted: "#414868",
        accent: "#7aa2f7",
        selection: "#292e42",
        red: "#f7768e",
        green: "#9ece6a",
        yellow: "#e0af68",
        orange: "#eb927b",
        onAccent: "#111111"
      })?.mode
    ).toBe("dark");
  });

  it("retints variant utilities whose class names the plain remaps miss", () => {
    const css = readOmarchyThemeCss();
    expect(css).toContain(":not(pre) > .\\[\\:not\\(pre\\)\\>\\&\\]\\:bg-\\[\\#f2f2f2\\]");
    expect(css).toContain('.data-\\[selected\\=true\\]\\:bg-\\[\\#ececec\\][data-selected="true"]');
    expect(css).toContain('.aria-pressed\\:bg-\\[\\#ececec\\][aria-pressed="true"]');
    expect(css).toContain(".file\\:bg-\\[\\#eeeeee\\]::file-selector-button");
  });

  it("keeps inactive Image, Table, and Callout tabs dimmer than the other ribbon tabs", () => {
    const css = readOmarchyThemeCss();
    expect(css).toContain('[data-testid="ribbon-tabs"] button:disabled');
    expect(css).toContain("opacity: 0.5");
  });

  it("keeps --md-on-accent on disabled accent buttons unless they switch to disabled:bg-[#dedede]", () => {
    const css = readOmarchyThemeCss();
    expect(css).not.toContain(".bg-accent.text-white:disabled");
    expect(css).toContain(".bg-accent.text-white.disabled\\:bg-\\[\\#dedede\\]:disabled");
  });

  it("paints window scrollbars from the Omarchy ink and keeps hidden strips hidden", () => {
    const css = readOmarchyThemeCss();
    expectOmarchyScrollbarCss(css);
    const crlf = css.replaceAll("\n", "\r\n");
    expect(crlf).toContain("\r\n");
    expectOmarchyScrollbarCss(crlf);
  });
});
