import { app, BrowserWindow, ipcMain, dialog, shell, protocol, Menu, session, nativeImage } from "electron";
import path from "node:path";
import fs from "node:fs/promises";
import { existsSync, mkdirSync, createWriteStream } from "node:fs";
import { z } from "zod";
import {
  MAX_WORKSPACE_LIST_DEPTH,
  MAX_WORKSPACE_LIST_ENTRIES,
  imageMimeFromPath,
  isMarkdownFileName,
  isRecentFile,
  forgetRecentFile,
  rememberRecentFile,
  sanitizeExportFileName,
  sanitizeRecentFiles,
  shouldSkipWorkspaceDir,
  shouldSkipWorkspaceFile
} from "@mdword/shared";
import {
  getMarkdownAssociationStatus,
  installLinuxAppIcons,
  LINUX_DESKTOP_FILE,
  LINUX_ICON_NAME,
  LINUX_ICON_SIZES,
  registerMarkdownAssociation,
  writeMarkdownAssociation
} from "./fileAssociation";
import { killAcpSessions, registerAcpIpc } from "./acp";
import { registerAssistantIpc } from "./assistant";
import {
  PRINT_PREVIEW_CLOSE_URL,
  PRINT_PREVIEW_PRINT_URL,
  createPrintJobCoordinator,
  printCanceled,
  printPreviewAction,
  usesSystemPrintDialog
} from "./printJob";
import { linuxPasswordStore } from "./assistantCore";
import { prepareOmarchyDesktopIcon } from "./omarchyIcons";
import { readOmarchyWindowTheme, watchOmarchyWindowTheme } from "./omarchyTheme";
import { omarchySessionPresent, readOmarchyChromeStyle, watchOmarchyChromeStyle } from "./omarchyChrome";
import { readHyprlandRounding, watchHyprlandRounding } from "./omarchyRounding";
import { showOpenFileDialog, showSaveFileDialog } from "./linuxFileDialogs";
import type { OmarchyChromeStyle, OmarchyWindowTheme } from "@mdword/shared";
import { killRunningShell, registerShellIpc } from "./shell";
import { watchWorkspaceFolder } from "./workspaceWatch";
import {
  checkForUpdates,
  currentUpdateStatus,
  installUpdate,
  readUpdateLog,
  registerAutoUpdater
} from "./updater";
import { desktopCliCommand, desktopCliOutput } from "./cli";

// Answer before the window, the instance lock, or a display is required.
const cliCommand = desktopCliCommand(process.argv);
if (cliCommand) {
  process.stdout.write(desktopCliOutput(cliCommand, app.getVersion()));
  process.exit(0);
}

const isDev = !app.isPackaged;
let pendingPrintHtml: string | null = null;
let printWindow: BrowserWindow | null = null;
let allowPrintWindowClose = false;
const printJobs = createPrintJobCoordinator();

const PRINT_PREVIEW_SCRIPT = `(() => {
  if (document.getElementById("mdword-print-preview-bar")) return true;
  const style = document.createElement("style");
  style.textContent = [
    "#mdword-print-preview-bar{position:fixed;inset:0 0 auto 0;z-index:2147483647;display:flex;align-items:center;justify-content:space-between;gap:12px;height:44px;padding:0 14px;background:#f6f6f6;border-bottom:1px solid #e7e7e7;font:13px/1.2 system-ui,sans-serif;color:#2b2b2b}",
    "#mdword-print-preview-bar div{display:flex;gap:8px}",
    "#mdword-print-preview-bar button{height:28px;border:0;border-radius:6px;padding:0 10px;background:#ececec;color:#2b2b2b;cursor:pointer}",
    "#mdword-print-preview-bar button[data-print]{background:#2b2b2b;color:#fff}",
    "body{padding-top:44px}",
    "@media print{#mdword-print-preview-bar{display:none!important}body{padding-top:0!important}}"
  ].join("");
  document.head.appendChild(style);
  const bar = document.createElement("div");
  bar.id = "mdword-print-preview-bar";
  const title = document.createElement("span");
  title.textContent = "Print preview";
  const actions = document.createElement("div");
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Close";
  close.addEventListener("click", () => { location.href = ${JSON.stringify(PRINT_PREVIEW_CLOSE_URL)}; });
  const print = document.createElement("button");
  print.type = "button";
  print.dataset.print = "true";
  print.textContent = "Print";
  print.addEventListener("click", () => { location.href = ${JSON.stringify(PRINT_PREVIEW_PRINT_URL)}; });
  actions.append(close, print);
  bar.append(title, actions);
  document.body.prepend(bar);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") location.href = ${JSON.stringify(PRINT_PREVIEW_CLOSE_URL)};
  });
  return true;
})()`;

function staticRoots(): string[] {
  if (isDev) {
    return [
      path.resolve(__dirname, "../../../web/out"),
      path.resolve(__dirname, "../../../web/public"),
      path.join(__dirname, "../../resources/web")
    ];
  }
  return [
    path.join(process.resourcesPath, "web"),
    path.join(app.getAppPath(), "resources", "web"),
    path.join(__dirname, "../../resources/web")
  ];
}

const STATIC_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8"
};

function exportDefaultPath(ext: "pdf" | "docx", suggestedName?: string, sourcePath?: string): string {
  const suffix = new RegExp(`\\.${ext}$`, "i");
  const raw = suggestedName?.replace(suffix, "").trim() || "document";
  const file = `${sanitizeExportFileName(raw)}.${ext}`;
  if (sourcePath && path.isAbsolute(sourcePath)) return path.join(path.dirname(sourcePath), file);
  return file;
}

function pdfDefaultPath(suggestedName?: string, sourcePath?: string): string {
  return exportDefaultPath("pdf", suggestedName, sourcePath);
}

function getPrintWindow(): BrowserWindow {
  if (printWindow && !printWindow.isDestroyed()) return printWindow;
  printWindow = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    paintWhenInitiallyHidden: true,
    autoHideMenuBar: true,
    // The Linux print dialog is transient for its parent. A hidden window with
    // no parent leaves the dialog without a window to attach to.
    ...(mainWindow ? { parent: mainWindow } : {}),
    webPreferences: { sandbox: true, contextIsolation: true }
  });
  printWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  printWindow.webContents.on("will-navigate", (event, url) => {
    const action = printPreviewAction(url);
    if (action) {
      event.preventDefault();
      printJobs.finishPreview(action);
      return;
    }
    if (!url.startsWith("mdword://app/__print.html")) event.preventDefault();
  });
  printWindow.on("closed", () => {
    printJobs.finishPreview("cancel");
    printWindow = null;
  });
  return printWindow;
}

function placePrintPreview(win: BrowserWindow): void {
  const width = 980;
  const height = 760;
  win.setTitle("Print preview");
  win.setMinimumSize(640, 480);
  win.setSize(width, height);
  if (mainWindow && !mainWindow.isDestroyed()) {
    const bounds = mainWindow.getBounds();
    win.setPosition(
      Math.round(bounds.x + Math.max(0, (bounds.width - width) / 2)),
      Math.round(bounds.y + Math.max(0, (bounds.height - height) / 2))
    );
  } else {
    win.center();
  }
}

function printWithDialog(
  win: BrowserWindow,
  options: Electron.WebContentsPrintOptions
): Promise<void> {
  return new Promise((resolve, reject) => {
    win.webContents.print(options, (success, failureReason) => {
      const reason = failureReason ?? "";
      if (success || printCanceled(reason)) resolve();
      else reject(new Error(reason || "Print failed"));
    });
  });
}

async function loadPrintDocument(win: BrowserWindow): Promise<void> {
  await win.loadURL(`mdword://app/__print.html?t=${Date.now()}`);
  await win.webContents.executeJavaScript(`new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      if (document.documentElement.dataset.pagedReady === "1" || Date.now() - start > 10000) {
        resolve(true);
        return;
      }
      setTimeout(tick, 40);
    };
    if (!document.querySelector("script[src*=\\"paged\\"]")) resolve(true);
    else tick();
  })`);
}

async function renderPrintPdf(win: BrowserWindow): Promise<Buffer> {
  await loadPrintDocument(win);
  return win.webContents.printToPDF({
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: false
  });
}

function resourceCandidates(...parts: string[]): string[] {
  return [
    path.join(__dirname, "../../resources", ...parts),
    path.join(app.getAppPath(), "resources", ...parts),
    path.join(process.resourcesPath, ...parts)
  ];
}

function windowIconPath(): string | undefined {
  if (process.platform === "win32") {
    const ico = resourceCandidates("icon.ico").find((candidate) => existsSync(candidate));
    if (ico) return ico;
  }
  return resourceCandidates("icon.png").find((candidate) => existsSync(candidate));
}

function existingResource(...parts: string[]): string | undefined {
  return resourceCandidates(...parts).find((candidate) => existsSync(candidate));
}

function unpackedResource(...parts: string[]): string | undefined {
  const unpacked = path.join(process.resourcesPath, ...parts);
  return existsSync(unpacked) ? unpacked : existingResource(...parts);
}

function windowIcon(): Electron.NativeImage | string | undefined {
  const iconPath = windowIconPath();
  if (!iconPath) return undefined;
  const image = nativeImage.createFromPath(iconPath);
  return image.isEmpty() ? iconPath : image;
}

async function linuxDesktopIcon(): Promise<string | undefined> {
  const iconFiles: { size: number; source: string }[] = [];
  for (const size of LINUX_ICON_SIZES) {
    const source = existingResource("icons", `${size}x${size}.png`);
    if (source) iconFiles.push({ size, source });
  }
  const svgSource = existingResource("icon.svg");
  try {
    const themed = await prepareOmarchyDesktopIcon({
      iconFiles,
      svgSource,
      templates: {
        papercraft: existingResource("omarchy-icons", "papercraft", "MDWord.svg.tpl"),
        arcade: existingResource("omarchy-icons", "arcade", "MDWord.svg.tpl")
      }
    });
    if (themed) return themed;
    const installed = await installLinuxAppIcons(iconFiles, undefined, svgSource);
    if (installed) return installed;
  } catch {
    /* a missing icon cache must not block launch */
  }
  return unpackedResource("icon.png") ?? windowIconPath() ?? LINUX_ICON_NAME;
}

function markdownFileIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath, "file-icon.ico"),
    path.join(__dirname, "../../resources/file-icon.ico")
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

protocol.registerSchemesAsPrivileged([
  { scheme: "mdword", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

/**
 * The print window shows document-derived HTML. It has no preload, but it can
 * still run the Paged.js bundle and inline styles, so give it the same policy as
 * the app: same-origin scripts, inline styles, data/blob/http images, and no way
 * to exfiltrate anything.
 */
const PRINT_CSP =
  "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' blob:; " +
  "img-src 'self' data: blob: https: http: mdword:; font-src 'self' data: blob: https: http:; " +
  "connect-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'";

function withPrintCsp(html: string): string {
  if (html.includes("Content-Security-Policy")) return html;
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PRINT_CSP}" />`;
  if (html.includes("<head>")) return html.replace("<head>", `<head>${meta}`);
  return `${meta}${html}`;
}

function userData(...parts: string[]): string {
  return path.join(app.getPath("userData"), ...parts);
}

function assertSafePath(input: string, roots: string[]): string {
  const resolved = path.resolve(input);
  const ok = roots.some((root) => resolved === root || resolved.startsWith(root + path.sep));
  if (!ok) throw new Error("Path is outside the allowed roots");
  return resolved;
}

function assertImageRead(input: string): string {
  try {
    return assertSafePath(input, [...allowedRoots]);
  } catch (error) {
    const resolved = path.resolve(input);
    if (!/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(resolved)) throw error;
    const near = [...allowedRoots].some((root) => {
      const rel = path.relative(root, resolved);
      if (!rel.startsWith("..") && !path.isAbsolute(rel)) return true;
      const parts = rel.split(path.sep);
      let ups = 0;
      for (const part of parts) {
        if (part !== "..") break;
        ups += 1;
      }
      return ups > 0 && ups <= 4 && parts.slice(ups).every((part) => part !== "..");
    });
    if (!near) throw error;
    return resolved;
  }
}

async function atomicWrite(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.tmp`);
  await fs.writeFile(tmp, content, "utf8");
  try {
    await fs.rename(tmp, filePath);
  } catch {
    await fs.copyFile(tmp, filePath);
    await fs.unlink(tmp).catch(() => undefined);
  }
}

let mainWindow: BrowserWindow | null = null;
let omarchyTheme: OmarchyWindowTheme | null = null;
let omarchyChrome: OmarchyChromeStyle | null = null;
let omarchySession = false;
let hyprlandRounding: number | null = null;
let titleBarOverlayHeight = 40;
let stopOmarchyThemeWatch: (() => void) | null = null;
let stopOmarchyChromeWatch: (() => void) | null = null;
let stopHyprlandRoundingWatch: (() => void) | null = null;
let stopWorkspaceWatch: (() => void) | null = null;
let watchedWorkspaceRoot: string | null = null;

function stopActiveWorkspaceWatch(onlyIfRoot?: string): void {
  if (onlyIfRoot && watchedWorkspaceRoot !== path.resolve(onlyIfRoot)) return;
  stopWorkspaceWatch?.();
  stopWorkspaceWatch = null;
  watchedWorkspaceRoot = null;
}

function titleBarColors(): { color: string; symbolColor: string } {
  return {
    color: omarchyTheme?.background ?? "#f6f6f6",
    symbolColor: omarchyTheme?.foreground ?? "#2b2b2b"
  };
}

function applyOmarchyThemeToWindow(win: BrowserWindow | null): void {
  if (!win || win.isDestroyed()) return;
  const colors = titleBarColors();
  win.setBackgroundColor(omarchyTheme?.darkerBackground ?? "#e9e9e9");
  if (process.platform !== "darwin") {
    win.setTitleBarOverlay({ ...colors, height: titleBarOverlayHeight });
  }
  win.webContents.send("app.omarchyThemeChanged", omarchyTheme);
}

let pendingOpen: string | null = null;
let closeConfirmed = false;
let quitAfterClose = false;
let closeGuardReady = false;
let closeRequested = false;
const allowedRoots = new Set<string>([app.getPath("userData")]);
/** Folders the user opened as a project. Only these may be the working folder of an assistant command. */
const projectRoots = new Set<string>();
const MARKDOWN_EXT = /\.(md|markdown|mdown|mkd)$/i;

function isMarkdownPath(filePath: string): boolean {
  return MARKDOWN_EXT.test(filePath);
}

function markdownPathsFromArgv(argv: string[]): string[] {
  return argv.filter((arg, index) => {
    if (index === 0) return false;
    if (!arg || arg.startsWith("-")) return false;
    if (arg === ".") return false;
    return isMarkdownPath(arg);
  });
}

type StoredPreferences = Record<string, unknown>;

async function readPreferencesFile(): Promise<StoredPreferences | null> {
  try {
    const raw = await fs.readFile(userData("preferences.json"), "utf8");
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as StoredPreferences) : null;
  } catch {
    return null;
  }
}

/**
 * Recent files are written only by the main process, when the user actually opens
 * or saves a file. `files.openRecent` accepts nothing else, so the IPC cannot be
 * used to read arbitrary paths.
 */
async function addRecentFile(filePath: string): Promise<void> {
  const resolved = path.resolve(filePath);
  const prefs = (await readPreferencesFile()) ?? {};
  const recentFiles = rememberRecentFile(sanitizeRecentFiles(prefs.recentFiles), resolved);
  await atomicWrite(userData("preferences.json"), JSON.stringify({ ...prefs, recentFiles }, null, 2));
}

async function addRecentProject(folderPath: string): Promise<void> {
  const resolved = path.resolve(folderPath);
  const prefs = (await readPreferencesFile()) ?? {};
  const recentProjects = rememberRecentFile(sanitizeRecentFiles(prefs.recentProjects), resolved);
  await atomicWrite(userData("preferences.json"), JSON.stringify({ ...prefs, recentProjects }, null, 2));
}

async function addRecentProjectQuietly(folderPath: string): Promise<void> {
  try {
    await addRecentProject(folderPath);
  } catch {
    /* a failed recent-project write must not block opening the project */
  }
}

async function addRecentFileQuietly(filePath: string): Promise<void> {
  try {
    await addRecentFile(filePath);
  } catch {
    /* the list is a convenience: a failed write must not block opening a file */
  }
}

function queueOpenDocument(filePath: string): void {
  const resolved = path.resolve(filePath);
  if (!isMarkdownPath(resolved)) return;
  allowedRoots.add(path.dirname(resolved));
  void addRecentFileQuietly(resolved);
  pendingOpen = resolved;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.webContents.getURL()) {
    mainWindow.webContents.send("app.openDocument", resolved);
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

app.on("open-file", (event, filePath) => {
  event.preventDefault();
  queueOpenDocument(filePath);
});

if (process.platform === "win32") {
  app.setAppUserModelId("app.mdword.desktop");
}
if (process.platform === "linux") {
  app.setName("MDWord");
  app.setDesktopName(LINUX_DESKTOP_FILE);
  // Must run before app ready: otherwise Hyprland leaves safeStorage on basic_text.
  if (!app.commandLine.hasSwitch("password-store")) {
    app.commandLine.appendSwitch("password-store", linuxPasswordStore());
  }
}

const gotInstanceLock = app.requestSingleInstanceLock();
if (!gotInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    for (const filePath of markdownPathsFromArgv(argv)) queueOpenDocument(filePath);
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createWindow(): void {
  const icon = windowIcon();
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 320,
    minHeight: 600,
    show: false,
    title: "MDWord",
    ...(icon ? { icon } : {}),
    autoHideMenuBar: true,
    backgroundColor: omarchyTheme?.darkerBackground ?? "#e9e9e9",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    ...(process.platform === "darwin"
      ? {}
      : {
          titleBarOverlay: {
            ...titleBarColors(),
            height: 40
          }
        }),
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url) || url.startsWith("mailto:")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    // The preload bridge is attached to every navigation in this window, so a
    // production build must only ever show its own `mdword:` pages. The dev
    // server origin is allowed while developing.
    const devServer = isDev && /^http:\/\/(localhost|127\.0\.0\.1)([:/]|$)/i.test(url);
    if (!url.startsWith("mdword:") && !devServer) event.preventDefault();
  });

  if (isDev) {
    void mainWindow.loadURL("http://127.0.0.1:3000");
  } else {
    void mainWindow.loadURL("mdword://app/index.html");
  }
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.webContents.on("did-start-navigation", (_event, _url, _isInPlace, isMainFrame) => {
    if (isMainFrame) closeGuardReady = false;
  });
  mainWindow.on("close", (event) => {
    if (closeConfirmed || !mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.webContents.isCrashed()) {
      closeConfirmed = true;
      return;
    }
    event.preventDefault();
    closeRequested = true;
    if (closeGuardReady) mainWindow.webContents.send("app.requestClose");
  });
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const modifier = process.platform === "darwin" ? input.meta : input.control;
    if (!modifier || input.alt || input.shift) return;
    if (input.key.toLowerCase() !== "p") return;
    event.preventDefault();
    mainWindow?.webContents.send("app.print");
  });
  mainWindow.on("closed", () => {
    stopActiveWorkspaceWatch();
    allowPrintWindowClose = true;
    if (printWindow && !printWindow.isDestroyed()) printWindow.close();
    mainWindow = null;
    allowPrintWindowClose = false;
  });
}

app.whenReady().then(async () => {
  protocol.handle("mdword", async (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (rel === "" || rel === ".") rel = "index.html";
    if (rel === "__print.html") {
      if (!pendingPrintHtml) return new Response("No print document", { status: 404 });
      return new Response(withPrintCsp(pendingPrintHtml), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }
      });
    }
    const serve = async (target: string) => {
      const data = await fs.readFile(target);
      const type = STATIC_TYPES[path.extname(target).toLowerCase()] ?? "application/octet-stream";
      return new Response(data, { headers: { "content-type": type } });
    };
    for (const webRoot of staticRoots()) {
      const filePath = path.normalize(path.join(webRoot, rel));
      if (filePath !== webRoot && !filePath.startsWith(webRoot + path.sep)) continue;
      if (!existsSync(filePath)) continue;
      try {
        return await serve(filePath);
      } catch {
        /* try next root */
      }
    }
    if (rel === "index.html" || rel.endsWith(".html")) {
      for (const webRoot of staticRoots()) {
        const fallback = path.join(webRoot, "index.html");
        if (existsSync(fallback)) return serve(fallback);
      }
    }
    return new Response(`Missing ${rel}`, { status: 404 });
  });

  const sess = session.defaultSession;
  const allowPermission = (permission: string) =>
    permission === "fileSystem" || permission === "clipboard-sanitized-write";
  sess.setPermissionCheckHandler((_contents, permission) => allowPermission(permission));
  sess.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(allowPermission(permission));
  });

  Menu.setApplicationMenu(null);
  mkdirSync(userData("recovery"), { recursive: true });
  mkdirSync(userData("logs"), { recursive: true });
  omarchySession = omarchySessionPresent();
  omarchyTheme = readOmarchyWindowTheme();
  stopOmarchyThemeWatch = watchOmarchyWindowTheme((theme) => {
    omarchyTheme = theme;
    applyOmarchyThemeToWindow(mainWindow);
  });
  omarchyChrome = readOmarchyChromeStyle();
  stopOmarchyChromeWatch = watchOmarchyChromeStyle((style) => {
    omarchyChrome = style;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("app.omarchyChromeChanged", omarchyChrome);
    }
  });
  hyprlandRounding = await readHyprlandRounding();
  stopHyprlandRoundingWatch = watchHyprlandRounding((radius) => {
    hyprlandRounding = radius;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("app.omarchyRoundingChanged", hyprlandRounding);
    }
  });
  if (!isDev) {
    const desktopIcon = process.platform === "linux" ? await linuxDesktopIcon() : markdownFileIconPath();
    void writeMarkdownAssociation(app.getPath("exe"), process.platform, desktopIcon);
  }
  registerIpc();
  registerAutoUpdater();
  for (const filePath of markdownPathsFromArgv(process.argv)) queueOpenDocument(filePath);
  createWindow();
});

app.on("before-quit", () => {
  stopOmarchyThemeWatch?.();
  stopOmarchyThemeWatch = null;
  stopOmarchyChromeWatch?.();
  stopOmarchyChromeWatch = null;
  stopHyprlandRoundingWatch?.();
  stopHyprlandRoundingWatch = null;
  stopActiveWorkspaceWatch();
  killRunningShell();
  killAcpSessions();
  allowPrintWindowClose = true;
  if (printWindow && !printWindow.isDestroyed()) printWindow.close();
  if (!closeConfirmed) quitAfterClose = true;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

function registerIpc(): void {
  registerAssistantIpc();
  registerShellIpc((root) => projectRoots.has(path.resolve(root)));
  registerAcpIpc((root) => projectRoots.has(path.resolve(root)));
  const filesOpen = z.object({});
  ipcMain.handle("files.open", async () => {
    const result = await showOpenFileDialog(dialog.showOpenDialog.bind(dialog), mainWindow, {
      properties: ["openFile"],
      filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdown", "mkd"] }]
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const filePath = result.filePaths[0];
    allowedRoots.add(path.dirname(filePath));
    const content = await fs.readFile(filePath, "utf8");
    await addRecentFileQuietly(filePath);
    return { path: filePath, content };
  });

  ipcMain.handle("files.openRecent", async (_e, filePath: unknown) => {
    const resolved = path.resolve(z.string().min(1).parse(filePath));
    const prefs = await readPreferencesFile();
    if (!isRecentFile(sanitizeRecentFiles(prefs?.recentFiles), resolved)) {
      throw new Error("This file is not in the recent list");
    }
    const content = await fs.readFile(resolved, "utf8");
    allowedRoots.add(path.dirname(resolved));
    await addRecentFileQuietly(resolved);
    return { path: resolved, content };
  });

  ipcMain.handle("files.save", async (_e, payload: unknown) => {
    const parsed = z.object({ path: z.string(), content: z.string() }).parse(payload);
    const filePath = assertSafePath(parsed.path, [...allowedRoots]);
    await atomicWrite(filePath, parsed.content);
  });

  ipcMain.handle("files.saveAs", async (_e, payload: unknown) => {
    const parsed = z.object({ content: z.string(), suggestedName: z.string().optional() }).parse(payload);
    const result = await showSaveFileDialog(dialog.showSaveDialog.bind(dialog), mainWindow, {
      defaultPath: parsed.suggestedName,
      filters: [{ name: "Markdown", extensions: ["md"] }]
    });
    if (result.canceled || !result.filePath) return null;
    allowedRoots.add(path.dirname(result.filePath));
    await atomicWrite(result.filePath, parsed.content);
    await addRecentFileQuietly(result.filePath);
    return result.filePath;
  });

  ipcMain.handle("files.openFolder", async () => {
    const result = await showOpenFileDialog(dialog.showOpenDialog.bind(dialog), mainWindow, {
      properties: ["openDirectory"]
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const root = result.filePaths[0];
    allowedRoots.add(root);
    projectRoots.add(path.resolve(root));
    await addRecentProjectQuietly(root);
    return root;
  });

  ipcMain.handle("files.openRecentFolder", async (_e, folderPath: unknown) => {
    const resolved = path.resolve(z.string().min(1).parse(folderPath));
    const prefs = await readPreferencesFile();
    if (!isRecentFile(sanitizeRecentFiles(prefs?.recentProjects), resolved)) {
      throw new Error("This project is not in the recent list");
    }
    allowedRoots.add(resolved);
    projectRoots.add(resolved);
    await addRecentProjectQuietly(resolved);
    return resolved;
  });

  ipcMain.handle("files.list", async (_e, folder: unknown) => {
    const root = assertSafePath(z.string().parse(folder), [...allowedRoots]);
    const out: { path: string; name: string; isDirectory: boolean; modifiedMs?: number }[] = [];

    async function walk(dir: string, depth: number): Promise<void> {
      if (depth > MAX_WORKSPACE_LIST_DEPTH || out.length >= MAX_WORKSPACE_LIST_ENTRIES) return;
      let entries: import("node:fs").Dirent[];
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      const subdirs: string[] = [];
      const mdStats: Promise<void>[] = [];
      for (const entry of entries) {
        if (out.length >= MAX_WORKSPACE_LIST_ENTRIES) return;
        if (shouldSkipWorkspaceFile(entry.name)) continue;
        if (entry.isSymbolicLink()) continue;
        const isDirectory = entry.isDirectory();
        if (isDirectory && shouldSkipWorkspaceDir(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (isDirectory) {
          out.push({ path: full, name: entry.name, isDirectory: true });
          subdirs.push(full);
          continue;
        }
        if (isMarkdownFileName(entry.name)) {
          const item: (typeof out)[number] = { path: full, name: entry.name, isDirectory: false };
          out.push(item);
          mdStats.push(
            fs
              .stat(full)
              .then((st) => {
                item.modifiedMs = st.mtimeMs;
              })
              .catch(() => undefined)
          );
          continue;
        }
        out.push({ path: full, name: entry.name, isDirectory: false });
      }
      await Promise.all(mdStats);
      await Promise.all(subdirs.map((sub) => walk(sub, depth + 1)));
    }

    await walk(root, 0);
    return out;
  });

  ipcMain.handle("files.watchWorkspace", async (_e, folder: unknown) => {
    const resolved = assertSafePath(z.string().parse(folder), [...allowedRoots]);
    stopActiveWorkspaceWatch();
    watchedWorkspaceRoot = resolved;
    const rawFolder = z.string().parse(folder);
    stopWorkspaceWatch = watchWorkspaceFolder(resolved, () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("files.workspaceChanged", rawFolder);
      }
    });
  });

  ipcMain.handle("files.unwatchWorkspace", async (_e, folder: unknown) => {
    if (typeof folder === "string" && folder.length > 0) {
      stopActiveWorkspaceWatch(folder);
    } else {
      stopActiveWorkspaceWatch();
    }
  });

  ipcMain.handle("files.read", async (_e, filePath: unknown) => {
    const resolved = assertSafePath(z.string().parse(filePath), [...allowedRoots]);
    return fs.readFile(resolved, "utf8");
  });

  ipcMain.handle("files.readBytes", async (_e, filePath: unknown) => {
    const resolved = assertSafePath(z.string().parse(filePath), [...allowedRoots]);
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) throw new Error("Not a file");
    if (stat.size > 20 * 1024 * 1024) throw new Error("File is larger than 20 MB");
    return new Uint8Array(await fs.readFile(resolved));
  });

  ipcMain.handle("files.readDataUrl", async (_e, filePath: unknown) => {
    const resolved = assertImageRead(z.string().parse(filePath));
    const buf = await fs.readFile(resolved);
    return `data:${imageMimeFromPath(resolved)};base64,${buf.toString("base64")}`;
  });

  ipcMain.handle("files.readMany", async (_e, payload: unknown) => {
    const paths = z.array(z.string()).parse(payload);
    const out: { path: string; content: string }[] = [];
    const maxBytes = 512 * 1024;
    const concurrency = 24;
    let next = 0;
    const workers = Array.from({ length: Math.min(concurrency, Math.max(paths.length, 0)) }, async () => {
      while (next < paths.length) {
        const requested = paths[next]!;
        next += 1;
        try {
          const resolved = assertSafePath(requested, [...allowedRoots]);
          const handle = await fs.open(resolved, "r");
          try {
            const st = await handle.stat();
            const len = Math.min(st.size, maxBytes);
            const buf = Buffer.allocUnsafe(len);
            const { bytesRead } = await handle.read(buf, 0, len, 0);
            out.push({ path: requested, content: buf.subarray(0, bytesRead).toString("utf8") });
          } finally {
            await handle.close();
          }
        } catch {
          /* unreadable files are skipped */
        }
      }
    });
    await Promise.all(workers);
    return out;
  });

  ipcMain.handle("files.write", async (_e, payload: unknown) => {
    const parsed = z.object({ path: z.string(), content: z.string() }).parse(payload);
    await atomicWrite(assertSafePath(parsed.path, [...allowedRoots]), parsed.content);
  });

  ipcMain.handle("files.exists", async (_e, filePath: unknown) => {
    try {
      await fs.access(assertSafePath(z.string().parse(filePath), [...allowedRoots]));
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle("files.rename", async (_e, payload: unknown) => {
    const parsed = z.object({ from: z.string(), to: z.string() }).parse(payload);
    const from = assertSafePath(parsed.from, [...allowedRoots]);
    const to = assertSafePath(parsed.to, [...allowedRoots]);
    await fs.rename(from, to);
  });

  ipcMain.handle("files.mkdir", async (_e, filePath: unknown) => {
    const resolved = assertSafePath(z.string().parse(filePath), [...allowedRoots]);
    await fs.mkdir(resolved, { recursive: true });
  });

  ipcMain.handle("files.copy", async (_e, payload: unknown) => {
    const parsed = z.object({ from: z.string(), to: z.string() }).parse(payload);
    const from = assertSafePath(parsed.from, [...allowedRoots]);
    const to = assertSafePath(parsed.to, [...allowedRoots]);
    if (from === to) return;
    await fs.cp(from, to, { recursive: true, errorOnExist: true, force: false });
  });

  ipcMain.handle("files.remove", async (_e, filePath: unknown) => {
    const resolved = assertSafePath(z.string().parse(filePath), [...allowedRoots]);
    if ([...allowedRoots].some((root) => path.resolve(root) === resolved)) {
      throw new Error("Cannot delete the open project");
    }
    await fs.rm(resolved, { recursive: true, force: false });
  });

  ipcMain.handle("files.copyIntoAssets", async (_e, payload: unknown) => {
    const parsed = z.object({ sourcePath: z.string(), workspaceRoot: z.string() }).parse(payload);
    const root = assertSafePath(parsed.workspaceRoot, [...allowedRoots]);
    const source = path.resolve(parsed.sourcePath);
    const assets = path.join(root, "images");
    await fs.mkdir(assets, { recursive: true });
    const dest = path.join(assets, path.basename(source));
    await fs.copyFile(source, dest);
    return path.relative(root, dest).replace(/\\/g, "/");
  });

  ipcMain.on("app.omarchySession", (event) => {
    event.returnValue = omarchySession;
  });
  ipcMain.on("app.omarchyTheme", (event) => {
    event.returnValue = omarchyTheme;
  });
  ipcMain.handle("app.getOmarchyTheme", async () => omarchyTheme);
  ipcMain.on("app.omarchyChrome", (event) => {
    event.returnValue = omarchyChrome;
  });
  ipcMain.handle("app.getOmarchyChrome", async () => omarchyChrome);
  ipcMain.on("app.omarchyRounding", (event) => {
    event.returnValue = hyprlandRounding;
  });
  ipcMain.handle("app.getOmarchyRounding", async () => hyprlandRounding);

  ipcMain.handle("app.setTitleBarOverlayHeight", (event, height: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win !== mainWindow || process.platform === "darwin") return;
    const parsed = z.number().int().min(20).max(64).parse(height);
    titleBarOverlayHeight = parsed;
    win.setTitleBarOverlay({ ...titleBarColors(), height: parsed });
  });

  ipcMain.handle("app.setMinimumWidth", (event, width: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win !== mainWindow) return;
    const parsed = z.number().int().min(160).max(1600).parse(width);
    const [, minHeight] = win.getMinimumSize();
    win.setMinimumSize(parsed, minHeight || 600);
  });

  ipcMain.handle("app.getPreferences", async () => readPreferencesFile());

  ipcMain.handle("files.removeRecent", async (_e, filePath: unknown) => {
    const target = z.string().min(1).parse(filePath);
    const prefs = (await readPreferencesFile()) ?? {};
    const recentFiles = forgetRecentFile(sanitizeRecentFiles(prefs.recentFiles), target);
    await atomicWrite(userData("preferences.json"), JSON.stringify({ ...prefs, recentFiles }, null, 2));
  });

  ipcMain.handle("files.removeRecentFolder", async (_e, folderPath: unknown) => {
    const target = z.string().min(1).parse(folderPath);
    const prefs = (await readPreferencesFile()) ?? {};
    const recentProjects = forgetRecentFile(sanitizeRecentFiles(prefs.recentProjects), target);
    await atomicWrite(userData("preferences.json"), JSON.stringify({ ...prefs, recentProjects }, null, 2));
  });

  ipcMain.handle("app.setPreferences", async (_e, prefs: unknown) => {
    const incoming: StoredPreferences =
      prefs && typeof prefs === "object" ? { ...(prefs as StoredPreferences) } : {};
    // The recent list is owned by the main process: `files.openRecent` trusts it,
    // so a renderer must not be able to add paths to it through preferences.
    delete incoming.recentFiles;
    delete incoming.recentProjects;
    const current = (await readPreferencesFile()) ?? {};
    const recentFiles = sanitizeRecentFiles(current.recentFiles);
    const recentProjects = sanitizeRecentFiles(current.recentProjects);
    await atomicWrite(
      userData("preferences.json"),
      JSON.stringify({ ...incoming, recentFiles, recentProjects }, null, 2)
    );
  });

  ipcMain.handle("app.writeRecovery", async (_e, payload: unknown) => {
    const parsed = z.object({ id: z.string(), content: z.string(), meta: z.record(z.string(), z.unknown()) }).parse(payload);
    const safeId = parsed.id.replace(/[^a-zA-Z0-9_-]/g, "_");
    await atomicWrite(userData("recovery", `${safeId}.md`), parsed.content);
    await atomicWrite(userData("recovery", `${safeId}.json`), JSON.stringify(parsed.meta));
  });

  ipcMain.handle("app.readRecovery", async (_e, id: unknown) => {
    const safeId = z.string().parse(id).replace(/[^a-zA-Z0-9_-]/g, "_");
    try {
      return await fs.readFile(userData("recovery", `${safeId}.md`), "utf8");
    } catch {
      return null;
    }
  });

  ipcMain.handle("app.clearRecovery", async (_e, id: unknown) => {
    const safeId = z.string().parse(id).replace(/[^a-zA-Z0-9_-]/g, "_");
    await fs.rm(userData("recovery", `${safeId}.md`), { force: true });
    await fs.rm(userData("recovery", `${safeId}.json`), { force: true });
  });

  ipcMain.handle("app.takeLaunchFile", async () => {
    const next = pendingOpen;
    pendingOpen = null;
    return next;
  });

  ipcMain.on("app.closeGuardReady", () => {
    closeGuardReady = true;
    if (closeRequested && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("app.requestClose");
    }
  });

  ipcMain.on("app.cancelClose", () => {
    quitAfterClose = false;
    closeRequested = false;
  });

  ipcMain.on("app.allowClose", () => {
    closeConfirmed = true;
    closeRequested = false;
    if (!mainWindow || mainWindow.isDestroyed()) {
      app.quit();
      return;
    }
    if (quitAfterClose) app.quit();
    else mainWindow.close();
  });

  ipcMain.handle("app.getMarkdownAssociation", async () => getMarkdownAssociationStatus());

  ipcMain.handle("app.setMarkdownAssociation", async () => {
    if (isDev) return getMarkdownAssociationStatus();
    return registerMarkdownAssociation(
      app.getPath("exe"),
      process.platform,
      process.platform === "linux" ? await linuxDesktopIcon() : markdownFileIconPath()
    );
  });

  ipcMain.handle("app.updateStatus", async () => currentUpdateStatus());
  ipcMain.handle("app.checkForUpdates", async () => checkForUpdates(true));
  ipcMain.handle("app.installUpdate", async () => {
    // The renderer saves every dirty tab before asking; skip the close guard so
    // quitAndInstall can replace the app instead of opening the unsaved dialog.
    closeConfirmed = true;
    closeRequested = false;
    installUpdate(() => {
      closeConfirmed = false;
    });
  });

  ipcMain.handle("app.exportDiagnostics", async () => {
    return {
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      platform: process.platform,
      logs: [`recoveryDir=${userData("recovery")}`, ...readUpdateLog()]
    };
  });

  ipcMain.handle("export.pdf", async (_e, payload: unknown) => {
    const parsed = z
      .object({
        html: z.string(),
        suggestedName: z.string().optional(),
        sourcePath: z.string().optional().nullable()
      })
      .parse(payload);
    const defaultPath = pdfDefaultPath(parsed.suggestedName, parsed.sourcePath ?? undefined);
    return printJobs.run(async () => {
      pendingPrintHtml = parsed.html;
      try {
        const win = getPrintWindow();
        // Generate the PDF while the user picks a path — the save dialog was the
        // main perceived delay because it previously opened only after printToPDF.
        const pdfPromise = renderPrintPdf(win);
        const saveOptions = {
          filters: [{ name: "PDF", extensions: ["pdf"] }],
          defaultPath
        };
        const save = await showSaveFileDialog(dialog.showSaveDialog.bind(dialog), mainWindow, saveOptions);
        const pdf = await pdfPromise;
        if (!save.canceled && save.filePath) await fs.writeFile(save.filePath, pdf);
        return pdf;
      } finally {
        pendingPrintHtml = null;
      }
    });
  });

  ipcMain.handle("export.docx", async (_e, payload: unknown) => {
    const parsed = z
      .object({
        bytes: z.instanceof(Uint8Array).refine((b) => b.byteLength > 0 && b.byteLength <= 50 * 1024 * 1024, {
          message: "Invalid DOCX size"
        }),
        suggestedName: z.string().optional(),
        sourcePath: z.string().optional().nullable()
      })
      .parse(payload);
    const defaultPath = exportDefaultPath("docx", parsed.suggestedName, parsed.sourcePath ?? undefined);
    const saveOptions = {
      filters: [{ name: "Word Document", extensions: ["docx"] }],
      defaultPath
    };
    const save = await showSaveFileDialog(dialog.showSaveDialog.bind(dialog), mainWindow, saveOptions);
    if (save.canceled || !save.filePath) return false;
    await fs.writeFile(save.filePath, Buffer.from(parsed.bytes.buffer, parsed.bytes.byteOffset, parsed.bytes.byteLength));
    return true;
  });

  ipcMain.handle("export.print", async (_e, payload: unknown) => {
    const parsed = z
      .object({
        html: z.string(),
        suggestedName: z.string().optional(),
        pageWidthMicrons: z.number().optional(),
        pageHeightMicrons: z.number().optional()
      })
      .parse(payload);
    const pageSize =
      parsed.pageWidthMicrons && parsed.pageHeightMicrons
        ? { width: parsed.pageWidthMicrons, height: parsed.pageHeightMicrons }
        : undefined;
    const options: Electron.WebContentsPrintOptions = usesSystemPrintDialog(process.platform)
      ? {}
      : { silent: false, printBackground: true, ...(pageSize ? { pageSize } : {}) };
    return printJobs.run(async ({ isSuperseded }) => {
      pendingPrintHtml = parsed.html;
      let win: BrowserWindow | null = null;
      let showedPrintWindow = false;
      const preventClose = (event: Electron.Event) => {
        if (!allowPrintWindowClose) event.preventDefault();
      };
      try {
        win = getPrintWindow();
        await loadPrintDocument(win);
        const title = sanitizeExportFileName(parsed.suggestedName?.replace(/\.pdf$/i, "") || "document");
        await win.webContents.executeJavaScript(
          `document.title = ${JSON.stringify(title)}`
        );
        if (process.platform === "linux") {
          if (isSuperseded()) return;
          placePrintPreview(win);
          await win.webContents.executeJavaScript(PRINT_PREVIEW_SCRIPT);
          if (isSuperseded()) return;
          win.show();
          win.focus();
          showedPrintWindow = true;
          const choice = await printJobs.waitForPreview(win.isDestroyed());
          if (choice !== "print" || win.isDestroyed()) return;
          await win.webContents.executeJavaScript(
            `document.getElementById("mdword-print-preview-bar")?.remove(); document.body.style.paddingTop = "";`
          );
          allowPrintWindowClose = false;
          win.on("close", preventClose);
        }
        // Keep the print document available until the dialog closes. Clearing it
        // earlier makes a reload during printing return "No print document".
        await printWithDialog(win, options);
      } finally {
        if (win && !win.isDestroyed()) {
          win.off("close", preventClose);
          if (showedPrintWindow) win.hide();
          if (!mainWindow) win.close();
        }
        pendingPrintHtml = null;
      }
    });
  });

  ipcMain.handle("shell.openExternal", async (_e, url: unknown) => {
    const parsed = z.string().url().parse(url);
    if (!/^https?:/i.test(parsed) && !parsed.startsWith("mailto:")) return;
    await shell.openExternal(parsed);
  });

  void filesOpen;
  void existsSync;
  void createWriteStream;
}
