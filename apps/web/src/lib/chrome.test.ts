import { describe, expect, it } from "vitest";
import { resolveChromeMode } from "./chrome";

describe("resolveChromeMode", () => {
  it("keeps the Electron app on desktop chrome at any width", () => {
    expect(resolveChromeMode({ electron: true, native: false, width: 900, coarsePointer: false })).toBe("desktop");
    expect(resolveChromeMode({ electron: true, native: false, width: 390, coarsePointer: true, hoverNone: true })).toBe(
      "desktop"
    );
  });

  it("keeps a narrowed desktop browser on desktop chrome", () => {
    expect(resolveChromeMode({ electron: false, native: false, width: 800, coarsePointer: false, hoverNone: false })).toBe(
      "desktop"
    );
  });

  it("uses mobile chrome on a phone-sized touch web viewport", () => {
    expect(resolveChromeMode({ electron: false, native: false, width: 390, coarsePointer: true, hoverNone: true })).toBe(
      "mobile"
    );
  });

  it("uses mobile chrome in the native mobile shells", () => {
    expect(resolveChromeMode({ electron: false, native: true, width: 390 })).toBe("mobile");
    expect(resolveChromeMode({ electron: false, native: true, width: 1280 })).toBe("mobile");
  });
});
