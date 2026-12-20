import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stagePacmanExtra } from "./linux-package.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

/** electron-builder calls this after the Linux app directory is staged. */
export default async function afterPack(context) {
  if (context.electronPlatformName !== "linux") return;
  const sandbox = path.join(context.appOutDir, "chrome-sandbox");
  if (fs.existsSync(sandbox)) fs.chmodSync(sandbox, 0o755);
  stagePacmanExtra(path.join(context.outDir, "pacman-extra"), context.appOutDir, repoRoot);
}
