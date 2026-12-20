import { describe, expect, it } from "vitest";
import {
  omarchyChromeScale,
  parseGtkFontFamily,
  parseOmarchyChromeStyle,
  parseOmarchyShellBaseSize
} from "./omarchyChrome";

describe("Omarchy chrome style", () => {
  it("reads the user text size and rejects a family that could break out of CSS", () => {
    expect(parseOmarchyShellBaseSize("[font]\nbase-size = 16\n")).toBe(16);
    expect(parseOmarchyShellBaseSize("[bar]\nbase-size = 16\n[font]\nbase-size = 14 # roomier\n")).toBe(14);
    expect(parseOmarchyShellBaseSize("[font]\nbase-size = 4\n")).toBeNull();
    expect(parseOmarchyShellBaseSize("[font]\n# base-size = 18\nbase-size = 15\n")).toBe(15);
    expect(
      parseOmarchyChromeStyle({
        fontFamily: "Adwaita Sans",
        sourceFontFamily: "JetBrainsMono Nerd Font",
        baseSize: 16
      })
    ).toEqual({
      fontFamily: "Adwaita Sans",
      sourceFontFamily: "JetBrainsMono Nerd Font",
      baseSize: 16
    });
    expect(parseOmarchyChromeStyle({ fontFamily: "Adwaita Sans", baseSize: 12 })).toEqual({
      fontFamily: "Adwaita Sans",
      sourceFontFamily: null,
      baseSize: 12
    });
    expect(parseOmarchyChromeStyle({ fontFamily: 'Evil"; background: red', baseSize: 12 })).toBeNull();
    expect(
      parseOmarchyChromeStyle({ fontFamily: "Adwaita Sans", sourceFontFamily: 'Evil";', baseSize: 12 })
    ).toBeNull();
    expect(parseGtkFontFamily("'Adwaita Sans 11'")).toBe("Adwaita Sans");
    expect(parseGtkFontFamily("'Cantarell Bold 11'")).toBe("Cantarell");
    expect(parseGtkFontFamily("Noto Sans 10.5")).toBe("Noto Sans");
    expect(parseGtkFontFamily("'Evil\"; 11'")).toBeNull();
    expect(omarchyChromeScale(12)).toBe(1);
    expect(omarchyChromeScale(16)).toBe(1.333);
  });
});
