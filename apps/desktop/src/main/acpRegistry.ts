import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  ACP_PRESET_SPECS,
  ACP_REGISTRY_URL,
  type AcpAgentPreset,
  type AcpInstallError,
  type AcpInstallResult
} from "@mdword/shared";
import { isInside } from "./shellCore";
import { parsePackageBinEntry } from "./acpCore";

const NODE_DIST_BASE_URL = "https://nodejs.org/dist/latest-v22.x";
const NODE_ARCHIVE_NAME_RE =
  /^node-v22\.\d+\.\d+-(win-x64\.zip|win-arm64\.zip|darwin-x64\.tar\.gz|darwin-arm64\.tar\.gz|linux-x64\.tar\.xz|linux-arm64\.tar\.xz)$/;

export function nodeArchiveSuffix(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): string | null {
  if (platform === "win32") {
    if (arch === "x64") return "win-x64.zip";
    if (arch === "arm64") return "win-arm64.zip";
    return null;
  }
  if (platform === "darwin") {
    if (arch === "x64") return "darwin-x64.tar.gz";
    if (arch === "arm64") return "darwin-arm64.tar.gz";
    return null;
  }
  if (platform === "linux") {
    if (arch === "x64") return "linux-x64.tar.xz";
    if (arch === "arm64") return "linux-arm64.tar.xz";
    return null;
  }
  return null;
}

export function parseNodeSha256Sums(
  sumsText: string,
  suffix: string
): { archiveName: string; sha256: string } | null {
  for (const rawLine of sumsText.split(/\r?\n/)) {
    const match = rawLine.trim().match(/^([0-9a-f]{64})\s+\*?([^\s]+)$/i);
    if (!match) continue;
    const sha256 = match[1]!.toLowerCase();
    const archiveName = match[2]!;
    if (!archiveName.endsWith(`-${suffix}`)) continue;
    if (!NODE_ARCHIVE_NAME_RE.test(archiveName)) continue;
    return { archiveName, sha256 };
  }
  return null;
}

export function portableNodeRuntimeDir(acpRootDir: string): string {
  return path.join(acpRootDir, "_runtime");
}

export function portableNodeBinDir(
  acpRootDir: string,
  platform: NodeJS.Platform = process.platform
): string {
  const dir = portableNodeRuntimeDir(acpRootDir);
  return platform === "win32" ? dir : path.join(dir, "bin");
}

export function portableNpmCliPath(
  acpRootDir: string,
  platform: NodeJS.Platform = process.platform
): string {
  const dir = portableNodeRuntimeDir(acpRootDir);
  return platform === "win32"
    ? path.join(dir, "node_modules", "npm", "bin", "npm-cli.js")
    : path.join(dir, "lib", "node_modules", "npm", "bin", "npm-cli.js");
}

export async function readPortableNodeRuntime(
  acpRootDir: string
): Promise<{ binDir: string; nodePath: string; npmPath: string; npmCliPath: string } | null> {
  const binDir = portableNodeBinDir(acpRootDir);
  const nodePath = path.join(binDir, process.platform === "win32" ? "node.exe" : "node");
  const npmPath = path.join(binDir, process.platform === "win32" ? "npm.cmd" : "npm");
  const npmCliPath = portableNpmCliPath(acpRootDir);
  if (
    (await isExecutableFile(nodePath)) &&
    (await isExecutableFile(npmPath)) &&
    (await isExecutableFile(npmCliPath))
  ) {
    return { binDir, nodePath, npmPath, npmCliPath };
  }
  return null;
}

let inFlightRuntime: Promise<{ binDir: string; nodePath: string; npmPath: string; npmCliPath: string }> | null = null;

async function ensurePortableNodeRuntime(
  acpRootDir: string
): Promise<{ binDir: string; nodePath: string; npmPath: string; npmCliPath: string }> {
  const existing = await readPortableNodeRuntime(acpRootDir);
  if (existing) return existing;
  if (inFlightRuntime) return inFlightRuntime;

  const task = (async () => {
    const suffix = nodeArchiveSuffix();
    if (!suffix) {
      throw new Error(`No portable Node.js runtime is available for ${process.platform}-${process.arch}.`);
    }
    const sumsRes = await fetch(`${NODE_DIST_BASE_URL}/SHASUMS256.txt`);
    if (!sumsRes.ok) {
      throw new Error(`Could not fetch Node.js checksums (HTTP ${sumsRes.status}).`);
    }
    const entry = parseNodeSha256Sums(await sumsRes.text(), suffix);
    if (!entry) {
      throw new Error(`Node.js checksum entry not found for ${suffix}.`);
    }

    const archiveUrl = `${NODE_DIST_BASE_URL}/${entry.archiveName}`;
    const res = await fetch(archiveUrl);
    if (!res.ok) {
      throw new Error(`Node.js download failed (HTTP ${res.status}).`);
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    const digest = crypto.createHash("sha256").update(bytes).digest("hex");
    if (digest.toLowerCase() !== entry.sha256) {
      throw new Error("Portable Node.js checksum verification failed.");
    }

    await fs.mkdir(acpRootDir, { recursive: true });
    const tmpDir = path.join(acpRootDir, `.tmp-runtime-${crypto.randomBytes(4).toString("hex")}`);
    const workDir = path.join(tmpDir, "work");
    const extractDir = path.join(tmpDir, "dist");
    await fs.mkdir(workDir, { recursive: true });
    await fs.mkdir(extractDir, { recursive: true });

    try {
      const archivePath = path.join(workDir, entry.archiveName);
      await fs.writeFile(archivePath, bytes);
      await extractArchive(archivePath, archiveUrl, extractDir);

      // Unwrap the single top-level `node-v22.x-...` directory from the archive.
      const entries = await fs.readdir(extractDir, { withFileTypes: true });
      const topDir = entries.length === 1 && entries[0]!.isDirectory() ? path.join(extractDir, entries[0]!.name) : extractDir;
      const targetDir = portableNodeRuntimeDir(acpRootDir);
      await replaceDirAtomically(topDir, targetDir);

      const installed = await readPortableNodeRuntime(acpRootDir);
      if (!installed) {
        throw new Error("Portable Node.js runtime extraction did not contain node and npm.");
      }
      return installed;
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  })();

  inFlightRuntime = task;
  try {
    return await task;
  } finally {
    inFlightRuntime = null;
  }
}

/**
 * On-demand installer for official ACP Registry agents/adapters (ADR-012).
 * Installs strictly inside `userData/acp/<preset>/`:
 * - When the official ACP registry publishes a standalone binary archive for
 *   this OS/arch (`antigravity-acp`, `claude-acp`, `opencode`),
 *   downloads it over HTTPS, verifies SHA-256, and extracts it with zero npm.
 * - When the registry publishes only an npm package (`codex-acp`, `grok-build`),
 *   installs it locally inside `userData/acp/<preset>` using `npm` or `pnpm`
 *   if available on the host.
 */

const binaryTargetSchema = z.object({
  archive: z.string().url().refine((u) => u.startsWith("https://")),
  cmd: z.string().min(1).max(256),
  args: z.array(z.string().max(256)).max(32).optional(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/i).optional()
});

const registryAgentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  distribution: z
    .object({
      binary: z.record(z.string(), binaryTargetSchema).optional(),
      npx: z
        .object({
          package: z.string().min(1),
          args: z.array(z.string()).optional()
        })
        .optional()
    })
    .optional()
});

const registrySchema = z.object({
  version: z.string(),
  agents: z.array(registryAgentSchema)
});

type RegistryAgent = z.infer<typeof registryAgentSchema>;

const installMetaSchema = z.object({
  preset: z.string(),
  registryId: z.string(),
  version: z.string(),
  method: z.enum(["binary", "package"]),
  runtime: z.enum(["node"]).optional(),
  command: z.string().min(1),
  args: z.array(z.string()),
  installedAt: z.number()
});

export type ManagedAcpInstall = z.infer<typeof installMetaSchema>;

const REGISTRY_CACHE_TTL_MS = 5 * 60_000;
let cachedRegistry: { fetchedAt: number; agents: RegistryAgent[] } | null = null;

export function registryPlatformKey(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): string {
  const osPart = platform === "darwin" ? "darwin" : platform === "win32" ? "windows" : "linux";
  const archPart = arch === "arm64" ? "aarch64" : "x86_64";
  return `${osPart}-${archPart}`;
}

async function isExecutableFile(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath, process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK);
    return (await fs.stat(filePath)).isFile();
  } catch {
    return false;
  }
}

export function managedInstallDir(acpRootDir: string, preset: AcpAgentPreset): string {
  return path.join(acpRootDir, preset);
}

export async function readManagedAcpInstall(
  acpRootDir: string,
  preset: AcpAgentPreset
): Promise<ManagedAcpInstall | null> {
  const dir = managedInstallDir(acpRootDir, preset);
  const metaPath = path.join(dir, "install.json");
  try {
    const raw = await fs.readFile(metaPath, "utf8");
    const meta = installMetaSchema.parse(JSON.parse(raw));
    const resolvedCmd = path.resolve(meta.command);
    if (!isInside(path.resolve(dir), resolvedCmd)) return null;
    if (!(await isExecutableFile(resolvedCmd))) return null;
    return { ...meta, command: resolvedCmd };
  } catch {
    return null;
  }
}

async function fetchRegistryAgents(): Promise<RegistryAgent[]> {
  if (cachedRegistry && Date.now() - cachedRegistry.fetchedAt < REGISTRY_CACHE_TTL_MS) {
    return cachedRegistry.agents;
  }
  const response = await fetch(ACP_REGISTRY_URL, {
    headers: { Accept: "application/json" }
  });
  if (!response.ok) {
    throw new Error(`Registry HTTP ${response.status}`);
  }
  const parsed = registrySchema.parse(await response.json());
  cachedRegistry = { fetchedAt: Date.now(), agents: parsed.agents };
  return parsed.agents;
}

function runCommand(command: string, args: string[], cwd: string, env?: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
      if (stderr.length > 1024) stderr = stderr.slice(-1024);
    });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `${path.basename(command)} exited with code ${code ?? -1}`));
    });
  });
}

async function findExtractedCommand(extractDir: string, relCmd: string): Promise<string> {
  const normalized = relCmd.replace(/^\.\//, "").replace(/^\.\\/, "");
  const direct = path.resolve(extractDir, normalized);
  if (isInside(path.resolve(extractDir), direct)) {
    try {
      const st = await fs.stat(direct);
      if (st.isFile()) return direct;
    } catch {
      /* search one level deep if archive wrapped files in a single folder */
    }
  }
  const entries = await fs.readdir(extractDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const nested = path.resolve(extractDir, entry.name, normalized);
    if (!isInside(path.resolve(extractDir), nested)) continue;
    try {
      const st = await fs.stat(nested);
      if (st.isFile()) return nested;
    } catch {
      /* continue */
    }
  }
  throw new Error(`Downloaded archive did not contain ${relCmd}`);
}

async function extractArchive(archivePath: string, archiveUrl: string, destDir: string): Promise<void> {
  const lower = archiveUrl.toLowerCase();
  if (lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) {
    await runCommand("tar", ["-xzf", archivePath, "-C", destDir], destDir);
    return;
  }
  if (lower.endsWith(".tar.bz2") || lower.endsWith(".tbz2")) {
    await runCommand("tar", ["-xjf", archivePath, "-C", destDir], destDir);
    return;
  }
  if (lower.endsWith(".tar.xz") || lower.endsWith(".txz")) {
    await runCommand("tar", ["-xJf", archivePath, "-C", destDir], destDir);
    return;
  }
  if (lower.endsWith(".zip")) {
    if (process.platform === "win32") {
      await runCommand(
        "powershell",
        ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`],
        destDir
      );
    } else {
      await runCommand("unzip", ["-o", archivePath, "-d", destDir], destDir);
    }
    return;
  }
  if (lower.endsWith(".exe")) {
    await fs.copyFile(archivePath, path.join(destDir, path.basename(new URL(archiveUrl).pathname)));
    return;
  }
  throw new Error("Unsupported archive format.");
}

async function replaceDirAtomically(tmpDir: string, targetDir: string): Promise<void> {
  const backupDir = `${targetDir}.bak-${Date.now().toString(36)}`;
  let hadPrevious = false;
  try {
    await fs.stat(targetDir);
    hadPrevious = true;
    await fs.rename(targetDir, backupDir);
  } catch {
    hadPrevious = false;
  }
  try {
    await fs.rename(tmpDir, targetDir);
    if (hadPrevious) {
      await fs.rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
    }
  } catch (error) {
    if (hadPrevious) {
      await fs.rename(backupDir, targetDir).catch(() => undefined);
    }
    throw error;
  }
}

function packageNameFromSpec(pkgSpec: string): string {
  const trimmed = pkgSpec.trim();
  if (trimmed.startsWith("@")) {
    const secondAt = trimmed.indexOf("@", 1);
    return secondAt === -1 ? trimmed : trimmed.slice(0, secondAt);
  }
  const at = trimmed.indexOf("@");
  return at === -1 ? trimmed : trimmed.slice(0, at);
}

async function resolvePackageJsEntrypoint(
  extractDir: string,
  pkgSpec: string,
  binName: string
): Promise<string | null> {
  const pkgName = packageNameFromSpec(pkgSpec);
  if (!pkgName || pkgName.includes("..")) return null;
  const pkgDir = path.resolve(extractDir, "node_modules", pkgName);
  if (!isInside(path.resolve(extractDir), pkgDir)) return null;
  try {
    const raw = await fs.readFile(path.join(pkgDir, "package.json"), "utf8");
    const rel = parsePackageBinEntry(JSON.parse(raw), binName);
    if (!rel) return null;
    const full = path.resolve(pkgDir, rel);
    if (!isInside(pkgDir, full)) return null;
    if (!(await isExecutableFile(full))) return null;
    return path.relative(extractDir, full);
  } catch {
    return null;
  }
}

async function resolveNpmCliFromSibling(npmPath: string): Promise<string | null> {
  const candidate = path.join(path.dirname(npmPath), "node_modules", "npm", "bin", "npm-cli.js");
  return (await isExecutableFile(candidate)) ? candidate : null;
}

export interface InstallAcpAdapterDeps {
  acpRootDir: string;
  findExecutable(name: string): Promise<string | null>;
  searchEnvPath: string;
}

export async function installAcpAdapter(
  preset: AcpAgentPreset,
  deps: InstallAcpAdapterDeps
): Promise<AcpInstallResult | AcpInstallError> {
  const spec = ACP_PRESET_SPECS.find((s) => s.preset === preset);
  if (!spec?.registryId) {
    return { ok: false, error: "This agent has no official registry entry." };
  }

  let agent: RegistryAgent | undefined;
  try {
    const agents = await fetchRegistryAgents();
    agent = agents.find((item) => item.id === spec.registryId);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not reach the ACP registry." };
  }

  if (!agent) {
    return { ok: false, error: "Agent not found in the official ACP registry." };
  }

  await fs.mkdir(deps.acpRootDir, { recursive: true });
  const targetDir = managedInstallDir(deps.acpRootDir, preset);
  const tmpDir = path.join(deps.acpRootDir, `.tmp-${preset}-${crypto.randomBytes(4).toString("hex")}`);
  const workDir = path.join(tmpDir, "work");
  const extractDir = path.join(tmpDir, "dist");
  await fs.mkdir(workDir, { recursive: true });
  await fs.mkdir(extractDir, { recursive: true });

  const envWithPath: NodeJS.ProcessEnv = { ...process.env, PATH: deps.searchEnvPath };

  try {
    const platformKey = registryPlatformKey();
    const binaryEntry = agent.distribution?.binary?.[platformKey];

    if (binaryEntry) {
      const response = await fetch(binaryEntry.archive);
      if (!response.ok) {
        throw new Error(`Download failed (HTTP ${response.status}).`);
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (binaryEntry.sha256) {
        const digest = crypto.createHash("sha256").update(bytes).digest("hex");
        if (digest.toLowerCase() !== binaryEntry.sha256.toLowerCase()) {
          throw new Error("Checksum verification failed.");
        }
      }
      const archiveName = path.basename(new URL(binaryEntry.archive).pathname) || "archive";
      const archivePath = path.join(workDir, archiveName);
      await fs.writeFile(archivePath, bytes);
      await extractArchive(archivePath, binaryEntry.archive, extractDir);

      const extractedCmd = await findExtractedCommand(extractDir, binaryEntry.cmd);
      if (process.platform !== "win32") {
        await fs.chmod(extractedCmd, 0o755);
      }
      const relCmd = path.relative(extractDir, extractedCmd);
      const finalCmd = path.join(targetDir, relCmd);
      const args = binaryEntry.args ?? [...spec.binaryArgs];
      const meta: ManagedAcpInstall = {
        preset,
        registryId: agent.id,
        version: agent.version,
        method: "binary",
        command: finalCmd,
        args,
        installedAt: Date.now()
      };
      await fs.writeFile(path.join(extractDir, "install.json"), JSON.stringify(meta, null, 2), "utf8");
      await replaceDirAtomically(extractDir, targetDir);
      return { ok: true, version: agent.version, method: "binary", command: finalCmd };
    }

    const npxSpec = agent.distribution?.npx;
    if (!npxSpec) {
      return { ok: false, error: `No official package is available for ${platformKey}.` };
    }

    const npmPath = await deps.findExecutable("npm");
    const pnpmPath = npmPath ? null : await deps.findExecutable("pnpm");
    let portableRuntime: { binDir: string; nodePath: string; npmPath: string; npmCliPath: string } | null = null;
    if (!npmPath && !pnpmPath) {
      portableRuntime = await ensurePortableNodeRuntime(deps.acpRootDir);
      const sep = process.platform === "win32" ? ";" : ":";
      envWithPath.PATH = envWithPath.PATH
        ? `${portableRuntime.binDir}${sep}${envWithPath.PATH}`
        : portableRuntime.binDir;
    }

    await fs.writeFile(
      path.join(extractDir, "package.json"),
      JSON.stringify({ name: `mdword-acp-${preset}`, private: true }, null, 2),
      "utf8"
    );

    const npmInstallArgs = ["install", "--prefix", extractDir, "--no-audit", "--no-fund", "--save-exact", npxSpec.package];
    if (portableRuntime) {
      await runCommand(portableRuntime.nodePath, [portableRuntime.npmCliPath, ...npmInstallArgs], extractDir, envWithPath);
    } else if (npmPath) {
      if (process.platform === "win32" && /\.(cmd|bat)$/i.test(npmPath)) {
        const nodeExe = await deps.findExecutable("node");
        const npmCli = await resolveNpmCliFromSibling(npmPath);
        if (!nodeExe || !npmCli) {
          throw new Error("Could not locate node.exe or npm-cli.js next to npm.cmd.");
        }
        await runCommand(nodeExe, [npmCli, ...npmInstallArgs], extractDir, envWithPath);
      } else {
        await runCommand(npmPath, npmInstallArgs, extractDir, envWithPath);
      }
    } else if (pnpmPath) {
      if (process.platform === "win32" && /\.(cmd|bat)$/i.test(pnpmPath)) {
        const nodeExe = await deps.findExecutable("node");
        const fallbackRuntime = nodeExe ? null : await ensurePortableNodeRuntime(deps.acpRootDir);
        const runner = fallbackRuntime ?? (await readPortableNodeRuntime(deps.acpRootDir));
        if (runner) {
          await runCommand(runner.nodePath, [runner.npmCliPath, ...npmInstallArgs], extractDir, envWithPath);
        } else {
          throw new Error("pnpm.cmd cannot be launched directly on Windows; please install npm or remove pnpm.cmd from PATH.");
        }
      } else {
        await runCommand(pnpmPath, ["add", "--dir", extractDir, npxSpec.package], extractDir, envWithPath);
      }
    }

    const binName = spec.binary;
    const jsEntryRel = await resolvePackageJsEntrypoint(extractDir, npxSpec.package, binName);
    let foundRel: string | null = jsEntryRel;
    let runtime: "node" | undefined = jsEntryRel ? "node" : undefined;
    if (!foundRel) {
      const binCandidates =
        process.platform === "win32"
          ? [`${binName}.cmd`, `${binName}.exe`, binName]
          : [binName];
      for (const candidate of binCandidates) {
        const full = path.join(extractDir, "node_modules", ".bin", candidate);
        try {
          await fs.access(full);
          foundRel = path.join("node_modules", ".bin", candidate);
          break;
        } catch {
          /* try next */
        }
      }
    }
    if (!foundRel) {
      throw new Error(`Installed package did not provide executable "${binName}".`);
    }

    const finalCmd = path.join(targetDir, foundRel);
    const args = npxSpec.args ?? [...spec.npxArgs];
    const meta: ManagedAcpInstall = {
      preset,
      registryId: agent.id,
      version: agent.version,
      method: "package",
      ...(runtime ? { runtime } : {}),
      command: finalCmd,
      args,
      installedAt: Date.now()
    };
    await fs.writeFile(path.join(extractDir, "install.json"), JSON.stringify(meta, null, 2), "utf8");
    await replaceDirAtomically(extractDir, targetDir);
    return { ok: true, version: agent.version, method: "package", command: finalCmd };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Installation failed."
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function uninstallAcpAdapter(
  acpRootDir: string,
  preset: AcpAgentPreset
): Promise<{ ok: boolean; error?: string }> {
  try {
    await fs.rm(managedInstallDir(acpRootDir, preset), { recursive: true, force: true });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not remove adapter." };
  }
}
