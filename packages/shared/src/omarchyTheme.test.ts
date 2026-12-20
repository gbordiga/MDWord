import { describe, expect, it } from "vitest";
import {
  omarchyThemeCssVars,
  omarchyWindowThemeFromColors,
  parseOmarchyColorsToml,
  parseOmarchyWindowTheme
} from "./omarchyTheme";

const tokyo = `
mode = "dark"
accent = "#7aa2f7"
selection = "#292e42"
muted = "#414868"
background = "#1a1b26"
dark_background = "#13141c"
darker_background = "#0e0e14"
lighter_background = "#24283b"
foreground = "#a9b1d6"
dark_foreground = "#565f89"
red = "#f7768e"
green = "#9ece6a"
yellow = "#e0af68"
orange = "#eb927b"
`;

describe("Omarchy window theme", () => {
  it("reads the active colors.toml palette", () => {
    const theme = omarchyWindowThemeFromColors(parseOmarchyColorsToml(tokyo));
    expect(theme).toMatchObject({
      mode: "dark",
      background: "#1a1b26",
      foreground: "#a9b1d6",
      accent: "#7aa2f7",
      darkerBackground: "#0e0e14",
      lighterBackground: "#24283b"
    });
    expect(theme?.onAccent).toBe("#111111");
    expect(theme?.darkForeground).not.toBe("#565f89");
    const vars = omarchyThemeCssVars(theme!);
    expect(vars["--md-chrome"]).toBe("#1a1b26");
    expect(vars["--md-bg"]).toBe("#0e0e14");
  });

  it("accepts the legacy short names and a missing mode", () => {
    const theme = omarchyWindowThemeFromColors(
      parseOmarchyColorsToml(`
bg = "#fafafa"
fg = "#222222"
color4 = "#3366ff"
`)
    );
    expect(theme?.mode).toBe("light");
    expect(theme?.background).toBe("#fafafa");
    expect(theme?.accent).toBe("#3366ff");
    expect(theme?.onAccent).toBe("#ffffff");
  });

  it("rejects a palette that is not a set of hex colors", () => {
    expect(omarchyWindowThemeFromColors(parseOmarchyColorsToml(`background = "navy"\nforeground = "#fff"\naccent = "#fff"`))).toBeNull();
    expect(parseOmarchyWindowTheme({ mode: "dark", background: "red" })).toBeNull();
    expect(parseOmarchyWindowTheme(omarchyWindowThemeFromColors(parseOmarchyColorsToml(tokyo)))?.accent).toBe("#7aa2f7");
  });
});
