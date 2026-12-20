import { mkdir, mkdtemp, readFile, rm, symlink, writeFile, lstat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  installOmarchyIconTemplates,
  omarchyPresent,
  prepareOmarchyDesktopIcon,
  releaseOmarchyIconName
} from "./omarchyIcons";

async function tempHome(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), "mdword-omarchy-"));
}

describe("Omarchy themed icons", () => {
  it("recognizes an Omarchy install from its state directory", async () => {
    const home = await tempHome();
    try {
      await mkdir(path.join(home, ".local", "state", "omarchy"), { recursive: true });
      await expect(omarchyPresent({}, home, [])).resolves.toBe(true);
      await expect(omarchyPresent({}, path.join(home, "missing"), [])).resolves.toBe(false);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("removes only the hicolor copies MDWord installed, and leaves an Omarchy link", async () => {
    const home = await tempHome();
    const source = path.join(home, "icon.svg");
    const png = path.join(home, "icon.png");
    await writeFile(source, "<svg>mdword</svg>");
    await writeFile(png, "png");
    const scalable = path.join(home, ".local", "share", "icons", "hicolor", "scalable", "apps");
    const sized = path.join(home, ".local", "share", "icons", "hicolor", "48x48", "apps");
    await mkdir(scalable, { recursive: true });
    await mkdir(sized, { recursive: true });
    await writeFile(path.join(scalable, "MDWord.svg"), "<svg>mdword</svg>");
    await writeFile(path.join(scalable, "Other.svg"), "<svg>someone else</svg>");
    await writeFile(path.join(sized, "MDWord.png"), "png");
    try {
      await expect(
        releaseOmarchyIconName({ iconFiles: [{ size: 48, source: png }], svgSource: source, templates: {} }, {}, home)
      ).resolves.toBe(true);
      await expect(readFile(path.join(scalable, "MDWord.svg"), "utf8")).rejects.toThrow();
      await expect(readFile(path.join(sized, "MDWord.png"), "utf8")).rejects.toThrow();
      await expect(readFile(path.join(scalable, "Other.svg"), "utf8")).resolves.toBe("<svg>someone else</svg>");
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")("leaves an Omarchy icon link and a different lowercase copy", async () => {
    const home = await tempHome();
    const source = path.join(home, "icon.svg");
    const png = path.join(home, "icon.png");
    await writeFile(source, "<svg>mdword</svg>");
    await writeFile(png, "png");
    const scalable = path.join(home, ".local", "share", "icons", "hicolor", "scalable", "apps");
    await mkdir(scalable, { recursive: true });
    const themeIcon = path.join(home, "theme.svg");
    await writeFile(themeIcon, "<svg>theme</svg>");
    await symlink(themeIcon, path.join(scalable, "MDWord.svg"));
    await writeFile(path.join(scalable, "mdword.svg"), "<svg>someone else</svg>");
    try {
      await releaseOmarchyIconName({ iconFiles: [{ size: 48, source: png }], svgSource: source, templates: {} }, {}, home);
      expect((await lstat(path.join(scalable, "MDWord.svg"))).isSymbolicLink()).toBe(true);
      await expect(readFile(path.join(scalable, "mdword.svg"), "utf8")).resolves.toBe("<svg>someone else</svg>");
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("removes an earlier MDWord hicolor icon after the drawing changes", async () => {
    const home = await tempHome();
    const source = path.join(home, "icon.svg");
    const png = path.join(home, "icon.png");
    await writeFile(source, "<svg><title>MDWord</title>hash</svg>");
    await writeFile(png, "new-png");
    const scalable = path.join(home, ".local", "share", "icons", "hicolor", "scalable", "apps");
    const sized = path.join(home, ".local", "share", "icons", "hicolor", "48x48", "apps");
    await mkdir(scalable, { recursive: true });
    await mkdir(sized, { recursive: true });
    await writeFile(
      path.join(scalable, "MDWord.svg"),
      `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <rect width="256" height="256" rx="56" fill="#1a1612"/>
  <g transform="translate(32 32) scale(8)" fill="none" stroke="#f4efe6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 20h9"/>
    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/>
    <path d="m15 5 3 3"/>
  </g>
</svg>
`
    );
    await writeFile(path.join(sized, "MDWord.png"), "old-png");
    try {
      await expect(
        releaseOmarchyIconName({ iconFiles: [{ size: 48, source: png }], svgSource: source, templates: {} }, {}, home)
      ).resolves.toBe(true);
      await expect(readFile(path.join(scalable, "MDWord.svg"), "utf8")).rejects.toThrow();
      await expect(readFile(path.join(sized, "MDWord.png"), "utf8")).rejects.toThrow();
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("installs the icon templates and keeps a template the user already has", async () => {
    const home = await tempHome();
    const papercraft = path.join(home, "papercraft.svg.tpl");
    const arcade = path.join(home, "arcade.svg.tpl");
    await writeFile(papercraft, "papercraft {{ icon_main }}");
    await writeFile(arcade, "arcade {{ icon_mark }}");
    const userDir = path.join(home, ".config", "omarchy", "icons", "papercraft");
    await mkdir(userDir, { recursive: true });
    await writeFile(path.join(userDir, "MDWord.svg.tpl"), "user drawing");
    try {
      await expect(installOmarchyIconTemplates({ papercraft, arcade }, {}, home)).resolves.toBe(true);
      await expect(readFile(path.join(userDir, "MDWord.svg.tpl"), "utf8")).resolves.toBe("user drawing");
      await expect(
        readFile(path.join(home, ".config", "omarchy", "icons", "arcade", "MDWord.svg.tpl"), "utf8")
      ).resolves.toBe("arcade {{ icon_mark }}");
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("replaces a template MDWord installed earlier", async () => {
    const home = await tempHome();
    const papercraft = path.join(home, "papercraft.svg.tpl");
    await writeFile(papercraft, "<desc>MDWord themed icon. hash</desc>");
    const userDir = path.join(home, ".config", "omarchy", "icons", "papercraft");
    await mkdir(userDir, { recursive: true });
    await writeFile(path.join(userDir, "MDWord.svg.tpl"), "<desc>MDWord themed icon. pencil</desc>");
    try {
      await expect(installOmarchyIconTemplates({ papercraft }, {}, home)).resolves.toBe(true);
      await expect(readFile(path.join(userDir, "MDWord.svg.tpl"), "utf8")).resolves.toBe(
        "<desc>MDWord themed icon. hash</desc>"
      );
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  it("ships Papercraft and Arcade templates named after the desktop Icon", async () => {
    const root = path.join(__dirname, "../../resources/omarchy-icons");
    for (const set of ["papercraft", "arcade"]) {
      const template = await readFile(path.join(root, set, "MDWord.svg.tpl"), "utf8");
      expect(template).toContain("{{ icon_main }}");
      expect(template).toContain("{{ icon_edge }}");
      expect(template).toContain("{{ icon_shadow }}");
      expect(template).toContain("MDWord themed icon");
    }
  });

  it("leaves other desktops to the packaged icon install", async () => {
    const home = await tempHome();
    try {
      await expect(prepareOmarchyDesktopIcon({ iconFiles: [], templates: {} }, {}, home, [])).resolves.toBeNull();
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});
