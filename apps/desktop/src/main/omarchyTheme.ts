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
  const watchers = new Map<string, { target: string; watcher: fs.FSWatcher }>();
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let last = JSON.stringify(readOmarchyWindowTheme(env, home));

  const watchDirs = new Set<string>([
    stateHome(env, home),
    configHome(env, home),
    path.join(stateHome(env, home), "omarchy"),
    path.join(configHome(env, home), "omarchy")
  ]);
  for (const dir of omarchyThemeWatchDirs(env, home)) {
    watchDirs.add(dir);
    watchDirs.add(path.dirname(dir));
    watchDirs.add(path.join(dir, "theme"));
  }

  const closeWatcher = (dir: string) => {
    const existing = watchers.get(dir);
    if (!existing) return;
    existing.watcher.close();
    watchers.delete(dir);
  };

  const syncWatchers = () => {
    if (stopped) return;
    for (const dir of watchDirs) {
      let stat: fs.Stats;
      try {
        stat = fs.statSync(dir);
      } catch {
        closeWatcher(dir);
        continue;
      }
      if (!stat.isDirectory()) {
        closeWatcher(dir);
        continue;
      }
      const target = `${stat.dev}:${stat.ino}`;
      const existing = watchers.get(dir);
      if (existing && existing.target === target) continue;
      if (existing) closeWatcher(dir);
      try {
        const watcher = fs.watch(dir, { persistent: false }, schedule);
        watchers.set(dir, { target, watcher });
      } catch {
        /* a missing Omarchy directory just means there is no theme to follow */
      }
    }
  };

  const emit = () => {
    if (stopped) return;
    syncWatchers();
    const theme = readOmarchyWindowTheme(env, home);
    const next = JSON.stringify(theme);
    if (next === last) return;
    last = next;
    onChange(theme);
  };

  const schedule = () => {
    if (stopped) return;
    syncWatchers();
    if (timer) clearTimeout(timer);
    timer = setTimeout(emit, 80);
  };

  syncWatchers();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    for (const { watcher } of watchers.values()) watcher.close();
    watchers.clear();
  };
}