import fs from "node:fs";
import path from "node:path";
import {
  MAX_WORKSPACE_LIST_DEPTH,
  isMarkdownFileName,
  shouldSkipWorkspaceDir,
  shouldSkipWorkspaceFile
} from "@mdword/shared";

/** Upper bound on per-directory watchers so huge trees cannot exhaust OS limits. */
export const MAX_WORKSPACE_WATCH_DIRS = 512;

const DEFAULT_DEBOUNCE_MS = 180;
const ATOMIC_TEMP_FILE = /^\..+\.\d+\.tmp$/;

export interface WorkspaceWatchOptions {
  debounceMs?: number;
  maxDirs?: number;
  maxDepth?: number;
}

/**
 * Decide whether an `fs.watch` event should trigger a workspace tree refresh.
 * Skipped directories/files and MDWord's own atomic-write temp files are ignored.
 * Content-only `"change"` events refresh only markdown and `.mdoc` config files;
 * `"rename"` events (add/remove/rename) always refresh non-ignored entries.
 */
export function shouldIgnoreWatchEvent(
  eventType: string,
  filename: string | Buffer | null | undefined
): boolean {
  if (filename == null) return false;
  const name = String(filename);
  if (!name) return false;
  const base = path.basename(name);
  if (shouldSkipWorkspaceFile(base)) return true;
  if (shouldSkipWorkspaceDir(base)) return true;
  if (ATOMIC_TEMP_FILE.test(base)) return true;
  if (eventType === "change") {
    if (isMarkdownFileName(base)) return false;
    if (/^config\.ya?ml$/i.test(base)) return false;
    return true;
  }
  return false;
}

function collectWatchDirs(root: string, maxDirs: number, maxDepth: number): Set<string> {
  const dirs = new Set<string>();

  const walk = (dir: string, depth: number): void => {
    if (depth > maxDepth || dirs.size >= maxDirs) return;
    dirs.add(dir);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (dirs.size >= maxDirs) return;
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      if (shouldSkipWorkspaceDir(entry.name)) continue;
      walk(path.join(dir, entry.name), depth + 1);
    }
  };

  walk(root, 0);
  return dirs;
}

/**
 * Watch a project directory and its non-skipped subdirectories for additions,
 * deletions, renames, and markdown/config edits.
 */
export function watchWorkspaceFolder(
  root: string,
  onChange: () => void,
  options: WorkspaceWatchOptions = {}
): () => void {
  const resolvedRoot = path.resolve(root);
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const maxDirs = options.maxDirs ?? MAX_WORKSPACE_WATCH_DIRS;
  const maxDepth = options.maxDepth ?? MAX_WORKSPACE_LIST_DEPTH;
  const watchers = new Map<string, fs.FSWatcher>();
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;

  const closeWatcher = (dir: string) => {
    const existing = watchers.get(dir);
    if (!existing) return;
    watchers.delete(dir);
    try {
      existing.close();
    } catch {
      /* already closed */
    }
  };

  const schedule = (eventType: string, filename: string | Buffer | null) => {
    if (stopped) return;
    if (shouldIgnoreWatchEvent(eventType, filename)) return;
    if (eventType === "rename") syncWatchers();
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      if (stopped) return;
      syncWatchers();
      onChange();
    }, debounceMs);
  };

  const syncWatchers = () => {
    if (stopped) return;
    const wanted = collectWatchDirs(resolvedRoot, maxDirs, maxDepth);
    for (const dir of [...watchers.keys()]) {
      if (!wanted.has(dir)) closeWatcher(dir);
    }
    for (const dir of wanted) {
      if (watchers.has(dir)) continue;
      try {
        const watcher = fs.watch(dir, { persistent: false }, (eventType, filename) => {
          schedule(eventType, filename);
        });
        watcher.on("error", () => {
          closeWatcher(dir);
        });
        watchers.set(dir, watcher);
      } catch {
        /* directory vanished or cannot be watched */
      }
    }
  };

  syncWatchers();

  return () => {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    for (const dir of [...watchers.keys()]) closeWatcher(dir);
  };
}
