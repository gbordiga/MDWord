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
  return stdout.trim().length > 0;
}

/**
 * Package name from `pacman -Qo` with `LC_ALL=C`.
 * Example: `/opt/MDWord/MDWord is owned by mdword 0.8.11-1`
 */
export function pacmanOwnerName(exitCode: number | null, stdout: string): string | null {
  if (exitCode !== 0) return null;
  const match = stdout.match(/\bis owned by ([^\s]+)/);
  return match?.[1] ?? null;
}

/**
 * True when `pacman -Qn <name>` finds the installed package in a sync database.
 * A GitHub `.pacman` installed with `pacman -U` is foreign, so this stays false
 * and GitHub Releases remain the update source.
 */
export function pacmanPackageIsNative(exitCode: number | null, stdout: string, packageName: string): boolean {
  if (exitCode !== 0) return false;
  const name = packageName.trim();
  if (!name) return false;
  return stdout.split(/\r?\n/).some((line) => line.trim().split(/\s+/)[0] === name);
}

/** Leave GitHub updates only when a sync repository can replace this install. */
export function pacmanRepoOwnsInstall(input: {
  ownerExitCode: number | null;
  ownerStdout: string;
  nativeExitCode: number | null;
  nativeStdout: string;
}): boolean {
  const owner = pacmanOwnerName(input.ownerExitCode, input.ownerStdout);
  if (!owner) return false;
  return pacmanPackageIsNative(input.nativeExitCode, input.nativeStdout, owner);
}

/** True when `latest-linux.yml` names the pacman installer the updater downloads. */
export function linuxMetadataListsPacman(metadata: string, version: string): boolean {
  const file = `MDWord-${version}.pacman`;
  return metadata.split(/\r?\n/).some((line) => line.includes(file));
}

/**
 * Validate a downloaded `.pacman` archive path before handing it directly to
 * `pkexec /usr/bin/pacman -U --noconfirm` (no shell wrapper).
 */
export function validPacmanInstallerPath(filePath: string | null | undefined): boolean {
  if (!filePath || filePath.includes("\0")) return false;
  if (!filePath.startsWith("/")) return false;
  return filePath.toLowerCase().endsWith(".pacman");
}

/** Direct argv for asynchronous `pkexec` pacman install (avoids `spawnSync` UI freezes). */
export function pacmanPkexecArgs(installerPath: string): string[] {
  return ["--disable-internal-agent", "/usr/bin/pacman", "-U", "--noconfirm", installerPath];
}
