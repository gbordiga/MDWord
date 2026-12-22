import { describe, expect, it } from "vitest";
import { clampUiScale, composedUiScale, desktopMinimumWidth, nextUiScale, parseUiScale, titleBarOverlayHeight, uiScaleShortcut } from "./uiScale";

describe("ui scale", () => {
  it("steps the interface scale and stays within 50%–150%", () => {
    expect(nextUiScale(1, 1)).toBe(1.1);
    expect(nextUiScale(1, -1)).toBe(0.9);
    expect(nextUiScale(0.8, -1)).toBe(0.7);
    expect(clampUiScale(0.2)).toBe(0.5);
    expect(clampUiScale(3)).toBe(1.5);
  });

  it("reads a stored scale and falls back to 100%", () => {
    expect(parseUiScale("1.2")).toBe(1.2);
    expect(parseUiScale("nope")).toBe(1);
    expect(parseUiScale(null)).toBe(1);
  });

  it("maps Ctrl plus, minus, and zero to interface scale actions", () => {
    expect(uiScaleShortcut({ ctrlKey: true, metaKey: false, altKey: false, code: "Equal", key: "=" })).toBe("in");
    expect(uiScaleShortcut({ ctrlKey: true, metaKey: false, altKey: false, code: "Equal", key: "+" })).toBe("in");
    expect(uiScaleShortcut({ ctrlKey: true, metaKey: false, altKey: false, code: "Minus", key: "-" })).toBe("out");
    expect(uiScaleShortcut({ ctrlKey: true, metaKey: false, altKey: false, code: "Slash", key: "-" })).toBe("out");
    expect(uiScaleShortcut({ ctrlKey: true, metaKey: false, altKey: false, code: "Digit0", key: "0" })).toBe("reset");
    expect(uiScaleShortcut({ ctrlKey: false, metaKey: false, altKey: false, code: "Equal", key: "=" })).toBeNull();
  });

  it("keeps the title-bar overlay as tall as the scaled title bar", () => {
    expect(titleBarOverlayHeight(0.5)).toBe(20);
    expect(titleBarOverlayHeight(0.7)).toBe(28);
    expect(titleBarOverlayHeight(1)).toBe(40);
    expect(titleBarOverlayHeight(1.2)).toBe(48);
  });

  it("multiplies the user zoom by the Omarchy text-size factor", () => {
    expect(composedUiScale(1, 1)).toBe(1);
    expect(composedUiScale(1, 16 / 12)).toBe(1.333);
    expect(composedUiScale(1.2, 1)).toBe(1.2);
  });

  it("widens the minimum window with the interface scale and caption buttons", () => {
    expect(desktopMinimumWidth(0.5)).toBe(160);
    expect(desktopMinimumWidth(0.8)).toBe(256);
    expect(desktopMinimumWidth(1)).toBe(320);
    expect(desktopMinimumWidth(1.5)).toBe(480);
    expect(desktopMinimumWidth(1, 138, 0)).toBe(458);
  });
});
