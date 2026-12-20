import { lstat, mkdtemp, readFile, readlink, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LINUX_PACKAGE_MIME, stagePacmanExtra } from "./linux-package.mjs";

describe("Linux pacman extras", () => {
  it("stages the launcher, markdown globs, scalable icon, and licenses", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "mdword-linux-pkg-"));
    const appOutDir = path.join(root, "linux-unpacked");
    const stageDir = path.join(root, "pacman-extra");
    try {
      await mkdir(appOutDir, { recursive: true });
      await writeFile(path.join(appOutDir, "LICENSE.electron.txt"), "electron");
      await writeFile(path.join(appOutDir, "LICENSES.chromium.html"), "chromium");
      stagePacmanExtra(stageDir, appOutDir, path.resolve(__dirname, "../../.."));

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
});
