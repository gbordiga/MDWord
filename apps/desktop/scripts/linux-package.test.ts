import { spawnSync } from "node:child_process";
import { lstat, mkdtemp, readFile, readlink, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LINUX_PACKAGE_MIME, stageLinuxExtra } from "./linux-package.mjs";

const desktopRoot = path.resolve(__dirname, "..");
const installScript = path.join(__dirname, "pacman-after-install.sh");
const removeScript = path.join(__dirname, "pacman-after-remove.sh");

function runPacmanScript(script: string, home: string, iconRoot: string) {
  const result = spawnSync("bash", [script], {
    encoding: "utf8",
    env: {
      ...process.env,
      MDWORD_SKIP_SYSTEM: "1",
      MDWORD_SKIP_REDRAW: "1",
      MDWORD_INSTALL_USER: os.userInfo().username,
      MDWORD_TARGET_HOME: home,
      MDWORD_ICON_ROOT: iconRoot
    }
  });
  expect(result.status, result.stderr || result.stdout).toBe(0);
}

describe("Linux package extras", () => {
  it("stages the launcher, markdown globs, scalable icon, and licenses", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "mdword-linux-pkg-"));
    const appOutDir = path.join(root, "linux-unpacked");
    const stageDir = path.join(root, "linux-extra");
    try {
      await mkdir(appOutDir, { recursive: true });
      await writeFile(path.join(appOutDir, "LICENSE.electron.txt"), "electron");
      await writeFile(path.join(appOutDir, "LICENSES.chromium.html"), "chromium");
      stageLinuxExtra(stageDir, appOutDir, path.resolve(__dirname, "../../.."));

      expect((await lstat(path.join(stageDir, "usr/bin/mdword"))).isSymbolicLink()).toBe(true);
      // Windows readlink prefixes the current drive: D:\opt\MDWord\MDWord.
      const linkTarget = (await readlink(path.join(stageDir, "usr/bin/mdword")))
        .replaceAll("\\", "/")
        .replace(/^[A-Za-z]:/, "");
      expect(linkTarget).toBe("/opt/MDWord/MDWord");
      await expect(readFile(path.join(stageDir, "usr/share/mime/packages/mdword.xml"), "utf8")).resolves.toBe(
        LINUX_PACKAGE_MIME
      );
      expect(LINUX_PACKAGE_MIME).toContain('pattern="*.markdown"');
      expect(LINUX_PACKAGE_MIME).toContain('<alias type="text/x-markdown"/>');
      expect(LINUX_PACKAGE_MIME).not.toContain("*.md,markdown");
      expect(LINUX_PACKAGE_MIME.match(/pattern="\*\.md"/g)).toHaveLength(1);
      await expect(readFile(path.join(stageDir, "usr/share/icons/hicolor/scalable/apps/MDWord.svg"), "utf8")).resolves.toContain(
        "<svg"
      );
      await expect(readFile(path.join(stageDir, "usr/share/licenses/mdword/LICENSE"), "utf8")).resolves.toContain("MIT");
      await expect(readFile(path.join(stageDir, "usr/share/licenses/mdword/LICENSE.electron.txt"), "utf8")).resolves.toBe(
        "electron"
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("runs the Omarchy icon refresh on package upgrade as well as install", async () => {
    const yml = await readFile(path.join(desktopRoot, "electron-builder.yml"), "utf8");
    expect(yml).toContain("afterInstall: scripts/pacman-after-install.sh");
    expect(yml).toContain("--after-upgrade");
    expect(yml).toContain("scripts/pacman-after-install.sh");
  });

  it("maps linux-extra into pacman, deb, and rpm targets", async () => {
    const yml = await readFile(path.join(desktopRoot, "electron-builder.yml"), "utf8");
    expect(yml).toContain("- AppImage");
    expect(yml).toContain("- deb");
    expect(yml).toContain("- pacman");
    expect(yml).toContain("- rpm");
    expect(yml.match(/release\/linux-extra\/=\//g)).toHaveLength(3);
  });

  it.skipIf(process.platform === "win32")(
    "replaces an earlier MDWord Omarchy template and leaves a user drawing",
    async () => {
      const root = await mkdtemp(path.join(os.tmpdir(), "mdword-pacman-icons-"));
      const home = path.join(root, "home");
      const iconRoot = path.join(root, "omarchy-icons");
      const papercraft = path.join(home, ".config", "omarchy", "icons", "papercraft");
      const arcade = path.join(home, ".config", "omarchy", "icons", "arcade");
      try {
        await mkdir(path.join(iconRoot, "papercraft"), { recursive: true });
        await mkdir(path.join(iconRoot, "arcade"), { recursive: true });
        await mkdir(papercraft, { recursive: true });
        await mkdir(arcade, { recursive: true });
        await writeFile(path.join(iconRoot, "papercraft", "MDWord.svg.tpl"), "<desc>MDWord themed icon. hash</desc>\n");
        await writeFile(path.join(iconRoot, "arcade", "MDWord.svg.tpl"), "<desc>MDWord themed icon. arcade hash</desc>\n");
        await writeFile(path.join(papercraft, "MDWord.svg.tpl"), "<desc>MDWord themed icon. pencil</desc>\n");
        await writeFile(path.join(arcade, "MDWord.svg.tpl"), "user arcade drawing\n");

        runPacmanScript(installScript, home, iconRoot);

        await expect(readFile(path.join(papercraft, "MDWord.svg.tpl"), "utf8")).resolves.toBe(
          "<desc>MDWord themed icon. hash</desc>\n"
        );
        await expect(readFile(path.join(arcade, "MDWord.svg.tpl"), "utf8")).resolves.toBe("user arcade drawing\n");

        runPacmanScript(removeScript, home, iconRoot);
        await expect(readFile(path.join(papercraft, "MDWord.svg.tpl"), "utf8")).rejects.toThrow();
        await expect(readFile(path.join(arcade, "MDWord.svg.tpl"), "utf8")).resolves.toBe("user arcade drawing\n");
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    }
  );
});
