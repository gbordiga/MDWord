import type { UpdateStatus } from "@mdword/shared";

export type LinuxPackageKind = "appimage" | "deb" | "pacman" | "rpm" | "unknown";

const LINUX_PACKAGES = new Set<LinuxPackageKind>(["deb", "pacman", "rpm"]);

/** Which Linux installer electron-updater can replace, from the packaged markers. */
export function linuxPackageKind(input: {
  appImagePath?: string | null;
  packageType?: string | null;
}): LinuxPackageKind {
  if (input.appImagePath) return "appimage";
  const kind = input.packageType?.trim().toLowerCase() ?? "";
  if (LINUX_PACKAGES.has(kind as LinuxPackageKind)) return kind as LinuxPackageKind;
  return "unknown";
}

/**
 * A packaged Linux build can check for updates only when the installer type is
 * known. An unknown type makes electron-updater fall back to the AppImage path,
 * which returns no result when the app was not started from an AppImage.
 */
export function linuxUpdateBlockReason(kind: LinuxPackageKind): string | null {
  return kind === "unknown" ? "this Linux install cannot update itself" : null;
}

export type UpdateCheckResult = {
  isUpdateAvailable: boolean;
  version: string;
};

const SETTLED = new Set<UpdateStatus["state"]>([
  "available",
  "downloading",
  "downloaded",
  "none",
  "error",
  "unsupported"
]);

/**
 * Finish a check that electron-updater left open. A null result means the
 * updater never contacted the release server, so a manual check must not look
 * like "up to date".
 */
export function settleUpdateCheck(input: {
  manual: boolean;
  timedOut: boolean;
  result: UpdateCheckResult | null | undefined;
  status: UpdateStatus;
}): UpdateStatus {
  if (SETTLED.has(input.status.state)) return input.status;
  if (input.timedOut) {
    return input.manual
      ? { state: "error", message: "Could not check for updates (timed out)." }
      : { state: "idle" };
  }
  if (input.result == null) {
    return input.manual
      ? { state: "error", message: "Could not check for updates (updater inactive)." }
      : { state: "idle" };
  }
  if (!input.result.isUpdateAvailable) {
    return input.manual ? { state: "none" } : { state: "idle" };
  }
  return { state: "available", version: input.result.version };
}

/**
 * True when `pacman -Qo` reports an owner for the running executable.
 * A non-zero exit means no package owns that path, or pacman is unavailable.
 */
export function pacmanOwnsFile(exitCode: number | null, stdout: string): boolean {
  if (exitCode !== 0) return false;
  return stdout.split(/\r?\n/).some((line) => line.includes(" is owned by "));
}

/** True when `latest-linux.yml` names the pacman installer the updater downloads. */
export function linuxMetadataListsPacman(metadata: string, version: string): boolean {
  const file = `MDWord-${version}.pacman`;
  return metadata.split(/\r?\n/).some((line) => line.includes(file));
}
