import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  omarchySessionPresent,
  omarchyShellTomlFiles,
  readOmarchyChromeStyle,
  watchOmarchyChromeStyle
} from "./omarchyChrome";

async function tempHome(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), "mdword-omarchy-chrome-"));
}

describe("Omarchy chrome font and text size", () => {
  it("prefers the user shell size over the theme size", async () => {
    const home = await tempHome();
    try {
      const [userFile, themeFile] = omarchyShellTomlFiles({}, home);
      await mkdir(path.dirname(userFile!), { recursive: true });
      await mkdir(path.dirname(themeFile!), { recursive: true });
      await writeFile(userFile!, "[font]\nbase-size = 16\n");
      await writeFile(themeFile!, "[font]\nbase-size = 12\n");
      expect(
        readOmarchyChromeStyle({}, home, {
          chrome: () => "Adwaita Sans",
          source: () => "JetBrainsMono Nerd Font"
        })
      ).toEqual({
        fontFamily: "Adwaita Sans",
        sourceFontFamily: "JetBrainsMono Nerd Font",
        baseSize: 16
      });
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("notices a shell size written after the Omarchy directory appears", async () => {
    const home = await tempHome();
    const config = path.join(home, ".config");
    await mkdir(config, { recursive: true });
    const seen: Array<number | null> = [];
    const stop = watchOmarchyChromeStyle(
      (style) => seen.push(style?.baseSize ?? null),
      {},
      home,
      { chrome: () => "Adwaita Sans", source: () => "JetBrainsMono Nerd Font" }
    );
    try {
      await mkdir(path.join(config, "omarchy"), { recursive: true });
      await writeFile(path.join(config, "omarchy", "shell.toml"), "[font]\nbase-size = 16\n");
      const deadline = Date.now() + 2000;
      while (!seen.includes(16) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      expect(seen).toContain(16);
    } finally {
      stop();
      await rm(home, { recursive: true, force: true });
    }
  });

  it("re-attaches when current/theme symlink is retargeted to another theme", async () => {
    const home = await tempHome();
    const themeA = path.join(home, "themes", "a");
    const themeB = path.join(home, "themes", "b");
    const currentDir = path.join(home, ".local", "state", "omarchy", "current");
    const themeLink = path.join(currentDir, "theme");
    await mkdir(themeA, { recursive: true });
    await mkdir(themeB, { recursive: true });
    await mkdir(currentDir, { recursive: true });
    await mkdir(path.join(home, ".config", "omarchy"), { recursive: true });
    await writeFile(path.join(themeA, "shell.toml"), "[font]\nbase-size = 12\n");
    await writeFile(path.join(themeB, "shell.toml"), "[font]\nbase-size = 14\n");
    await symlink(themeA, themeLink);

    const seen: Array<number | null> = [];
    const stop = watchOmarchyChromeStyle(
      (style) => seen.push(style?.baseSize ?? null),
      {},
      home,
      { chrome: () => "Adwaita Sans", source: () => "JetBrainsMono Nerd Font" }
    );
    try {
      await unlink(themeLink);
      await symlink(themeB, themeLink);
      const swapDeadline = Date.now() + 2000;
      while (!seen.includes(14) && Date.now() < swapDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      expect(seen).toContain(14);

      await writeFile(path.join(themeB, "shell.toml"), "[font]\nbase-size = 16\n");
      const editDeadline = Date.now() + 2000;
      while (!seen.includes(16) && Date.now() < editDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      expect(seen).toContain(16);
    } finally {
      stop();
      await rm(home, { recursive: true, force: true });
    }
  });

  it("keeps Source on the monospace family when the interface font is proportional", async () => {
    const home = await tempHome();
    try {
      await mkdir(path.join(home, ".config", "omarchy"), { recursive: true });
      expect(
        readOmarchyChromeStyle({}, home, {
          chrome: () => "Adwaita Sans",
          source: () => "JetBrainsMono Nerd Font"
        })
      ).toEqual({
        fontFamily: "Adwaita Sans",
        sourceFontFamily: "JetBrainsMono Nerd Font",
        baseSize: 12
      });
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("stays off when the session is not Omarchy", async () => {
    const home = await tempHome();
    try {
      expect(
        readOmarchyChromeStyle({}, home, {
          chrome: () => "Adwaita Sans",
          source: () => "JetBrainsMono Nerd Font"
        })
      ).toBeNull();
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

describe("Omarchy session detection", () => {
  it("is present when the Omarchy config directory exists", async () => {
    const home = await tempHome();
    try {
      expect(omarchySessionPresent({}, home)).toBe(false);
      await mkdir(path.join(home, ".config", "omarchy"), { recursive: true });
      expect(omarchySessionPresent({}, home)).toBe(true);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
