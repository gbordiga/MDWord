import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { omarchyShellTomlFiles, readOmarchyChromeStyle } from "./omarchyChrome";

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
      expect(readOmarchyChromeStyle({}, home, () => "JetBrainsMono Nerd Font")).toEqual({
        fontFamily: "JetBrainsMono Nerd Font",
        baseSize: 16
      });
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("stays off when the session is not Omarchy", async () => {
    const home = await tempHome();
    try {
      expect(readOmarchyChromeStyle({}, home, () => "JetBrainsMono Nerd Font")).toBeNull();
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
