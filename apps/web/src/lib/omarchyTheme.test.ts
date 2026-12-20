import { describe, expect, it } from "vitest";
import { parseOmarchyWindowTheme } from "@mdword/shared";
import { OMARCHY_THEME_BOOT_SCRIPT } from "./omarchyThemeBoot";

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
});
