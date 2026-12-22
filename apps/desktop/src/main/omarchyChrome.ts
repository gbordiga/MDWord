import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  OMARCHY_CHROME_BASE_SIZE,
  OMARCHY_CHROME_FALLBACK_FONT,
  isOmarchyChromeFontFamily,
  parseGtkFontFamily,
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
    path.join(configHome(env, home), "fontconfig"),
    path.join(configHome(env, home), "dconf")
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

/** True when this user session looks like Omarchy, from the theme files or the config directory. */
export function omarchySessionPresent(
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir()
): boolean {
  for (const file of omarchyThemeColorFiles(env, home)) {
    if (fs.existsSync(file)) return true;
  }
  return fs.existsSync(path.join(configHome(env, home), "omarchy"));
}

function matchFontFamily(query: string): string | null {
  const result = spawnSync("fc-match", ["-f", "%{family[0]}", query], {
    encoding: "utf8",
    timeout: 2000
  });
  if (result.status !== 0) return null;
  const family = result.stdout.trim();
  return isOmarchyChromeFontFamily(family) ? family : null;
}

export function matchOmarchyMonospaceFont(): string | null {
  return matchFontFamily("monospace");
}

/** GTK interface family, resolved through fontconfig. Defaults to Adwaita Sans. */
export function matchOmarchyChromeFont(): string | null {
  const result = spawnSync("gsettings", ["get", "org.gnome.desktop.interface", "font-name"], {
    encoding: "utf8",
    timeout: 2000
  });
  const requested =
    result.status === 0 ? parseGtkFontFamily(result.stdout) ?? OMARCHY_CHROME_FALLBACK_FONT : OMARCHY_CHROME_FALLBACK_FONT;
  return matchFontFamily(requested) ?? (isOmarchyChromeFontFamily(requested) ? requested : null);
}

export interface OmarchyChromeFonts {
  chrome: () => string | null;
  source: () => string | null;
}

const defaultFonts: OmarchyChromeFonts = {
  chrome: matchOmarchyChromeFont,
  source: matchOmarchyMonospaceFont
};

export function readOmarchyChromeStyle(
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  fonts: OmarchyChromeFonts = defaultFonts
): OmarchyChromeStyle | null {
  if (!omarchySessionPresent(env, home)) return null;
  const fontFamily = fonts.chrome();
  if (!fontFamily || !isOmarchyChromeFontFamily(fontFamily)) return null;
  const matchedSource = fonts.source();
  const sourceFontFamily = matchedSource && isOmarchyChromeFontFamily(matchedSource) ? matchedSource : null;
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
  return { fontFamily, sourceFontFamily, baseSize };
}

export function watchOmarchyChromeStyle(
  onChange: (style: OmarchyChromeStyle | null) => void,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  fonts: OmarchyChromeFonts = defaultFonts
): () => void {
  const watchers = new Map<string, { target: string; watcher: fs.FSWatcher }>();
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let last = JSON.stringify(readOmarchyChromeStyle(env, home, fonts));

  const watchDirs = new Set<string>([
    configHome(env, home),
    stateHome(env, home),
    path.join(stateHome(env, home), "omarchy")
  ]);
  for (const dir of omarchyChromeWatchDirs(env, home)) {
    watchDirs.add(dir);
    watchDirs.add(path.dirname(dir));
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
        /* a missing Omarchy directory means this session has no chrome font to follow */
      }
    }
  };

  const emit = () => {
    if (stopped) return;
    syncWatchers();
    const style = readOmarchyChromeStyle(env, home, fonts);
    const next = JSON.stringify(style);
    if (next === last) return;
    last = next;
    onChange(style);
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
