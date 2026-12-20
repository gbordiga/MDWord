import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  OMARCHY_CHROME_BASE_SIZE,
  isOmarchyChromeFontFamily,
  parseOmarchyShellBaseSize,
  type OmarchyChromeStyle
} from "@mdword/shared";
import { omarchyThemeColorFiles } from "./omarchyTheme";

const MAX_SHELL_BYTES = 32 * 1024;

function configHome(env: NodeJS.ProcessEnv, home: string): string {
  return env.XDG_CONFIG_HOME || path.join(home, ".config");
}

function stateHome(env: NodeJS.ProcessEnv, home: string): string {
  return env.XDG_STATE_HOME || path.join(home, ".local", "state");
}

export function omarchyShellTomlFiles(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string[] {
  return [
    path.join(configHome(env, home), "omarchy", "shell.toml"),
    path.join(stateHome(env, home), "omarchy", "current", "theme", "shell.toml"),
    path.join(configHome(env, home), "omarchy", "current", "theme", "shell.toml")
  ];
}

export function omarchyChromeWatchDirs(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string[] {
  return [
    path.join(configHome(env, home), "omarchy"),
    path.join(stateHome(env, home), "omarchy", "current"),
    path.join(stateHome(env, home), "omarchy", "current", "theme"),
    path.join(configHome(env, home), "omarchy", "current"),
    path.join(configHome(env, home), "omarchy", "current", "theme"),
    path.join(configHome(env, home), "fontconfig")
  ];
}

function readSmallFile(file: string): string | null {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_SHELL_BYTES) return null;
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function omarchySessionPresent(env: NodeJS.ProcessEnv, home: string): boolean {
  for (const file of omarchyThemeColorFiles(env, home)) {
    if (fs.existsSync(file)) return true;
  }
  return fs.existsSync(path.join(configHome(env, home), "omarchy"));
}

export function matchOmarchyMonospaceFont(): string | null {
  const result = spawnSync("fc-match", ["-f", "%{family[0]}", "monospace"], {
    encoding: "utf8",
    timeout: 2000
  });
  if (result.status !== 0) return null;
  const family = result.stdout.trim();
  return isOmarchyChromeFontFamily(family) ? family : null;
}

export function readOmarchyChromeStyle(
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  matchFont: () => string | null = matchOmarchyMonospaceFont
): OmarchyChromeStyle | null {
  if (!omarchySessionPresent(env, home)) return null;
  const fontFamily = matchFont();
  if (!fontFamily || !isOmarchyChromeFontFamily(fontFamily)) return null;
  let baseSize = OMARCHY_CHROME_BASE_SIZE;
  for (const file of omarchyShellTomlFiles(env, home)) {
    const source = readSmallFile(file);
    if (!source) continue;
    const parsed = parseOmarchyShellBaseSize(source);
    if (parsed != null) {
      baseSize = parsed;
      break;
    }
  }
  return { fontFamily, baseSize };
}

export function watchOmarchyChromeStyle(
  onChange: (style: OmarchyChromeStyle | null) => void,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  matchFont: () => string | null = matchOmarchyMonospaceFont
): () => void {
  const watchers: fs.FSWatcher[] = [];
  let timer: NodeJS.Timeout | undefined;
  let last = JSON.stringify(readOmarchyChromeStyle(env, home, matchFont));

  const emit = () => {
    const style = readOmarchyChromeStyle(env, home, matchFont);
    const next = JSON.stringify(style);
    if (next === last) return;
    last = next;
    onChange(style);
  };

  const watched = new Set<string>();
  const watchDir = (dir: string) => {
    if (watched.has(dir) || !fs.existsSync(dir)) return;
    try {
      watchers.push(fs.watch(dir, { persistent: false }, schedule));
      watched.add(dir);
    } catch {
      /* a missing Omarchy directory means this session has no chrome font to follow */
    }
  };

  const schedule = () => {
    for (const dir of omarchyChromeWatchDirs(env, home)) {
      watchDir(dir);
      watchDir(path.dirname(dir));
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(emit, 80);
  };

  for (const dir of omarchyChromeWatchDirs(env, home)) {
    watchDir(dir);
    watchDir(path.dirname(dir));
  }

  return () => {
    if (timer) clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}
