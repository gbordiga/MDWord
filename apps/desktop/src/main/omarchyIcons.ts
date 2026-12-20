import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { LINUX_ICON_ALIASES, LINUX_ICON_NAME } from "./fileAssociation";

const execFileAsync = promisify(execFile);

export const OMARCHY_ICON_SETS = ["papercraft", "arcade"] as const;

export type OmarchyIconSet = (typeof OMARCHY_ICON_SETS)[number];

export type OmarchyIconInstall = {
  iconFiles: { size: number; source: string }[];
  svgSource?: string;
  templates: Partial<Record<OmarchyIconSet, string>>;
};

function dataHome(env: NodeJS.ProcessEnv, home: string): string {
  return env.XDG_DATA_HOME || path.join(home, ".local", "share");
}

function configHome(env: NodeJS.ProcessEnv, home: string): string {
  return env.XDG_CONFIG_HOME || path.join(home, ".config");
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

async function sameBytes(file: string, source: string): Promise<boolean> {
  try {
    const [left, right] = await Promise.all([fs.readFile(file), fs.readFile(source)]);
    return left.equals(right);
  } catch {
    return false;
  }
}

async function readText(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, "utf8");
  } catch {
    return null;
  }
}

/** Templates MDWord writes carry this marker, so a later icon can replace them. */
export function isMdwordIconTemplate(contents: string): boolean {
  return contents.includes("MDWord themed icon");
}

function isMdwordSvg(contents: string): boolean {
  if (contents.includes("<title>MDWord</title>")) return true;
  // The packaged SVG before the hash drawing used a pencil and had no title.
  return (
    contents.includes('viewBox="0 0 256 256"') &&
    contents.includes("M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z")
  );
}

/** True when this session is Omarchy, which draws launcher icons from the active icon set. */
export async function omarchyPresent(
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  systemRoots: readonly string[] = ["/usr/share/omarchy"]
): Promise<boolean> {
  const candidates = [
    env.OMARCHY_PATH,
    ...systemRoots,
    path.join(home, ".local", "share", "omarchy"),
    path.join(env.XDG_STATE_HOME || path.join(home, ".local", "state"), "omarchy")
  ].filter((candidate): candidate is string => Boolean(candidate));
  for (const candidate of candidates) {
    if (await exists(candidate)) return true;
  }
  return false;
}

/**
 * Drop copies MDWord previously wrote into the user hicolor theme.
 * Omarchy links a themed icon there only when that name is free, and it
 * never replaces a regular file the user already has.
 */
export async function releaseOmarchyIconName(
  install: OmarchyIconInstall,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir()
): Promise<boolean> {
  const root = dataHome(env, home);
  const owned = [
    ...install.iconFiles.map((icon) => icon.source),
    ...(install.svgSource ? [install.svgSource] : [])
  ];
  if (!owned.length) return false;

  const targets: string[] = [];
  for (const name of LINUX_ICON_ALIASES) {
    targets.push(path.join(root, "icons", "hicolor", "scalable", "apps", `${name}.svg`));
    targets.push(path.join(root, "pixmaps", `${name}.png`));
    for (const icon of install.iconFiles) {
      targets.push(path.join(root, "icons", "hicolor", `${icon.size}x${icon.size}`, "apps", `${name}.png`));
    }
  }

  let removed = false;
  let ownedSvg = false;
  for (const target of targets) {
    let stat;
    try {
      stat = await fs.lstat(target);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.isSymbolicLink()) continue;
    let ownedCopy = false;
    for (const source of owned) {
      if (await sameBytes(target, source)) {
        ownedCopy = true;
        break;
      }
    }
    if (!ownedCopy && target.endsWith(".svg")) {
      const contents = await readText(target);
      ownedCopy = Boolean(contents && isMdwordSvg(contents));
    }
    if (!ownedCopy) continue;
    await fs.unlink(target);
    removed = true;
    if (target.endsWith(".svg")) ownedSvg = true;
  }
  // An earlier MDWord icon wrote matching PNGs. After the drawing changes those
  // bytes no longer match, and a leftover PNG still hides the themed icon.
  if (ownedSvg) {
    for (const target of targets) {
      if (!target.endsWith(".png")) continue;
      let stat;
      try {
        stat = await fs.lstat(target);
      } catch {
        continue;
      }
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      await fs.unlink(target);
      removed = true;
    }
  }
  if (removed) {
    await execFileAsync("gtk-update-icon-cache", ["-f", "-t", path.join(root, "icons", "hicolor")], {
      windowsHide: true
    }).catch(() => undefined);
  }
  return removed;
}

/**
 * Install MDWord's templates into the user's Omarchy icon sets.
 * A template MDWord wrote earlier is replaced when the drawing changes.
 * A file the user replaced is left alone.
 */
export async function installOmarchyIconTemplates(
  templates: Partial<Record<OmarchyIconSet, string>>,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir()
): Promise<boolean> {
  let wrote = false;
  for (const set of OMARCHY_ICON_SETS) {
    const source = templates[set];
    if (!source) continue;
    const dir = path.join(configHome(env, home), "omarchy", "icons", set);
    const dest = path.join(dir, `${LINUX_ICON_NAME}.svg.tpl`);
    if (await exists(dest)) {
      const current = await readText(dest);
      const next = await readText(source);
      if (!current || !next || current === next || !isMdwordIconTemplate(current)) continue;
    }
    await fs.mkdir(dir, { recursive: true });
    await fs.copyFile(source, dest);
    wrote = true;
  }
  return wrote;
}

function themeSetIconsCommands(env: NodeJS.ProcessEnv): string[] {
  const commands = [];
  if (env.OMARCHY_PATH) commands.push(path.join(env.OMARCHY_PATH, "bin", "omarchy-theme-set-icons"));
  commands.push("omarchy-theme-set-icons");
  return commands;
}

async function redrawOmarchyIcons(env: NodeJS.ProcessEnv): Promise<void> {
  for (const command of themeSetIconsCommands(env)) {
    try {
      await execFileAsync(command, [], { timeout: 15000, windowsHide: true });
      return;
    } catch {
      /* the menu session may not have this command on PATH */
    }
  }
}

async function themedIconMissing(env: NodeJS.ProcessEnv, home: string): Promise<boolean> {
  const link = path.join(dataHome(env, home), "icons", "hicolor", "scalable", "apps", `${LINUX_ICON_NAME}.svg`);
  try {
    await fs.lstat(link);
    return false;
  } catch {
    return true;
  }
}

/**
 * On Omarchy, keep Icon=MDWord and let the icon set draw it in the theme colors.
 * Returns null on every other Linux desktop, where the packaged icon is installed as usual.
 */
export async function prepareOmarchyDesktopIcon(
  install: OmarchyIconInstall,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  systemRoots?: readonly string[]
): Promise<string | null> {
  if (!(await omarchyPresent(env, home, systemRoots))) return null;
  const released = await releaseOmarchyIconName(install, env, home);
  const wrote = await installOmarchyIconTemplates(install.templates, env, home);
  if (released || wrote || (await themedIconMissing(env, home))) await redrawOmarchyIcons(env);
  return LINUX_ICON_NAME;
}
