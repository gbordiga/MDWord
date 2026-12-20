import { describe, expect, it } from "vitest";
import {
  linuxMetadataListsPacman,
  linuxPackageKind,
  linuxUpdateBlockReason,
  pacmanOwnsFile,
  settleUpdateCheck
} from "./updaterCore";

describe("linuxPackageKind", () => {
  it("prefers a running AppImage", () => {
    expect(linuxPackageKind({ appImagePath: "/tmp/MDWord.AppImage", packageType: "pacman" })).toBe(
      "appimage"
    );
  });

  it("reads the packaged installer type", () => {
    expect(linuxPackageKind({ packageType: "pacman\n" })).toBe("pacman");
    expect(linuxPackageKind({ packageType: "deb" })).toBe("deb");
    expect(linuxPackageKind({ packageType: "rpm" })).toBe("rpm");
  });

  it("treats a missing or unknown marker as unknown", () => {
    expect(linuxPackageKind({})).toBe("unknown");
    expect(linuxPackageKind({ packageType: "snap" })).toBe("unknown");
    expect(linuxUpdateBlockReason("unknown")).toBe("this Linux install cannot update itself");
    expect(linuxUpdateBlockReason("pacman")).toBeNull();
  });
});

describe("settleUpdateCheck", () => {
  it("keeps a result the updater already reported", () => {
    expect(
      settleUpdateCheck({
        manual: true,
        timedOut: false,
        result: { isUpdateAvailable: false, version: "0.8.3" },
        status: { state: "downloading", version: "0.9.0", percent: 10 }
      })
    ).toEqual({ state: "downloading", version: "0.9.0", percent: 10 });
  });

  it("reports a manual check that found no newer version", () => {
    expect(
      settleUpdateCheck({
        manual: true,
        timedOut: false,
        result: { isUpdateAvailable: false, version: "0.8.3" },
        status: { state: "checking" }
      })
    ).toEqual({ state: "none" });
  });

  it("does not call a skipped Linux check up to date", () => {
    expect(
      settleUpdateCheck({
        manual: true,
        timedOut: false,
        result: null,
        status: { state: "checking" }
      })
    ).toEqual({
      state: "error",
      message: "Could not check for updates (updater inactive)."
    });
  });

  it("reports a manual check that never finished", () => {
    expect(
      settleUpdateCheck({
        manual: true,
        timedOut: true,
        result: undefined,
        status: { state: "checking" }
      })
    ).toEqual({ state: "error", message: "Could not check for updates (timed out)." });
  });

  it("leaves a silent startup timeout idle", () => {
    expect(
      settleUpdateCheck({
        manual: false,
        timedOut: true,
        result: undefined,
        status: { state: "checking" }
      })
    ).toEqual({ state: "idle" });
  });
});

describe("pacmanOwnsFile", () => {
  it("accepts a successful ownership query", () => {
    expect(pacmanOwnsFile(0, "/opt/MDWord/MDWord is owned by mdword 0.8.9-1\n")).toBe(true);
    expect(pacmanOwnsFile(0, "/opt/MDWord/MDWord è di proprietà di mdword 0.8.9-1\n")).toBe(true);
  });

  it("rejects a path that no package owns", () => {
    expect(pacmanOwnsFile(1, "")).toBe(false);
    expect(pacmanOwnsFile(0, "")).toBe(false);
    expect(pacmanOwnsFile(0, "   \n")).toBe(false);
    expect(pacmanOwnsFile(null, "/opt/MDWord/MDWord is owned by mdword 0.8.9-1\n")).toBe(false);
  });
});

describe("linuxMetadataListsPacman", () => {
  it("accepts metadata that names the pacman installer", () => {
    expect(
      linuxMetadataListsPacman("version: 0.8.3\nfiles:\n  - url: MDWord-0.8.3.pacman\n", "0.8.3")
    ).toBe(true);
  });

  it("rejects metadata that only names AppImage or deb", () => {
    expect(
      linuxMetadataListsPacman(
        "version: 0.8.3\nfiles:\n  - url: MDWord-0.8.3.AppImage\n  - url: MDWord-0.8.3.deb\n",
        "0.8.3"
      )
    ).toBe(false);
  });
});
