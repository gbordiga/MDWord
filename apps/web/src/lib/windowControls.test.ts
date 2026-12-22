import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  FALLBACK_WINDOWS_CAPTION_WIDTH,
  paintedTitleBarCaptionWidth,
  resolveWindowControls,
  titleBarCaptionCounterZoom
} from "./windowControls";

const linuxHidden = {
  electron: true,
  overlaySupported: true,
  overlayVisible: false,
  innerWidth: 1280,
  titlebarX: 0,
  titlebarWidth: 1280,
  windows: false
};

describe("resolveWindowControls", () => {
  it("does not reserve caption space when overlay buttons are hidden", () => {
    expect(resolveWindowControls(linuxHidden)).toEqual({ mode: "none", captionWidth: 0, titlebarLeft: 0 });
  });

  it("does not reserve caption space when the title bar spans the full window", () => {
    expect(
      resolveWindowControls({
        ...linuxHidden,
        overlayVisible: true,
        titlebarWidth: 1280
      })
    ).toEqual({ mode: "none", captionWidth: 0, titlebarLeft: 0 });
  });

  it("reserves the right edge when overlay caption buttons are visible", () => {
    expect(
      resolveWindowControls({
        electron: true,
        overlaySupported: true,
        overlayVisible: true,
        innerWidth: 1280,
        titlebarX: 0,
        titlebarWidth: 1134,
        windows: false
      })
    ).toEqual({ mode: "overlay", captionWidth: 146, titlebarLeft: 0 });
  });

  it("keeps left traffic lights and drops the right spacer", () => {
    expect(
      resolveWindowControls({
        electron: true,
        overlaySupported: true,
        overlayVisible: true,
        innerWidth: 1280,
        titlebarX: 78,
        titlebarWidth: 1202,
        windows: false
      })
    ).toEqual({ mode: "overlay", captionWidth: 0, titlebarLeft: 78 });
  });

  it("keeps a Windows fallback spacer only when the overlay API is missing", () => {
    expect(
      resolveWindowControls({
        electron: true,
        overlaySupported: false,
        overlayVisible: false,
        innerWidth: 1280,
        titlebarX: 0,
        titlebarWidth: 1280,
        windows: true
      })
    ).toEqual({ mode: "overlay", captionWidth: FALLBACK_WINDOWS_CAPTION_WIDTH, titlebarLeft: 0 });
  });

  it("does not reserve space in the web app", () => {
    expect(
      resolveWindowControls({
        electron: false,
        overlaySupported: false,
        overlayVisible: false,
        innerWidth: 1280,
        titlebarX: 0,
        titlebarWidth: 1280,
        windows: false
      })
    ).toEqual({ mode: "none", captionWidth: 0, titlebarLeft: 0 });
  });
});

describe("title bar caption inset under UI zoom", () => {
  it("paints a zoomed spacer at captionWidth times the title-bar scale", () => {
    expect(paintedTitleBarCaptionWidth(138, 0.5)).toBe(69);
    expect(paintedTitleBarCaptionWidth(138, 1)).toBe(138);
    expect(paintedTitleBarCaptionWidth(138, 1.5)).toBe(207);
  });

  it("keeps the caption reserve in window pixels when the spacer counters title-bar zoom", () => {
    for (const scale of [0.5, 0.8, 1, 1.2, 1.5]) {
      const counter = titleBarCaptionCounterZoom(scale);
      expect(paintedTitleBarCaptionWidth(FALLBACK_WINDOWS_CAPTION_WIDTH, scale, counter)).toBe(
        FALLBACK_WINDOWS_CAPTION_WIDTH
      );
    }
  });

  it("falls back to an unscaled reserve when the interface scale is not usable", () => {
    expect(titleBarCaptionCounterZoom(0)).toBe(1);
    expect(titleBarCaptionCounterZoom(Number.NaN)).toBe(1);
    expect(paintedTitleBarCaptionWidth(138, 0)).toBe(138);
  });

  it("cancels title-bar zoom on the Electron caption spacer in CSS", () => {
    const css = readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css).toContain(".mdword-electron .md-titlebar-caption");
    expect(css).toContain("zoom: calc(1 / var(--ui-scale, 1));");
    expect(css).toContain("--titlebar-caption-width");
  });
});
