import { describe, expect, it } from "vitest";
import {
  linuxMetadataListsPacman,
  linuxPackageKind,
  linuxUpdateBlockReason,
  pacmanOwnerName,
  pacmanOwnsFile,
  pacmanPackageIsNative,
  pacmanPkexecArgs,
  pacmanRepoOwnsInstall,
  settleUpdateCheck,
  validPacmanInstallerPath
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

describe("pacmanRepoOwnsInstall", () => {
  it("reads the package name from a C-locale ownership query", () => {
    expect(pacmanOwnerName(0, "/opt/MDWord/MDWord is owned by mdword 0.8.11-1\n")).toBe("mdword");
    expect(pacmanOwnerName(1, "")).toBeNull();
    expect(pacmanOwnerName(0, "/opt/MDWord/MDWord è di proprietà di mdword 0.8.11-1\n")).toBeNull();
  });

  it("treats a sync-database package as native", () => {
    expect(pacmanPackageIsNative(0, "mdword 0.8.11-1\n", "mdword")).toBe(true);
    expect(pacmanPackageIsNative(1, "", "mdword")).toBe(false);
    expect(pacmanPackageIsNative(0, "other 1.0-1\n", "mdword")).toBe(false);
  });

  it("keeps GitHub updates for a local pacman -U install", () => {
    expect(
      pacmanRepoOwnsInstall({
        ownerExitCode: 0,
        ownerStdout: "/opt/MDWord/MDWord is owned by mdword 0.8.11-1\n",
        nativeExitCode: 1,
        nativeStdout: ""
      })
    ).toBe(false);
  });

  it("leaves a repository install to pacman", () => {
    expect(
      pacmanRepoOwnsInstall({
        ownerExitCode: 0,
        ownerStdout: "/opt/MDWord/MDWord is owned by mdword 0.8.11-1\n",
        nativeExitCode: 0,
        nativeStdout: "mdword 0.8.11-1\n"
      })
    ).toBe(true);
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

describe("pacman async installer helpers", () => {
  it("accepts only absolute .pacman paths without null bytes", () => {
    expect(validPacmanInstallerPath("/home/alice/.cache/mdword-updater/pending/MDWord-0.9.1.pacman")).toBe(true);
    expect(validPacmanInstallerPath("MDWord-0.9.1.pacman")).toBe(false);
    expect(validPacmanInstallerPath("/tmp/MDWord-0.9.1.deb")).toBe(false);
    expect(validPacmanInstallerPath("/tmp/bad\0.pacman")).toBe(false);
    expect(validPacmanInstallerPath(null)).toBe(false);
  });

  it("builds direct pkexec argv without a shell wrapper", () => {
    expect(pacmanPkexecArgs("/tmp/MDWord-0.9.1.pacman")).toEqual([
      "--disable-internal-agent",
      "/usr/bin/pacman",
      "-U",
      "--noconfirm",
      "/tmp/MDWord-0.9.1.pacman"
    ]);
  });
});
