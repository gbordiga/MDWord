import {
  defaultPreferences,
  isNotAllowedError,
  isUserAbort,
  MAX_WORKSPACE_LIST_DEPTH,
  MAX_WORKSPACE_LIST_ENTRIES,
  sanitizeExportFileName,
  shouldSkipWorkspaceDir,
  shouldSkipWorkspaceFile,
  type HostApi,
  type OpenDocumentResult,
  type UserPreferences
} from "@mdword/shared";
import { isNativeApp, openNativeUrl, shareNativeFile, writeNativeBinaryFile, writeNativeDocument } from "./native";
import { APP_VERSION } from "./appVersion";
import { createWebAssistantHost } from "./assistant/webHost";
import { createElectronAssistantHost, type ElectronAssistantBridge } from "./assistant/electronHost";

const DB = "mdword";
const PREFS = "preferences";
const RECOVERY = "recovery";
const ASSISTANT_HISTORY = "assistantHistory";

export function isElectron(): boolean {
  return typeof window !== "undefined" && Boolean((window as Window & { mdword?: HostApi }).mdword);
}

let electronHost: HostApi | null = null;

export function getHost(): HostApi {
  if (typeof window !== "undefined" && (window as Window & { mdword?: HostApi }).mdword) {
    const bridged = (window as Window & { mdword: HostApi }).mdword;
    if (!electronHost) {
      // The preload exposes raw request primitives; turn them into `fetch` here,
      // because a Response cannot cross the context bridge.
      const bridge = (bridged as { assistant?: unknown }).assistant as ElectronAssistantBridge | undefined;
      electronHost = bridge
        ? { ...bridged, assistant: createElectronAssistantHost(bridge) }
        : bridged;
    }
    return electronHost;
  }
  if (isNativeApp()) return capacitorHost;
  return webHost;
}

async function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of [PREFS, RECOVERY, ASSISTANT_HISTORY]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(store: string, key: string): Promise<T | undefined> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(store: string, key: string, value: unknown): Promise<void> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

type FsHandle = {
  name: string;
  kind: "file" | "directory";
  getFile(): Promise<File>;
  createWritable(): Promise<{
    write: (data: string | BufferSource) => Promise<void>;
    close: () => Promise<void>;
    abort?: () => Promise<void>;
  }>;
  move?: (dest: string | DirHandle, newName?: string) => Promise<void>;
  queryPermission?: (opts: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (opts: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
};

type DirHandle = {
  name: string;
  kind?: "directory";
  entries(): AsyncIterable<[string, FsHandle | DirHandle]>;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FsHandle>;
  removeEntry(name: string, opts?: { recursive?: boolean }): Promise<void>;
  move?: (dest: string | DirHandle, newName?: string) => Promise<void>;
  queryPermission?: (opts: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (opts: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
};

type WindowFs = Window & {
  showOpenFilePicker?: (opts?: unknown) => Promise<FsHandle[]>;
  showSaveFilePicker?: (opts?: unknown) => Promise<FsHandle>;
  showDirectoryPicker?: (opts?: { mode?: "read" | "readwrite" }) => Promise<DirHandle>;
};

const fileHandles = new Map<string, FsHandle>();
const fileTexts = new Map<string, string>();

export function primeHostFile(path: string, content: string): void {
  fileTexts.set(path, content);
  const name = path.split(/[/\\]/).pop();
  if (name) fileTexts.set(name, content);
}
const dirHandles = new Map<string, DirHandle>();
let folderHandle: DirHandle | null = null;
let folderRoot: string | null = null;

function isDirectoryHandle(handle: FsHandle | DirHandle): handle is DirHandle {
  return handle.kind === "directory";
}

async function collectFolderEntries(
  dir: DirHandle,
  prefix: string,
  depth: number,
  out: { path: string; name: string; isDirectory: boolean }[]
): Promise<void> {
  if (depth > MAX_WORKSPACE_LIST_DEPTH || out.length >= MAX_WORKSPACE_LIST_ENTRIES) return;
  await ensureHandleAccess(dir, "read");
  for await (const [name, handle] of dir.entries()) {
    if (out.length >= MAX_WORKSPACE_LIST_ENTRIES) return;
    if (shouldSkipWorkspaceFile(name)) continue;
    const isDirectory = isDirectoryHandle(handle);
    if (isDirectory && shouldSkipWorkspaceDir(name)) continue;
    const filePath = `${prefix}/${name}`;
    out.push({ path: filePath, name, isDirectory });
    if (isDirectory) {
      dirHandles.set(filePath, handle);
      await collectFolderEntries(handle, filePath, depth + 1, out);
      continue;
    }
    const fileHandle = handle as FsHandle;
    fileHandles.set(filePath, fileHandle);
    if (!fileHandles.has(name)) fileHandles.set(name, fileHandle);
  }
}

async function queryHandleAccess(handle: FsHandle | DirHandle, mode: "read" | "readwrite"): Promise<boolean> {
  try {
    if (typeof handle.queryPermission !== "function") return true;
    return (await handle.queryPermission({ mode })) === "granted";
  } catch {
    return false;
  }
}

async function ensureHandleAccess(handle: FsHandle | DirHandle, mode: "read" | "readwrite"): Promise<boolean> {
  try {
    if (await queryHandleAccess(handle, mode)) return true;
    if (typeof handle.requestPermission === "function") {
      return (await handle.requestPermission({ mode })) === "granted";
    }
    return true;
  } catch {
    return false;
  }
}

let writeQueue: Promise<void> = Promise.resolve();

function enqueueWrite<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function closeWritable(
  writable: { close: () => Promise<void>; abort?: () => Promise<void> },
  failed: boolean
): Promise<void> {
  try {
    if (failed && typeof writable.abort === "function") await writable.abort();
    else await writable.close();
  } catch {
    /* already closed */
  }
}

/** Chromium rejects createWritable without granted write permission (or a live user gesture). */
async function writeFileHandle(handle: FsHandle, data: string | BufferSource): Promise<void> {
  let allowed = await ensureHandleAccess(handle, "readwrite");
  if (!allowed && folderHandle) allowed = await ensureHandleAccess(folderHandle, "readwrite");
  if (!allowed) {
    throw Object.assign(new Error("This browser did not allow writing this file"), { name: "NotAllowedError" });
  }
  const writable = await handle.createWritable();
  try {
    await writable.write(data);
    await closeWritable(writable, false);
  } catch (error) {
    await closeWritable(writable, true);
    throw error;
  }
}

async function writeFileHandleRetry(handle: FsHandle, data: string | BufferSource): Promise<void> {
  try {
    await writeFileHandle(handle, data);
  } catch (error) {
    if (!isNotAllowedError(error)) throw error;
    if (folderHandle) await ensureHandleAccess(folderHandle, "readwrite");
    await ensureHandleAccess(handle, "readwrite");
    await writeFileHandle(handle, data);
  }
}

async function prepareWriteAccess(path?: string): Promise<void> {
  if (folderHandle) await ensureHandleAccess(folderHandle, "readwrite");
  if (!path) return;
  const handle = fileHandles.get(path) ?? fileHandles.get(path.split("/").pop() ?? path);
  if (handle) await ensureHandleAccess(handle, "readwrite");
}

async function textFromHandle(handle: FsHandle, key: string): Promise<string> {
  const cached = fileTexts.get(key);
  if (cached !== undefined) return cached;
  await ensureHandleAccess(handle, "read");
  const file = await handle.getFile();
  const text = await file.text();
  fileTexts.set(key, text);
  return text;
}

function workspaceDirname(full: string, root: string): string {
  const idx = Math.max(full.lastIndexOf("/"), full.lastIndexOf("\\"));
  if (idx <= 0) return root;
  const parent = full.slice(0, idx);
  return parent.length >= root.length ? parent : root;
}

function workspaceBasename(full: string): string {
  return full.split(/[/\\]/).pop() || full;
}

function splitRel(full: string, root: string): string[] {
  if (full === root) return [];
  const rest = full.startsWith(`${root}/`)
    ? full.slice(root.length + 1)
    : full.startsWith(`${root}\\`)
      ? full.slice(root.length + 1)
      : "";
  return rest.split(/[/\\]/).filter(Boolean);
}

async function ensureFolderWritable(): Promise<void> {
  if (!folderHandle) throw new Error("No folder is open");
  const ok = await ensureHandleAccess(folderHandle, "readwrite");
  if (!ok) throw new Error("This browser did not allow writing in the project");
}

async function resolveDir(path: string, create: boolean): Promise<DirHandle> {
  if (!folderHandle || !folderRoot) throw new Error("No folder is open");
  if (path === folderRoot) return folderHandle;
  const cached = !create ? dirHandles.get(path) : undefined;
  if (cached) return cached;
  let dir = folderHandle;
  let acc = folderRoot;
  for (const part of splitRel(path, folderRoot)) {
    dir = await dir.getDirectoryHandle(part, { create });
    acc = `${acc}/${part}`;
    dirHandles.set(acc, dir);
  }
  return dir;
}

async function writeBytes(path: string, data: string | BufferSource): Promise<void> {
  await ensureFolderWritable();
  if (!folderRoot) throw new Error("No folder is open");
  const parent = await resolveDir(workspaceDirname(path, folderRoot), true);
  const handle = await parent.getFileHandle(workspaceBasename(path), { create: true });
  fileHandles.set(path, handle);
  await enqueueWrite(() => writeFileHandleRetry(handle, data));
  if (typeof data === "string") {
    fileTexts.set(path, data);
    fileTexts.set(handle.name, data);
  }
}

async function copyFileBytes(from: string, to: string): Promise<void> {
  const handle = fileHandles.get(from) ?? fileHandles.get(workspaceBasename(from));
  if (handle) {
    await ensureHandleAccess(handle, "read");
    const file = await handle.getFile();
    await writeBytes(to, await file.arrayBuffer());
    return;
  }
  const text = fileTexts.get(from) ?? fileTexts.get(workspaceBasename(from));
  if (text === undefined) throw new Error("File handle missing");
  await writeBytes(to, text);
}

async function copyPath(from: string, to: string): Promise<void> {
  const fromDir = dirHandles.get(from) ?? (await resolveDirIfExists(from));
  if (fromDir) {
    await resolveDir(to, true);
    for await (const [name] of fromDir.entries()) {
      await copyPath(`${from}/${name}`, `${to}/${name}`);
    }
    return;
  }
  await copyFileBytes(from, to);
}

async function resolveDirIfExists(path: string): Promise<DirHandle | null> {
  try {
    return await resolveDir(path, false);
  } catch {
    return null;
  }
}

function pickFileWithInput(accept = ".md,.markdown,text/markdown"): Promise<OpenDocumentResult | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    let settled = false;
    const onWindowFocus = () => {
      window.setTimeout(() => {
        if (!input.files?.length) finish(null);
      }, 400);
    };
    const finish = (value: OpenDocumentResult | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("focus", onWindowFocus);
      resolve(value);
    };
    input.addEventListener("cancel", () => finish(null));
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return finish(null);
      finish({ path: file.name, content: await file.text() });
    };
    window.addEventListener("focus", onWindowFocus);
    input.click();
  });
}

function download(name: string, content: string, type = "text/markdown"): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadBytes(name: string, bytes: Uint8Array, type: string): void {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export const webHost: HostApi = {
  platform: "web",
  files: {
    async open(): Promise<OpenDocumentResult | null> {
      return pickFileWithInput();
    },
    async openPath(path: string) {
      const cached = fileTexts.get(path) ?? fileTexts.get(path.split("/").pop() ?? path);
      if (cached !== undefined) return { path, content: cached };
      const handle = fileHandles.get(path) ?? fileHandles.get(path.split("/").pop() ?? path);
      if (!handle) throw new Error("File is not available in this browser session");
      const content = await textFromHandle(handle, path);
      return { path, content };
    },
    async save({ path, content }) {
      const handle = fileHandles.get(path);
      if (handle) {
        try {
          await enqueueWrite(() => writeFileHandleRetry(handle, content));
          fileTexts.set(path, content);
          fileTexts.set(handle.name, content);
          return;
        } catch (error) {
          if (!isNotAllowedError(error)) throw error;
          throw Object.assign(new Error("This browser blocked writing the open file. Try Save As."), {
            name: "NotAllowedError"
          });
        }
      }
      if (isNativeApp()) {
        await writeNativeDocument(path || "document.md", content);
        nativeWritten.add(path || "document.md");
        return;
      }
      // A file of the open project whose handle was not cached: write it in the folder, never download it.
      if (folderHandle && folderRoot && path.startsWith(`${folderRoot}/`)) {
        await writeBytes(path, content);
        return;
      }
      download(path || "document.md", content);
    },
    async saveAs(content, suggestedName = "document.md") {
      if (isNativeApp()) {
        const name = suggestedName || "document.md";
        const uri = await writeNativeDocument(name, content);
        nativeWritten.add(name);
        await shareNativeFile("Save MDWord document", uri);
        return name;
      }
      const pick = (window as WindowFs).showSaveFilePicker;
      if (pick) {
        try {
          // With a project open the dialog starts in its folder, and a file saved there joins the project.
          const handle = await pick({
            suggestedName,
            ...(folderHandle ? { startIn: folderHandle } : {}),
            types: [{ description: "Markdown", accept: { "text/markdown": [".md", ".markdown"] } }]
          });
          let path = handle.name;
          if (folderHandle && folderRoot) {
            const within = (await (folderHandle as DirHandle & {
              resolve?: (h: FsHandle) => Promise<string[] | null>;
            }).resolve?.(handle)) ?? null;
            if (within && within.length > 0) path = [folderRoot, ...within].join("/");
          }
          fileHandles.set(path, handle);
          await enqueueWrite(() => writeFileHandleRetry(handle, content));
          fileTexts.set(path, content);
          fileTexts.set(handle.name, content);
          return path;
        } catch (error) {
          if (isUserAbort(error)) return null;
          throw error;
        }
      }
      download(suggestedName, content);
      return suggestedName;
    },
    async openFolder() {
      const picker = (window as WindowFs).showDirectoryPicker;
      if (!picker) return null;
      try {
        const dir = (await picker({ mode: "readwrite" })) as unknown as DirHandle;
        const writable = await ensureHandleAccess(dir, "readwrite");
        if (!writable) await ensureHandleAccess(dir, "read");
        folderHandle = dir;
        folderRoot = dir.name;
        dirHandles.clear();
        dirHandles.set(dir.name, dir);
        return dir.name;
      } catch (error) {
        if (isUserAbort(error)) return null;
        throw error;
      }
    },
    async list(folder) {
      if (!folderHandle) return [];
      folderRoot = folder;
      dirHandles.clear();
      dirHandles.set(folder, folderHandle);
      const out: { path: string; name: string; isDirectory: boolean }[] = [];
      await collectFolderEntries(folderHandle, folder, 0, out);
      return out;
    },
    async readBytes(path) {
      const handle = fileHandles.get(path) ?? fileHandles.get(path.split("/").pop() ?? path);
      if (!handle) throw new Error("File handle missing");
      const file = await handle.getFile();
      if (file.size > 20 * 1024 * 1024) throw new Error("File is larger than 20 MB");
      return new Uint8Array(await file.arrayBuffer());
    },
    async read(path) {
      const cached = fileTexts.get(path) ?? fileTexts.get(path.split("/").pop() ?? path);
      if (cached !== undefined) return cached;
      const handle = fileHandles.get(path) ?? fileHandles.get(path.split("/").pop() ?? path);
      if (!handle) throw new Error("File handle missing");
      return textFromHandle(handle, path);
    },
    async readDataUrl(path) {
      const cached = fileTexts.get(path) ?? fileTexts.get(path.split("/").pop() ?? path);
      if (cached?.startsWith("data:image/")) return cached;
      const handle = fileHandles.get(path) ?? fileHandles.get(path.split("/").pop() ?? path);
      if (!handle) throw new Error("File handle missing");
      const file = await handle.getFile();
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? "");
          if (!result.startsWith("data:image/")) reject(new Error("not-image"));
          else resolve(result);
        };
        reader.onerror = () => reject(reader.error ?? new Error("read-failed"));
        reader.readAsDataURL(file);
      });
    },
    async readMany(paths) {
      const out: { path: string; content: string }[] = [];
      const concurrency = 8;
      let next = 0;
      const workers = Array.from({ length: Math.min(concurrency, paths.length) }, async () => {
        while (next < paths.length) {
          const filePath = paths[next]!;
          next += 1;
          try {
            out.push({ path: filePath, content: await this.read(filePath) });
          } catch {
            /* unreadable files are skipped */
          }
        }
      });
      await Promise.all(workers);
      return out;
    },
    async write(path, content) {
      if (fileHandles.has(path)) {
        await this.save({ path, content });
        return;
      }
      if (folderHandle && folderRoot) {
        await writeBytes(path, content);
        return;
      }
      await this.save({ path, content });
    },
    async exists(path) {
      if (!folderHandle || !folderRoot) return fileHandles.has(path);
      if (path === folderRoot) return true;
      try {
        const parent = await resolveDir(workspaceDirname(path, folderRoot), false);
        const name = workspaceBasename(path);
        try {
          await parent.getFileHandle(name);
          return true;
        } catch {
          /* not a file */
        }
        try {
          await parent.getDirectoryHandle(name);
          return true;
        } catch {
          return false;
        }
      } catch {
        return fileHandles.has(path) || dirHandles.has(path);
      }
    },
    async rename(from, to) {
      if (from === to) return;
      await ensureFolderWritable();
      if (!folderRoot) throw new Error("No folder is open");
      const fromParent = workspaceDirname(from, folderRoot);
      const toParent = workspaceDirname(to, folderRoot);
      const newName = workspaceBasename(to);
      const oldName = workspaceBasename(from);
      if (fromParent === toParent) {
        const file = fileHandles.get(from);
        if (file && typeof file.move === "function") {
          await file.move(newName);
          fileHandles.delete(from);
          fileHandles.set(to, file);
          const text = fileTexts.get(from);
          if (text !== undefined) {
            fileTexts.delete(from);
            fileTexts.set(to, text);
          }
          return;
        }
        const dir = dirHandles.get(from);
        if (dir && typeof dir.move === "function") {
          await dir.move(newName);
          dirHandles.delete(from);
          dirHandles.set(to, dir);
          return;
        }
      }
      await copyPath(from, to);
      const parent = await resolveDir(fromParent, false);
      await parent.removeEntry(oldName, { recursive: true });
      fileHandles.delete(from);
      dirHandles.delete(from);
      fileTexts.delete(from);
    },
    async mkdir(path) {
      await ensureFolderWritable();
      await resolveDir(path, true);
    },
    async copy(from, to) {
      if (from === to) return;
      await ensureFolderWritable();
      await copyPath(from, to);
    },
    async remove(path) {
      const name = path.split(/[/\\]/).pop() ?? path;
      fileTexts.delete(path);
      fileTexts.delete(name);
      fileHandles.delete(path);
      fileHandles.delete(name);
      dirHandles.delete(path);
      if (!folderRoot) return;
      await ensureFolderWritable();
      if (path === folderRoot) throw new Error("Cannot delete the open project");
      const parent = await resolveDir(workspaceDirname(path, folderRoot), false);
      await parent.removeEntry(workspaceBasename(path), { recursive: true });
    },
    async copyIntoAssets() {
      throw new Error("Copy into assets is available in the desktop app");
    },
    async canWrite(path: string) {
      if (nativeWritten.has(path)) return true;
      const handle = fileHandles.get(path) ?? fileHandles.get(path.split("/").pop() ?? path);
      if (handle) return queryHandleAccess(handle, "readwrite");
      if (folderHandle) return queryHandleAccess(folderHandle, "readwrite");
      return false;
    },
    async prepareWrite(path?: string) {
      await prepareWriteAccess(path);
    }
  },
  app: {
    async getPreferences() {
      return (await idbGet<UserPreferences>(PREFS, "user")) ?? defaultPreferences;
    },
    async setPreferences(prefs) {
      await idbSet(PREFS, "user", prefs);
    },
    async listRecovery() {
      return [];
    },
    async writeRecovery(id, content) {
      await idbSet(RECOVERY, id, { content, updatedMs: Date.now() });
    },
    async readRecovery(id) {
      const row = await idbGet<{ content: string }>(RECOVERY, id);
      return row?.content ?? null;
    },
    async clearRecovery(id) {
      const db = await idb();
      db.transaction(RECOVERY, "readwrite").objectStore(RECOVERY).delete(id);
    },
    async exportDiagnostics() {
      return {
        appVersion: APP_VERSION,
        platform: "web",
        logs: ["telemetry=off", `electron=${isElectron()}`, `native=${isNativeApp()}`]
      };
    },
    async takeLaunchFile() {
      return null;
    },
    onOpenDocument() {
      return () => undefined;
    },
    onPrintDocument() {
      return () => undefined;
    }
  },
  export: {
    async pdf(html, options = {}) {
      (window as Window & { __MDWORD_LAST_EXPORT_HTML__?: string }).__MDWORD_LAST_EXPORT_HTML__ = html;
      const suggested =
        typeof options.suggestedName === "string" ? options.suggestedName.replace(/\.pdf$/i, "").trim() : "";
      const title = suggested || "document";
      if (navigator.webdriver) return new Uint8Array();
      await openHiddenPrintDialog(html, title);
      return new Uint8Array();
    },
    async docx(bytes, options = {}) {
      const stem =
        typeof options.suggestedName === "string" ? options.suggestedName.replace(/\.docx$/i, "").trim() : "";
      const name = `${sanitizeExportFileName(stem || "document")}.docx`;
      (window as Window & { __MDWORD_LAST_EXPORT_DOCX__?: { name: string; bytes: Uint8Array } }).__MDWORD_LAST_EXPORT_DOCX__ =
        { name, bytes };
      if (navigator.webdriver) return true;
      if (isNativeApp()) {
        const uri = await writeNativeBinaryFile(name, bytes);
        await shareNativeFile("Export DOCX", uri);
        return true;
      }
      const mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      const pick = (window as WindowFs).showSaveFilePicker;
      if (pick) {
        try {
          const handle = await pick({
            suggestedName: name,
            ...(folderHandle ? { startIn: folderHandle } : {}),
            types: [{ description: "Word Document", accept: { [mime]: [".docx"] } }]
          });
          await enqueueWrite(() => writeFileHandleRetry(handle, new Uint8Array(bytes)));
          return true;
        } catch (error) {
          if (isUserAbort(error)) return false;
          if (error instanceof DOMException && error.name === "SecurityError") {
            downloadBytes(name, bytes, mime);
            return true;
          }
          throw error;
        }
      }
      downloadBytes(name, bytes, mime);
      return true;
    },
    async print(html, options = {}) {
      await this.pdf(html, options);
    }
  },
  assistant: createWebAssistantHost({
    getHistory: (key) => idbGet<string>(ASSISTANT_HISTORY, key),
    setHistory: (key, value) => idbSet(ASSISTANT_HISTORY, key, value),
    deleteHistory: async (key) => {
      const db = await idb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(ASSISTANT_HISTORY, "readwrite");
        tx.objectStore(ASSISTANT_HISTORY).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  }),
  shell: {
    async openExternal(url) {
      if (!/^https?:/i.test(url) && !url.startsWith("mailto:")) return;
      if (isNativeApp()) {
        await openNativeUrl(url);
        return;
      }
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }
};

const nativeWritten = new Set<string>();

const capacitorHost: HostApi = {
  ...webHost,
  platform: "capacitor",
  // The assistant needs a secure key store that is not built for mobile yet.
  assistant: undefined,
  app: {
    ...webHost.app,
    async exportDiagnostics() {
      const bundle = await webHost.app.exportDiagnostics();
      return { ...bundle, platform: "capacitor" };
    }
  }
};

/** Keep the print document laid out but off-screen so Paged.js can paginate
 * without covering the editor with a raw HTML "preview". */
async function openHiddenPrintDialog(html: string, title: string): Promise<void> {
  const iframe = document.createElement("iframe");
  iframe.title = title;
  iframe.setAttribute("aria-hidden", "true");
  iframe.setAttribute("srcdoc", html);
  iframe.style.cssText =
    "position:fixed;left:-10000px;top:0;width:100vw;height:100vh;border:0;opacity:0;pointer-events:none;";
  document.body.appendChild(iframe);
  const previousTitle = document.title;
  document.title = title;
  const restoreTitle = () => {
    if (document.title === title) document.title = previousTitle;
  };
  await new Promise<void>((resolve) => {
    iframe.addEventListener("load", () => resolve(), { once: true });
    window.setTimeout(resolve, 500);
  });
  const win = iframe.contentWindow;
  if (win) {
    win.document.title = title;
    await waitForPagedPrint(win);
  }
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    restoreTitle();
    iframe.remove();
  };
  win?.addEventListener("afterprint", cleanup);
  window.setTimeout(cleanup, 60_000);
  win?.print();
}

function waitForPagedPrint(win: Window): Promise<void> {
  const doc = win.document;
  if (!doc.querySelector('script[src*="paged"]')) return Promise.resolve();
  if (doc.documentElement.dataset.pagedReady === "1") return Promise.resolve();
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (doc.documentElement.dataset.pagedReady === "1" || Date.now() - started > 6000) {
        resolve();
        return;
      }
      win.setTimeout(tick, 40);
    };
    tick();
  });
}

if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  (window as Window & { __MDWORD_PRIME_FILE__?: typeof primeHostFile }).__MDWORD_PRIME_FILE__ = primeHostFile;
}
