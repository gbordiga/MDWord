import fs from "node:fs";
import path from "node:path";

export const LINUX_PACKAGE_DESCRIPTION = "Write like Word. Save as Markdown.";

export const LINUX_PACKAGE_MIME = `<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="text/markdown">
    <comment>Markdown document</comment>
    <alias type="text/x-markdown"/>
    <glob pattern="*.md"/>
    <glob pattern="*.markdown"/>
    <glob pattern="*.mdown"/>
    <glob pattern="*.mkd"/>
  </mime-type>
</mime-info>
`;

const LICENSE_COPIES = [
  ["LICENSE", "LICENSE"],
  ["THIRD_PARTY_NOTICES.md", "THIRD_PARTY_NOTICES.md"]
];

/**
 * Stage the extra files electron-builder does not put in Linux system packages
 * (pacman, deb, rpm). fpm maps this directory onto `/` before hashing.
 */
export function stageLinuxExtra(stageDir, appOutDir, repoRoot) {
  fs.rmSync(stageDir, { recursive: true, force: true });

  const binDir = path.join(stageDir, "usr/bin");
  fs.mkdirSync(binDir, { recursive: true });
  fs.symlinkSync("/opt/MDWord/MDWord", path.join(binDir, "mdword"));

  const mimeDir = path.join(stageDir, "usr/share/mime/packages");
  fs.mkdirSync(mimeDir, { recursive: true });
  fs.writeFileSync(path.join(mimeDir, "mdword.xml"), LINUX_PACKAGE_MIME);

  const iconSvg = path.join(repoRoot, "apps/desktop/resources/icon.svg");
  if (fs.existsSync(iconSvg)) {
    const scalable = path.join(stageDir, "usr/share/icons/hicolor/scalable/apps");
    fs.mkdirSync(scalable, { recursive: true });
    fs.copyFileSync(iconSvg, path.join(scalable, "MDWord.svg"));
  }

  const licenseDir = path.join(stageDir, "usr/share/licenses/mdword");
  fs.mkdirSync(licenseDir, { recursive: true });
  for (const [sourceName, destName] of LICENSE_COPIES) {
    const source = path.join(repoRoot, sourceName);
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join(licenseDir, destName));
  }
  for (const name of ["LICENSE.electron.txt", "LICENSES.chromium.html"]) {
    const source = path.join(appOutDir, name);
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join(licenseDir, name));
  }
}
