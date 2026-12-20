import { describe, expect, it } from "vitest";
import { FALLBACK_WINDOWS_CAPTION_WIDTH, resolveWindowControls } from "./windowControls";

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
