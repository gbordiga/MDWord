import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { omarchyThemeColorFiles, readOmarchyWindowTheme } from "./omarchyTheme";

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
