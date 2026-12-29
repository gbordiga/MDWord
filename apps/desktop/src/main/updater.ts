import { app, BrowserWindow } from "electron";
import { existsSync, mkdirSync, appendFileSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { autoUpdater } from "electron-updater";
import { updateErrorReason, type UpdateStatus } from "@mdword/shared";
import {
  linuxPackageKind,
  linuxUpdateBlockReason,
  pacmanOwnerName,
  pacmanPkexecArgs,
  pacmanRepoOwnsInstall,
  settleUpdateCheck,
  validPacmanInstallerPath,
  type UpdateCheckResult
} from "./updaterCore";

export const UPDATE_CHANNEL = "app.updateStatus";

const CHECK_TIMEOUT_MS = 20_000;

let status: UpdateStatus = { state: "idle" };
let availableVersion = "";
let downloadedFile = "";
let manualCheck = false;
let installRequested = false;
let installingPacman = false;
let started = false;

function broadcast(next: UpdateStatus): void {
  status = next;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(UPDATE_CHANNEL, next);
  }
}

export function currentUpdateStatus(): UpdateStatus {
  return status;
}

let pacmanRepoOwned: boolean | null = null;

function pacmanQuery(args: string[]): { status: number | null; stdout: string } {
  const result = spawnSync("pacman", args, {
    encoding: "utf8",
    timeout: 3000,
    env: { ...process.env, LC_ALL: "C" }
  });
  return { status: result.status, stdout: result.stdout ?? "" };
}

/**
 * A sync-repository package is updated by pacman. A GitHub `.pacman` installed
 * with `pacman -U` is owned by pacman too, but no repository offers the next
 * version, so that install still checks GitHub Releases.
 */
function runningInstallOwnedByPacmanRepo(): boolean {
  if (process.platform !== "linux") return false;
  if (pacmanRepoOwned !== null) return pacmanRepoOwned;
  let target = process.execPath;
  try {
    target = realpathSync(process.execPath);
  } catch {
    target = process.execPath;
  }
  const owner = pacmanQuery(["-Qo", target]);
  const packageName = pacmanOwnerName(owner.status, owner.stdout);
  const native = packageName ? pacmanQuery(["-Qn", packageName]) : { status: 1, stdout: "" };
  pacmanRepoOwned = pacmanRepoOwnsInstall({
    ownerExitCode: owner.status,
    ownerStdout: owner.stdout,
    nativeExitCode: native.status,
    nativeStdout: native.stdout
  });
  if (pacmanRepoOwned) logUpdate("updater skipped: pacman repository owns this install");
  else if (packageName) logUpdate(`updater keeps GitHub checks: ${packageName} is a local pacman package`);
  return pacmanRepoOwned;
}

/** Packaged desktop builds can ask GitHub whether a newer release exists. */
function supported(): boolean {
  return app.isPackaged && !runningInstallOwnedByPacmanRepo();
}

function currentLinuxPackage() {
  let packageType: string | null = null;
  try {
    packageType = readFileSync(path.join(process.resourcesPath, "package-type"), "utf8");
  } catch {
    packageType = null;
  }
  return linuxPackageKind({
    appImagePath: process.env.APPIMAGE ?? null,
    packageType
  });
}

const LOG_MAX_BYTES = 64 * 1024;

function updateLogPath(): string {
  return path.join(app.getPath("userData"), "logs", "updater.log");
}

/** Packaged apps have no console, so update problems are written next to the data. */
export function logUpdate(line: string): void {
  try {
    const file = updateLogPath();
    mkdirSync(path.dirname(file), { recursive: true });
    const entry = `${new Date().toISOString()} ${line}\n`;
    if (existsSync(file) && statSync(file).size > LOG_MAX_BYTES) writeFileSync(file, entry);
    else appendFileSync(file, entry);
  } catch {
    /* logging must never break the updater */
  }
}

/** Last lines of the update log, used by Copy diagnostics. */
export function readUpdateLog(lines = 40): string[] {
  try {
    const file = updateLogPath();
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8").trimEnd().split("\n").slice(-lines);
  } catch {
    return [];
  }
}

function fail(message: string, error: unknown, visible: boolean): UpdateStatus {
  const reason = updateErrorReason(error);
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  logUpdate(`error ${reason || "unknown"} | ${detail}`);
  const next: UpdateStatus = {
    state: "error",
    message: reason ? `${message} (${reason}).` : message
  };
  if (visible) broadcast(next);
  else broadcast({ state: "idle" });
  return next;
}

function blockedLinuxCheck(manual: boolean): UpdateStatus | null {
  if (process.platform !== "linux") return null;
  const reason = linuxUpdateBlockReason(currentLinuxPackage());
  if (!reason) return null;
  logUpdate(`check blocked: ${reason}`);
  const next: UpdateStatus = manual
    ? { state: "error", message: `Could not check for updates (${reason}).` }
    : { state: "idle" };
  if (manual) broadcast(next);
  else if (status.state === "checking") broadcast({ state: "idle" });
  return next;
}

function normalizeCheckResult(result: unknown): UpdateCheckResult | null {
  if (result == null || typeof result !== "object") return null;
  const record = result as {
    isUpdateAvailable?: unknown;
    updateInfo?: { version?: unknown };
    versionInfo?: { version?: unknown };
  };
  const version = record.updateInfo?.version ?? record.versionInfo?.version;
  return {
    isUpdateAvailable: record.isUpdateAvailable === true,
    version: typeof version === "string" ? version : ""
  };
}

function applySettled(next: UpdateStatus): UpdateStatus {
  if (next !== status) broadcast(next);
  return status;
}

/**
 * Check for a newer version on GitHub Releases. Called once after launch (silent)
 * and on demand from the File tab. Downloads happen in the background; the update
 * installs on restart or on the next quit.
 */
export async function checkForUpdates(manual = false): Promise<UpdateStatus> {
  manualCheck = manual;
  if (!supported()) {
    if (manual) broadcast({ state: "unsupported" });
    return status;
  }
  if (status.state === "downloading" || status.state === "downloaded") return status;

  const blocked = blockedLinuxCheck(manual);
  if (blocked) return blocked;

  // A flaky network or a transient GitHub error should not need a second click.
  for (let attempt = 1; attempt <= 2; attempt++) {
    logUpdate(`check start (attempt ${attempt}, ${manual ? "manual" : "startup"})`);
    try {
      const outcome = await Promise.race([
        autoUpdater.checkForUpdates().then((result) => ({ timedOut: false as const, result })),
        new Promise<{ timedOut: true }>((resolve) =>
          setTimeout(() => resolve({ timedOut: true }), CHECK_TIMEOUT_MS)
        )
      ]);
      if (outcome.timedOut) {
        logUpdate(`check timed out (attempt ${attempt})`);
        if (attempt === 2) {
          return applySettled(
            settleUpdateCheck({ manual, timedOut: true, result: undefined, status })
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 2500));
        continue;
      }
      const next = settleUpdateCheck({
        manual,
        timedOut: false,
        result: normalizeCheckResult(outcome.result),
        status
      });
      applySettled(next);
      logUpdate(`check finished: ${status.state}`);
      return status;
    } catch (error) {
      logUpdate(`check failed (attempt ${attempt})`);
      if (attempt === 2) {
        console.error("Could not check for updates", error);
        return fail("Could not check for updates", error, manual);
      }
      await new Promise((resolve) => setTimeout(resolve, 2500));
    }
  }
  return status;
}

function installPacmanAsync(installerPath: string, onCancel?: () => void): void {
  if (installingPacman) return;
  installingPacman = true;
  logUpdate(`installing ${availableVersion} asynchronously via pkexec`);
  const child = spawn("pkexec", pacmanPkexecArgs(installerPath), {
    stdio: "ignore",
    windowsHide: true
  });
  let settled = false;
  child.once("error", (error) => {
    if (settled) return;
    settled = true;
    installingPacman = false;
    logUpdate(`async pkexec unavailable (${error.message}), falling back to quitAndInstall`);
    autoUpdater.quitAndInstall(false, true);
  });
  child.once("exit", (code) => {
    if (settled) return;
    settled = true;
    installingPacman = false;
    if (code === 0) {
      logUpdate(`async pacman install succeeded for ${availableVersion}, relaunching`);
      app.relaunch();
      app.exit(0);
      return;
    }
    installRequested = false;
    onCancel?.();
    logUpdate(`async pacman install exited with code ${code ?? "null"}`);
    broadcast({ state: "downloaded", version: availableVersion });
  });
}

/** Quit, install the downloaded update and relaunch. */
export function installUpdate(onCancel?: () => void): void {
  if (status.state !== "downloaded") return;
  installRequested = true;
  // On Linux pacman installs, electron-updater calls `spawnSync("pkexec", ...)`
  // on the main thread, freezing the window while the user enters their password
  // and triggering the compositor's "not responding" alert. Spawn asynchronously.
  if (
    process.platform === "linux" &&
    currentLinuxPackage() === "pacman" &&
    validPacmanInstallerPath(downloadedFile) &&
    existsSync(downloadedFile)
  ) {
    installPacmanAsync(downloadedFile, onCancel);
    return;
  }
  logUpdate(`installing ${availableVersion}`);
  autoUpdater.quitAndInstall(false, true);
}

export function registerAutoUpdater(): void {
  if (started) return;
  started = true;
  if (!supported()) {
    status = { state: "unsupported" };
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // NSIS/dmg/AppImage only: there is no web installer to fall back to.
  autoUpdater.disableWebInstaller = true;
  autoUpdater.logger = {
    info: (message) => logUpdate(`info ${String(message)}`),
    warn: (message) => logUpdate(`warn ${String(message)}`),
    error: (message) => logUpdate(`error ${String(message)}`),
    // electron-updater dumps blockmaps here; keep the log readable.
    debug: () => undefined
  };
  const linuxPackage = process.platform === "linux" ? currentLinuxPackage() : "n/a";
  logUpdate(`updater ready: version ${app.getVersion()} on ${process.platform} (${linuxPackage})`);

  autoUpdater.on("checking-for-update", () => broadcast({ state: "checking" }));
  autoUpdater.on("update-available", (info) => {
    availableVersion = info.version;
    logUpdate(`update available: ${info.version}`);
    broadcast({ state: "available", version: info.version });
  });
  autoUpdater.on("update-not-available", () => {
    availableVersion = "";
    logUpdate("no update available");
    broadcast(manualCheck ? { state: "none" } : { state: "idle" });
  });
  autoUpdater.on("download-progress", (progress) => {
    broadcast({
      state: "downloading",
      version: availableVersion,
      percent: Math.min(100, Math.max(0, Math.round(progress.percent)))
    });
  });
  autoUpdater.on("update-downloaded", (info) => {
    availableVersion = info.version;
    downloadedFile = typeof info.downloadedFile === "string" ? info.downloadedFile : "";
    logUpdate(`update downloaded: ${info.version}`);
    broadcast({ state: "downloaded", version: info.version });
  });
  autoUpdater.on("error", (error) => {
    // A background check that fails before any update is announced stays quiet.
    // A download or install the user can already see must report the failure.
    console.error("Update error", error);
    if (installRequested || status.state === "downloaded") {
      installRequested = false;
      fail("Could not install the update", error, true);
      return;
    }
    if (status.state === "available" || status.state === "downloading") {
      fail("Could not download the update", error, true);
      return;
    }
    if (manualCheck) fail("Could not check for updates", error, true);
    else {
      logUpdate("background error not shown in the UI");
      if (status.state === "checking") broadcast({ state: "idle" });
    }
  });

  // Give the window time to paint before touching the network.
  setTimeout(() => {
    void checkForUpdates(false);
  }, 8000);
}
