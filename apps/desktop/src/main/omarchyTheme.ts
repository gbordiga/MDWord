import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  omarchyWindowThemeFromColors,
  parseOmarchyColorsToml,
  type OmarchyWindowTheme
} from "@mdword/shared";

const MAX_COLORS_BYTES = 32 * 1024;

function stateHome(env: NodeJS.ProcessEnv, home: string): string {
  return env.XDG_STATE_HOME || path.join(home, ".local", "state");
}

function configHome(env: NodeJS.ProcessEnv, home: string): string {
  return env.XDG_CONFIG_HOME || path.join(home, ".config");
}

/** Omarchy 4 stages the active theme under the state directory; Omarchy 3 used the config directory. */
export function omarchyThemeColorFiles(
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir()
): string[] {
  return [
    path.join(stateHome(env, home), "omarchy", "current", "theme", "colors.toml"),
    path.join(configHome(env, home), "omarchy", "current", "theme", "colors.toml")
  ];
}

export function omarchyThemeWatchDirs(
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir()
): string[] {
  return [
    path.join(stateHome(env, home), "omarchy", "current"),
    path.join(configHome(env, home), "omarchy", "current")
  ];
}

function readColorsFile(file: string): string | null {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_COLORS_BYTES) return null;
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

export function readOmarchyWindowTheme(
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir()
): OmarchyWindowTheme | null {
  for (const file of omarchyThemeColorFiles(env, home)) {
    const source = readColorsFile(file);
    if (!source) continue;
    const theme = omarchyWindowThemeFromColors(parseOmarchyColorsToml(source));
    if (theme) return theme;
  }
  return null;
}

export function watchOmarchyWindowTheme(
  onChange: (theme: OmarchyWindowTheme | null) => void,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir()
): () => void {
  const watchers: fs.FSWatcher[] = [];
  let timer: NodeJS.Timeout | undefined;
  let last = JSON.stringify(readOmarchyWindowTheme(env, home));

  const emit = () => {
    const theme = readOmarchyWindowTheme(env, home);
    const next = JSON.stringify(theme);
    if (next === last) return;
    last = next;
    onChange(theme);
  };

  const schedule = () => {
    for (const dir of omarchyThemeWatchDirs(env, home)) watchDir(dir);
    if (timer) clearTimeout(timer);
    timer = setTimeout(emit, 80);
  };

  const watched = new Set<string>();
  const watchDir = (dir: string) => {
    if (watched.has(dir) || !fs.existsSync(dir)) return;
    try {
      watchers.push(fs.watch(dir, { persistent: false }, schedule));
      watched.add(dir);
    } catch {
      /* a missing Omarchy state directory just means there is no theme to follow */
    }
  };

  for (const dir of omarchyThemeWatchDirs(env, home)) {
    watchDir(dir);
    watchDir(path.dirname(dir));
  }

  return () => {
    if (timer) clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}