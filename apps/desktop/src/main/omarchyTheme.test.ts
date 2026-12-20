import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { omarchyThemeColorFiles, readOmarchyWindowTheme, watchOmarchyWindowTheme } from "./omarchyTheme";

async function tempHome(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), "mdword-omarchy-theme-"));
}

describe("Omarchy window theme files", () => {
  it("prefers the Omarchy 4 state palette over the older config path", async () => {
    const home = await tempHome();
    try {
      const [stateFile, configFile] = omarchyThemeColorFiles({}, home);
      await mkdir(path.dirname(stateFile!), { recursive: true });
      await mkdir(path.dirname(configFile!), { recursive: true });
      await writeFile(
        stateFile!,
        'mode = "dark"\nbackground = "#1a1b26"\nforeground = "#a9b1d6"\naccent = "#7aa2f7"\n'
      );
      await writeFile(
        configFile!,
        'mode = "light"\nbackground = "#ffffff"\nforeground = "#222222"\naccent = "#2563eb"\n'
      );
      expect(readOmarchyWindowTheme({}, home)?.background).toBe("#1a1b26");
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("re-attaches when the theme symlink is pointed at another palette", async () => {
    const home = await tempHome();
    const themeA = path.join(home, "themes", "a");
    const themeB = path.join(home, "themes", "b");
    const currentDir = path.join(home, ".local", "state", "omarchy", "current");
    const themeLink = path.join(currentDir, "theme");
    await mkdir(themeA, { recursive: true });
    await mkdir(themeB, { recursive: true });
    await mkdir(currentDir, { recursive: true });
    await writeFile(
      path.join(themeA, "colors.toml"),
      'mode = "dark"\nbackground = "#1a1b26"\nforeground = "#a9b1d6"\naccent = "#7aa2f7"\n'
    );
    await writeFile(
      path.join(themeB, "colors.toml"),
      'mode = "light"\nbackground = "#eff1f5"\nforeground = "#4c4f69"\naccent = "#1e66f5"\n'
    );
    await symlink(themeA, themeLink);

    const seen: string[] = [];
    const stop = watchOmarchyWindowTheme(
      (theme) => {
        if (theme) seen.push(theme.background);
      },
      {},
      home
    );
    try {
      await unlink(themeLink);
      await symlink(themeB, themeLink);
      const deadline = Date.now() + 2000;
      while (!seen.includes("#eff1f5") && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      expect(seen).toContain("#eff1f5");
    } finally {
      stop();
      await rm(home, { recursive: true, force: true });
    }
  });

  it("returns null when the palette is missing or too large", async () => {
    const home = await tempHome();
    try {
      expect(readOmarchyWindowTheme({}, home)).toBeNull();
      const [stateFile] = omarchyThemeColorFiles({}, home);
      await mkdir(path.dirname(stateFile!), { recursive: true });
      await writeFile(stateFile!, "x".repeat(40_000));
      expect(readOmarchyWindowTheme({}, home)).toBeNull();
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
