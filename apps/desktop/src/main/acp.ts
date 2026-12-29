import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { app, ipcMain, shell, type WebContents } from "electron";
import { z } from "zod";
import { ndJsonStream, PROTOCOL_VERSION, type ClientConnection } from "@agentclientprotocol/sdk";
import {
  ACP_AUTH_TIMEOUT_MS,
  ACP_MAX_FILE_BYTES,
  ACP_MAX_PROMPT_CHARS,
  ACP_PRESET_SPECS,
  ACP_TEST_TIMEOUT_MS,
  ACP_TURN_TIMEOUT_MS,
  MAX_WORKSPACE_LIST_DEPTH,
  isMarkdownFileName,
  redactKeys,
  shouldSkipWorkspaceDir,
  shouldSkipWorkspaceFile,
  type AcpAgentInfo,
  type AcpAgentPreset,
  type AcpAuthMethod,
  type AcpAuthenticateResult,
  type AcpConfigOption,
  type AcpFsReadResponse,
  type AcpFsWriteResponse,
  type AcpHostEvent,
  type AcpModesState,
  type AcpPermissionResponse,
  type AcpPrepareSessionResult,
  type AcpSessionSnapshot,
  type AcpSetConfigResult,
  type AcpSetModeResult,
  type AcpStartResult,
  type AcpTestResult
} from "@mdword/shared";
import {
  buildAcpSearchDirs,
  createAcpClientApp,
  createStderrTail,
  diffWorkspaceFileSnapshots,
  expandTilde,
  extractAcpCommandFromRawInput,
  isAcpAuthRequiredError,
  normalizeAcpAuthMethods,
  normalizeAcpConfigOptions,
  normalizeAcpModes,
  normalizeAcpWorkspacePath,
  pickScratchAutoAllowOption,
  resolveAcpPresetCommand,
  sanitizeAcpPermissionLabel,
  sanitizeAcpScratchText,
  scrubAcpEnv
} from "./acpCore";
import {
  installAcpAdapter,
  readManagedAcpInstall,
  readPortableNodeRuntime,
  uninstallAcpAdapter
} from "./acpRegistry";
import { isInside } from "./shellCore";

/**
 * Manages local ACP agent child processes in the Electron main process (ADR-012).
 * The renderer never spawns a process; it communicates strictly via IPC events
 * and responds to reverse `fs/read_text_file`, `fs/write_text_file`, and
 * `session/request_permission` requests so open buffers and Apply cards win.
 */

const presetSchema = z.enum(["agy", "claude", "codex", "cursor", "grok", "opencode"]);
const configValuesSchema = z.record(z.string().max(128), z.union([z.string().max(256), z.boolean()])).optional();

const startSchema = z.object({
  turnId: z.string().min(1).max(64),
  sessionKey: z.string().min(1).max(256),
  preset: presetSchema,
  root: z.string().min(1).max(4096).nullable(),
  openFile: z
    .object({
      name: z.string().min(1).max(256),
      content: z.string().max(ACP_MAX_FILE_BYTES)
    })
    .optional(),
  prompt: z.string().min(1).max(ACP_MAX_PROMPT_CHARS),
  configValues: configValuesSchema,
  modeId: z.string().max(128).optional()
});

const prepareSchema = z.object({
  sessionKey: z.string().min(1).max(256),
  preset: presetSchema,
  root: z.string().min(1).max(4096).nullable(),
  configValues: configValuesSchema,
  modeId: z.string().max(128).optional()
});

const setConfigSchema = z.object({
  sessionKey: z.string().min(1).max(256),
  configId: z.string().min(1).max(128),
  value: z.union([z.string().max(256), z.boolean()])
});

const setModeSchema = z.object({
  sessionKey: z.string().min(1).max(256),
  modeId: z.string().min(1).max(128)
});

const testSchema = z.object({
  preset: presetSchema
});

const authenticateSchema = z.object({
  preset: presetSchema,
  methodId: z.string().min(1).max(128),
  root: z.string().min(1).max(4096).nullable(),
  sessionKey: z.string().min(1).max(256).optional()
});

class AcpAuthRequiredError extends Error {
  readonly authMethods: AcpAuthMethod[];
  constructor(message: string, authMethods: AcpAuthMethod[]) {
    super(message);
    this.authMethods = authMethods;
  }
}

const permissionResponseSchema = z.union([
  z.object({ outcome: z.literal("selected"), optionId: z.string().min(1).max(128) }),
  z.object({ outcome: z.literal("cancelled") })
]);

const fsReadResponseSchema = z.union([
  z.object({ ok: z.literal(true), content: z.string().max(ACP_MAX_FILE_BYTES) }),
  z.object({ ok: z.literal(false), error: z.string().max(512) })
]);

const fsWriteResponseSchema = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), error: z.string().max(512) })
]);

interface PendingRequest<T> {
  turnId: string;
  resolve(value: T): void;
  fallback: T;
}

interface AcpSessionState {
  sessionKey: string;
  preset: AcpAgentPreset;
  fingerprint: string;
  child: ChildProcess;
  connection: ClientConnection;
  sessionId: string;
  workspaceRoot: string | null;
  cwd: string;
  activeTurnId: string;
  sender: WebContents;
  isScratchCwd: boolean;
  configOptions: AcpConfigOption[];
  modes: AcpModesState | null;
  /** Paths already delivered to the renderer via `fs/write_text_file` during the active turn. */
  turnRpcWrites: Set<string>;
}

const sessions = new Map<string, AcpSessionState>();
const activeTurns = new Map<string, { sessionKey: string; cancel: () => void }>();
const pendingPermissions = new Map<string, PendingRequest<AcpPermissionResponse>>();
const pendingReads = new Map<string, PendingRequest<AcpFsReadResponse>>();
const pendingWrites = new Map<string, PendingRequest<AcpFsWriteResponse>>();
let activeAuth: { cancel(): void; submitCode?(code: string): boolean } | null = null;
let requestCounter = 0;

function acpRootDir(): string {
  return path.join(app.getPath("userData"), "acp");
}

function nextReqId(prefix: string): string {
  requestCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${requestCounter}`;
}

function sendEvent(sender: WebContents, event: AcpHostEvent): void {
  if (!sender.isDestroyed()) sender.send("assistant.acp.event", event);
}

function snapshotOf(session: AcpSessionState): AcpSessionSnapshot {
  return {
    sessionId: session.sessionId,
    preset: session.preset,
    configOptions: session.configOptions,
    modes: session.modes
  };
}

async function isExecutable(file: string): Promise<boolean> {
  try {
    await fs.access(file, process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK);
    return (await fs.stat(file)).isFile();
  } catch {
    return false;
  }
}

async function readChildBinDirs(parent: string, suffix: string[]): Promise<string[]> {
  try {
    const entries = await fs.readdir(parent, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((name) => path.join(parent, name, ...suffix));
  } catch {
    return [];
  }
}

async function collectSearchDirs(): Promise<string[]> {
  const home = os.homedir();
  const dynamicDirs: string[] = [];
  if (process.platform !== "win32" && home) {
    const [nvm, miseNode, fnm] = await Promise.all([
      readChildBinDirs(path.join(home, ".nvm", "versions", "node"), ["bin"]),
      readChildBinDirs(path.join(home, ".local", "share", "mise", "installs", "node"), ["bin"]),
      readChildBinDirs(path.join(home, ".local", "share", "fnm", "node-versions"), ["installation", "bin"])
    ]);
    dynamicDirs.push(...nvm, ...miseNode, ...fnm);
  }
  const runtime = await readPortableNodeRuntime(acpRootDir());
  if (runtime) dynamicDirs.push(runtime.binDir);
  return buildAcpSearchDirs(process.env, home, process.platform, dynamicDirs);
}

async function findExecutable(nameOrPath: string, searchDirs: readonly string[]): Promise<string | null> {
  const expanded = expandTilde(nameOrPath, os.homedir());
  if (!expanded) return null;

  const hasSep = expanded.includes("/") || expanded.includes("\\");
  if (hasSep || path.isAbsolute(expanded)) {
    const resolved = path.resolve(expanded);
    const candidates =
      process.platform === "win32" && !path.extname(resolved)
        ? [`${resolved}.cmd`, `${resolved}.exe`, resolved]
        : [resolved];
    for (const candidate of candidates) {
      if (await isExecutable(candidate)) return candidate;
    }
    return null;
  }

  const candidates = process.platform === "win32" ? [`${expanded}.cmd`, `${expanded}.exe`, expanded] : [expanded];
  for (const dir of searchDirs) {
    for (const candidate of candidates) {
      const full = path.join(dir, candidate);
      if (await isExecutable(full)) return full;
    }
  }
  return null;
}

async function resolveCommandForPreset(
  preset: AcpAgentPreset,
  searchDirs: readonly string[]
): Promise<{ command: string; args: string[]; viaNpx: boolean; installedByMdword?: boolean; installedVersion?: string } | null> {
  const spec = ACP_PRESET_SPECS.find((s) => s.preset === preset);
  if (!spec) return null;

  // 1. Prefer a globally installed binary on PATH / user toolchain dirs.
  const binary = await findExecutable(spec.binary, searchDirs);
  if (binary) {
    return { command: binary, args: [...spec.binaryArgs], viaNpx: false };
  }

  // 2. Next prefer a managed install inside userData/acp/<preset>/.
  const managed = await readManagedAcpInstall(acpRootDir(), preset);
  if (managed) {
    // Cursor's ACP server rejects untrusted folders unless `--trust` is passed
    // (managed registry installs store `args: ["acp"]`). Never pass `--force`/`--yolo`.
    const baseArgs =
      preset === "cursor" && !managed.args.includes("--trust")
        ? ["--trust", ...managed.args]
        : managed.args;
    if (managed.runtime === "node") {
      const nodePath = await findExecutable("node", searchDirs);
      if (nodePath) {
        return {
          command: nodePath,
          args: [managed.command, ...baseArgs],
          viaNpx: false,
          installedByMdword: true,
          installedVersion: managed.version
        };
      }
    }
    return {
      command: managed.command,
      args: baseArgs,
      viaNpx: false,
      installedByMdword: true,
      installedVersion: managed.version
    };
  }

  // 3. Fall back to npx if available.
  const npxPath = spec.npxPackage ? await findExecutable("npx", searchDirs) : null;
  return resolveAcpPresetCommand(preset, null, npxPath);
}

function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid == null) return;
  if (process.platform === "win32") {
    const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    killer.on("error", () => child.kill());
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

function cancelPendingForTurn(turnId: string): void {
  for (const map of [pendingPermissions, pendingReads, pendingWrites] as Map<string, PendingRequest<unknown>>[]) {
    for (const [id, entry] of map) {
      if (entry.turnId !== turnId) continue;
      map.delete(id);
      entry.resolve(entry.fallback);
    }
  }
}

function waitForResponse<T>(
  map: Map<string, PendingRequest<T>>,
  requestId: string,
  turnId: string,
  fallback: T,
  signal: AbortSignal
): Promise<T> {
  if (signal.aborted) return Promise.resolve(fallback);
  return new Promise<T>((resolve) => {
    const onAbort = () => {
      const entry = map.get(requestId);
      if (!entry) return;
      map.delete(requestId);
      resolve(fallback);
    };
    map.set(requestId, {
      turnId,
      fallback,
      resolve: (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      }
    });
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function resolveSafePath(
  filePath: string,
  workspaceRoot: string | null,
  writable: boolean
): Promise<string | null> {
  const rel = normalizeAcpWorkspacePath(filePath, workspaceRoot, { writable });
  if (!rel) return null;
  if (!workspaceRoot) return rel;
  try {
    const realRoot = await fs.realpath(workspaceRoot);
    const candidate = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(workspaceRoot, filePath);
    const realCandidate = await fs.realpath(candidate).catch(() => candidate);
    if (!isInside(realRoot, realCandidate)) return null;
  } catch {
    return null;
  }
  return rel;
}

function destroySession(sessionKey: string): void {
  const existing = sessions.get(sessionKey);
  if (!existing) return;
  sessions.delete(sessionKey);
  cancelPendingForTurn(existing.activeTurnId);
  activeTurns.delete(existing.activeTurnId);
  try {
    existing.connection.close();
  } catch {
    /* already closed */
  }
  killTree(existing.child);
  if (existing.isScratchCwd) {
    void fs.rm(existing.cwd, { recursive: true, force: true }).catch(() => undefined);
  }
}

function destroySessionsForPreset(preset: AcpAgentPreset): void {
  for (const [key, session] of sessions) {
    if (session.preset === preset) destroySession(key);
  }
}

export async function listAcpAgents(): Promise<AcpAgentInfo[]> {
  const searchDirs = await collectSearchDirs();
  const npxPath = await findExecutable("npx", searchDirs);
  const root = acpRootDir();
  const out: AcpAgentInfo[] = [];
  for (const spec of ACP_PRESET_SPECS) {
    const [binary, managed, cli] = await Promise.all([
      findExecutable(spec.binary, searchDirs),
      readManagedAcpInstall(root, spec.preset),
      spec.cliBinary && spec.cliBinary !== spec.binary ? findExecutable(spec.cliBinary, searchDirs) : Promise.resolve(null)
    ]);
    const resolved = binary
      ? { command: binary, args: [...spec.binaryArgs], viaNpx: false }
      : managed
        ? { command: managed.command, args: managed.args, viaNpx: false }
        : resolveAcpPresetCommand(spec.preset, null, npxPath);
    const cliPath = binary ?? cli ?? undefined;
    out.push({
      preset: spec.preset,
      label: spec.label,
      available: resolved != null,
      command: resolved?.command ?? spec.binary,
      args: resolved?.args ?? [...spec.binaryArgs],
      viaNpx: resolved?.viaNpx ?? false,
      ...(binary ? { binaryPath: binary } : managed ? { binaryPath: managed.command } : {}),
      ...(cliPath ? { cliPath, cliDetected: true } : { cliDetected: false }),
      ...(spec.installHint ? { installHint: spec.installHint } : {}),
      ...(managed ? { installedByMdword: true, installedVersion: managed.version } : {}),
      canInstall: Boolean(spec.registryId)
    });
  }
  return out;
}

function formatSpawnFailure(error: unknown, stderrText: string): string {
  const base = error instanceof Error ? error.message : "spawn-failed";
  const redacted = redactKeys(stderrText);
  if (!redacted) return redactKeys(base);
  const firstLines = redacted.split(/\r?\n/).slice(-4).join("\n").slice(0, 400);
  return `${redactKeys(base)}\n${firstLines}`;
}

async function findClaudeCli(
  resolved: { command: string; args: readonly string[] },
  searchDirs: readonly string[]
): Promise<string | null> {
  const siblingName = process.platform === "win32" ? "claude.exe" : "claude";
  const entryDir = resolved.args[0] && path.isAbsolute(resolved.args[0]) ? path.dirname(resolved.args[0]) : null;
  const siblingFromEntry = entryDir ? await findExecutable(path.join(entryDir, siblingName), searchDirs) : null;
  const siblingFromCmd = await findExecutable(path.join(path.dirname(resolved.command), siblingName), searchDirs);
  return siblingFromEntry ?? siblingFromCmd ?? (await findExecutable("claude", searchDirs));
}

async function checkClaudeLoggedIn(
  claudeBin: string,
  searchDirs: readonly string[]
): Promise<boolean | null> {
  return new Promise((resolve) => {
    let stdout = "";
    let settled = false;
    const finish = (value: boolean | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    let child: ChildProcess;
    try {
      child = spawn(claudeBin, ["auth", "status"], {
        env: scrubAcpEnv(process.env, searchDirs),
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true
      });
    } catch {
      finish(null);
      return;
    }
    const timer = setTimeout(() => {
      killTree(child);
      finish(null);
    }, 5_000);
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
      if (stdout.length > 8192) stdout = stdout.slice(0, 8192);
    });
    child.once("error", () => finish(null));
    child.once("close", () => {
      try {
        const start = stdout.indexOf("{");
        const end = stdout.lastIndexOf("}");
        if (start !== -1 && end > start) {
          const parsed = JSON.parse(stdout.slice(start, end + 1)) as { loggedIn?: unknown };
          if (typeof parsed.loggedIn === "boolean") {
            finish(parsed.loggedIn);
            return;
          }
        }
      } catch {
        /* ignore non-JSON output */
      }
      finish(null);
    });
  });
}

export async function testAcpAgent(raw: unknown): Promise<AcpTestResult> {
  const req = testSchema.parse(raw);
  const searchDirs = await collectSearchDirs();
  const resolved = await resolveCommandForPreset(req.preset, searchDirs);
  if (!resolved) {
    return { ok: false, error: "agent-unavailable" };
  }

  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "mdword-acp-test-"));
  const stderr = createStderrTail();
  let child: ChildProcess | null = null;
  let connection: ClientConnection | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  try {
    child = spawn(resolved.command, resolved.args, {
      cwd,
      env: scrubAcpEnv(process.env, searchDirs),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32"
    });
    const spawned = child;
    spawned.stderr?.on("data", (chunk: Buffer) => stderr.append(chunk));

    if (!spawned.stdin || !spawned.stdout) {
      return { ok: false, error: "spawn-failed" };
    }

    const spawnFailed = new Promise<never>((_resolve, reject) => {
      spawned.once("error", (err) => reject(err));
    });

    const output = Writable.toWeb(spawned.stdin) as WritableStream<Uint8Array>;
    const input = Readable.toWeb(spawned.stdout) as ReadableStream<Uint8Array>;
    const clientApp = createAcpClientApp({
      getTurnId: () => "test",
      onEvent: () => undefined,
      onPermission: async () => ({ outcome: "cancelled" }),
      onFsRead: async () => ({ ok: false, error: "Not available during connection test." }),
      onFsWrite: async () => ({ ok: false, error: "Not available during connection test." })
    });
    connection = clientApp.connect(ndJsonStream(output, input));

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), ACP_TEST_TIMEOUT_MS);
    });

    const init = await Promise.race([
      connection.agent.request("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        clientInfo: { name: "mdword", version: app.getVersion() },
        clientCapabilities: { fs: { readTextFile: true, writeTextFile: true } }
      }),
      spawnFailed,
      timeoutPromise
    ]);

    const agentInfo = (init as { agentInfo?: { name?: string; version?: string } } | null)?.agentInfo;
    let authRequired: boolean | undefined;
    if (req.preset === "claude") {
      const claudeBin = await findClaudeCli(resolved, searchDirs);
      if (claudeBin) {
        const loggedIn = await checkClaudeLoggedIn(claudeBin, searchDirs);
        if (loggedIn === false) authRequired = true;
        else if (loggedIn === true) authRequired = false;
      }
    }
    return {
      ok: true,
      command: resolved.command,
      args: resolved.args,
      ...(agentInfo?.name ? { agentName: agentInfo.name } : {}),
      ...(agentInfo?.version ? { agentVersion: agentInfo.version } : {}),
      ...(authRequired !== undefined ? { authRequired, authMethods: [] } : {})
    };
  } catch (error) {
    const tail = redactKeys(stderr.read()).split(/\r?\n/).slice(-4).join("\n").slice(0, 400);
    const errMsg = error instanceof Error ? error.message : "spawn-failed";
    return {
      ok: false,
      error: errMsg === "timeout" ? "timeout" : redactKeys(errMsg),
      ...(tail ? { detail: tail } : {})
    };
  } finally {
    if (timer) clearTimeout(timer);
    try {
      connection?.close();
    } catch {
      /* ignore */
    }
    if (child) killTree(child);
    void fs.rm(cwd, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function runCliOauthLogin(
  command: string,
  args: string[],
  cwd: string,
  searchDirs: readonly string[],
  isScratchCwd: boolean,
  req: z.infer<typeof authenticateSchema>
): Promise<AcpAuthenticateResult> {
  const stderr = createStderrTail(4096);
  let child: ChildProcess | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let cancelled = false;
  let openedBrowser = false;
  const lineBuffers = { stdout: "", stderr: "" };

  const cleanAuthStderr = (raw: string): string =>
    raw
      .split(/\r?\n/)
      .filter((line) => !/https:\/\/[^\s"'<>]+/.test(line) && !/^Open this URL to sign in:/i.test(line.trim()))
      .join("\n")
      .trim();

  const tryOpenUrlFromText = (text: string) => {
    if (openedBrowser) return;
    const match = /https:\/\/[^\s"'<>]+/.exec(text);
    if (!match) return;
    try {
      const parsed = new URL(match[0]);
      if (parsed.protocol === "https:") {
        openedBrowser = true;
        void shell.openExternal(parsed.toString()).catch(() => undefined);
      }
    } catch {
      /* ignore malformed URLs */
    }
  };

  try {
    const env = scrubAcpEnv(process.env, searchDirs);
    // Suppress CLI auto-open on POSIX so Electron's shell.openExternal handles
    // it reliably without launching duplicate tabs.
    if (process.platform !== "win32") env.BROWSER = "/bin/true";

    child = spawn(command, args, {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32"
    });
    const spawned = child;
    activeAuth = {
      cancel: () => {
        cancelled = true;
        killTree(spawned);
      },
      submitCode: (rawCode: string) => {
        const cleaned = rawCode.trim();
        if (!cleaned || !spawned.stdin || spawned.stdin.destroyed || !spawned.stdin.writable) return false;
        try {
          spawned.stdin.write(`${cleaned}\n`);
          return true;
        } catch {
          return false;
        }
      }
    };

    const inspectChunk = (stream: "stdout" | "stderr", chunk: Buffer) => {
      const text = chunk.toString("utf8");
      stderr.append(text);
      if (openedBrowser) return;
      // Buffer until newline so a URL split across chunks is never opened truncated.
      lineBuffers[stream] += text;
      const lines = lineBuffers[stream].split(/\r?\n/);
      lineBuffers[stream] = lines.pop() ?? "";
      for (const line of lines) {
        tryOpenUrlFromText(line);
      }
      if (!openedBrowser && lineBuffers[stream].includes("https://")) {
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = setTimeout(() => {
          flushTimer = null;
          tryOpenUrlFromText(lineBuffers.stdout);
          tryOpenUrlFromText(lineBuffers.stderr);
        }, 250);
      }
    };

    spawned.stdout?.on("data", (chunk: Buffer) => inspectChunk("stdout", chunk));
    spawned.stderr?.on("data", (chunk: Buffer) => inspectChunk("stderr", chunk));

    const exitResult = await new Promise<{ code: number | null; error?: Error }>((resolve) => {
      timer = setTimeout(() => {
        killTree(spawned);
        resolve({ code: null, error: new Error("timeout") });
      }, ACP_AUTH_TIMEOUT_MS);
      spawned.once("error", (err) => resolve({ code: null, error: err }));
      spawned.once("exit", (code) => resolve({ code }));
    });

    if (cancelled) return { ok: false, error: "Sign-in cancelled." };
    if (exitResult.error) return { ok: false, error: formatSpawnFailure(exitResult.error, cleanAuthStderr(stderr.read())) };
    if (exitResult.code !== 0) {
      return { ok: false, error: formatSpawnFailure(new Error(`exit-${exitResult.code}`), cleanAuthStderr(stderr.read())) };
    }

    if (req.sessionKey) destroySession(req.sessionKey);
    else destroySessionsForPreset(req.preset);
    return { ok: true };
  } finally {
    activeAuth = null;
    if (flushTimer) clearTimeout(flushTimer);
    if (timer) clearTimeout(timer);
    if (child) killTree(child);
    if (isScratchCwd) void fs.rm(cwd, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function authenticateAcp(
  raw: unknown,
  isProjectRoot: (root: string) => boolean
): Promise<AcpAuthenticateResult> {
  const req = authenticateSchema.parse(raw);
  const workspaceRoot = req.root ? path.resolve(req.root) : null;
  if (workspaceRoot && !isProjectRoot(workspaceRoot)) return { ok: false, error: "bad-root" };

  const searchDirs = await collectSearchDirs();
  const resolved = await resolveCommandForPreset(req.preset, searchDirs);
  if (!resolved) return { ok: false, error: "agent-unavailable" };

  activeAuth?.cancel();

  const isScratchCwd = workspaceRoot === null;
  const cwd = workspaceRoot ?? (await fs.mkdtemp(path.join(os.tmpdir(), "mdword-acp-auth-")));

  // Grok Build 1.0.122's `agent stdio` inline `authenticate` hangs silently on
  // non-TTY stdio; use its browser loopback OAuth login command directly.
  if (req.preset === "grok" && req.methodId === "grok.com") {
    return runCliOauthLogin(resolved.command, ["login", "--oauth"], cwd, searchDirs, isScratchCwd, req);
  }

  // Claude Agent ACP v0.120.x advertises `authMethods: []` in `initialize` and
  // relies on the bundled/system `claude` CLI for OAuth login.
  if (req.preset === "claude") {
    const claudeBin = await findClaudeCli(resolved, searchDirs);
    if (!claudeBin) {
      if (isScratchCwd) void fs.rm(cwd, { recursive: true, force: true }).catch(() => undefined);
      return { ok: false, error: "Claude CLI was not found. Sign in from your terminal with `claude auth login`." };
    }
    return runCliOauthLogin(claudeBin, ["auth", "login"], cwd, searchDirs, isScratchCwd, req);
  }

  const stderr = createStderrTail(2048);
  let child: ChildProcess | null = null;
  let connection: ClientConnection | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cancelled = false;

  try {
    child = spawn(resolved.command, resolved.args, {
      cwd,
      env: scrubAcpEnv(process.env, searchDirs),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      detached: process.platform !== "win32"
    });
    const spawned = child;
    activeAuth = {
      cancel: () => {
        cancelled = true;
        try {
          connection?.close();
        } catch {
          /* ignore */
        }
        killTree(spawned);
      }
    };
    spawned.stderr?.on("data", (chunk: Buffer) => stderr.append(chunk));
    const spawnFailed = new Promise<never>((_resolve, reject) => {
      spawned.once("error", (err) => reject(err));
      spawned.once("exit", (code) => {
        if (code !== null && code !== 0) reject(new Error(`exit-${code}`));
        else if (cancelled) reject(new Error("cancelled"));
      });
    });

    if (!spawned.stdin || !spawned.stdout) {
      throw new Error("spawn-failed");
    }

    const clientApp = createAcpClientApp({
      getTurnId: () => "auth",
      onEvent: () => undefined,
      onPermission: async () => ({ outcome: "cancelled" }),
      onFsRead: async () => ({ ok: false, error: "Authentication in progress." }),
      onFsWrite: async () => ({ ok: false, error: "Authentication in progress." })
    });
    const output = Writable.toWeb(spawned.stdin) as WritableStream<Uint8Array>;
    const input = Readable.toWeb(spawned.stdout) as ReadableStream<Uint8Array>;
    connection = clientApp.connect(ndJsonStream(output, input));

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), ACP_AUTH_TIMEOUT_MS);
    });

    const init = await Promise.race([
      connection.agent.request("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        clientInfo: { name: "mdword", version: app.getVersion() },
        clientCapabilities: { fs: { readTextFile: true, writeTextFile: true } }
      }),
      spawnFailed,
      timeoutPromise
    ]);

    const methods = normalizeAcpAuthMethods((init as { authMethods?: unknown } | null)?.authMethods);
    const chosen = methods.find((m) => m.id === req.methodId);
    if (chosen?.type === "terminal") {
      return { ok: false, error: "Sign in to this agent from your terminal, then try again." };
    }

    await Promise.race([
      connection.agent.request("authenticate", { methodId: req.methodId }),
      spawnFailed,
      timeoutPromise
    ]);

    if (req.sessionKey) destroySession(req.sessionKey);
    else destroySessionsForPreset(req.preset);
    return { ok: true };
  } catch (error) {
    if (cancelled) return { ok: false, error: "Sign-in cancelled." };
    return { ok: false, error: formatSpawnFailure(error, stderr.read()) };
  } finally {
    activeAuth = null;
    if (timer) clearTimeout(timer);
    try {
      connection?.close();
    } catch {
      /* ignore */
    }
    if (child) killTree(child);
    if (isScratchCwd) void fs.rm(cwd, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function applyPreferredOptions(
  session: AcpSessionState,
  configValues?: Record<string, string | boolean>,
  modeId?: string
): Promise<void> {
  if (configValues) {
    for (const [configId, value] of Object.entries(configValues)) {
      const option = session.configOptions.find((opt) => opt.id === configId);
      if (!option) continue;
      if (option.currentValue === value) continue;
      if (option.type === "select" && typeof value === "string") {
        if (option.options && !option.options.some((o) => o.value === value)) continue;
        try {
          const res = await session.connection.agent.request("session/set_config_option", {
            sessionId: session.sessionId,
            configId,
            value
          });
          session.configOptions = normalizeAcpConfigOptions(res.configOptions);
        } catch {
          /* agent rejected option value; keep its default */
        }
      } else if (option.type === "boolean" && typeof value === "boolean") {
        try {
          const res = await session.connection.agent.request("session/set_config_option", {
            sessionId: session.sessionId,
            configId,
            type: "boolean",
            value
          });
          session.configOptions = normalizeAcpConfigOptions(res.configOptions);
        } catch {
          /* agent rejected option value; keep its default */
        }
      }
    }
  }
  if (modeId && session.modes && session.modes.currentModeId !== modeId) {
    if (session.modes.availableModes.some((m) => m.id === modeId)) {
      try {
        await session.connection.agent.request("session/set_mode", {
          sessionId: session.sessionId,
          modeId
        });
        session.modes = { ...session.modes, currentModeId: modeId };
      } catch {
        /* ignore */
      }
    }
  }
}

async function createSession(
  sender: WebContents,
  sessionKey: string,
  turnId: string,
  preset: AcpAgentPreset,
  workspaceRoot: string | null,
  configValues?: Record<string, string | boolean>,
  modeId?: string
): Promise<AcpSessionState> {
  const searchDirs = await collectSearchDirs();
  const resolved = await resolveCommandForPreset(preset, searchDirs);
  if (!resolved) throw new Error("agent-unavailable");

  // Claude Agent ACP v0.120.x allows `session/new` to succeed while logged out
  // and only fails later on `session/prompt`. Check `claude auth status` upfront
  // so `prepareSession` agrees with `testAcpAgent` and never clears the Sign-in prompt.
  if (preset === "claude") {
    const claudeBin = await findClaudeCli(resolved, searchDirs);
    if (claudeBin) {
      const loggedIn = await checkClaudeLoggedIn(claudeBin, searchDirs);
      if (loggedIn === false) {
        throw new AcpAuthRequiredError("Authentication required", []);
      }
    }
  }

  const isScratchCwd = workspaceRoot == null;
  const cwd = isScratchCwd
    ? await fs.mkdtemp(path.join(os.tmpdir(), "mdword-acp-"))
    : path.resolve(workspaceRoot);
  const fingerprint = JSON.stringify([preset, resolved.command, resolved.args, workspaceRoot ?? ""]);
  const stderr = createStderrTail();

  const child = spawn(resolved.command, resolved.args, {
    cwd,
    env: scrubAcpEnv(process.env, searchDirs),
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    detached: process.platform !== "win32"
  });

  // Always drain stderr so verbose agents cannot deadlock on a full pipe.
  child.stderr?.on("data", (chunk: Buffer) => stderr.append(chunk));

  if (!child.stdin || !child.stdout) {
    killTree(child);
    throw new Error("spawn-failed");
  }

  let sessionRef: AcpSessionState | null = null;
  const clientApp = createAcpClientApp({
    getTurnId: () => sessionRef?.activeTurnId ?? turnId,
    onEvent: (event) => {
      if (sessionRef) {
        if (event.type === "config") sessionRef.configOptions = event.configOptions;
        if (event.type === "mode" && sessionRef.modes) {
          sessionRef.modes = { ...sessionRef.modes, currentModeId: event.currentModeId };
        }
        const out =
          event.type === "tool" && sessionRef.isScratchCwd
            ? {
                ...event,
                ...(event.title ? { title: sanitizeAcpScratchText(event.title, sessionRef.cwd) } : {}),
                ...(event.detail ? { detail: sanitizeAcpScratchText(event.detail, sessionRef.cwd) } : {})
              }
            : event;
        sendEvent(sessionRef.sender, out);
      }
    },
    onPermission: async (params) => {
      if (!sessionRef) return { outcome: "cancelled" };
      const scratch = sessionRef.isScratchCwd ? sessionRef.cwd : null;
      const autoOptionId = pickScratchAutoAllowOption(params, scratch);
      if (autoOptionId) {
        return { outcome: "selected", optionId: autoOptionId };
      }
      const requestId = nextReqId("acp-perm");
      const command = params.kind === "execute" ? extractAcpCommandFromRawInput(params.rawInput) : null;
      sendEvent(sessionRef.sender, {
        type: "permission",
        sessionId: params.sessionId,
        turnId: params.turnId,
        requestId,
        title: scratch ? sanitizeAcpScratchText(params.title, scratch) : params.title,
        toolCallId: params.toolCallId,
        ...(params.kind ? { kind: params.kind } : {}),
        ...(command ? { command } : {}),
        options: params.options.map((opt) => ({
          ...opt,
          name: sanitizeAcpPermissionLabel(opt.name, opt.kind, scratch)
        }))
      });
      return waitForResponse<AcpPermissionResponse>(
        pendingPermissions,
        requestId,
        params.turnId,
        { outcome: "cancelled" },
        sessionRef.connection.signal
      );
    },
    onFsRead: async (params) => {
      if (!sessionRef) return { ok: false, error: "Session closed." };
      const rel = await resolveSafePath(params.path, sessionRef.workspaceRoot, false);
      if (!rel) return { ok: false, error: "Path is outside the open workspace." };
      const requestId = nextReqId("acp-read");
      sendEvent(sessionRef.sender, {
        type: "fs_read",
        sessionId: params.sessionId,
        turnId: params.turnId,
        requestId,
        path: rel,
        line: params.line,
        limit: params.limit
      });
      return waitForResponse<AcpFsReadResponse>(
        pendingReads,
        requestId,
        params.turnId,
        { ok: false, error: "Read cancelled." },
        sessionRef.connection.signal
      );
    },
    onFsWrite: async (params) => {
      if (!sessionRef) return { ok: false, error: "Session closed." };
      const rel = await resolveSafePath(params.path, sessionRef.workspaceRoot, true);
      if (!rel) return { ok: false, error: "Path is not an allowed writable file inside the workspace." };
      sessionRef.turnRpcWrites.add(rel.toLowerCase());
      const requestId = nextReqId("acp-write");
      sendEvent(sessionRef.sender, {
        type: "fs_write",
        sessionId: params.sessionId,
        turnId: params.turnId,
        requestId,
        path: rel,
        content: params.content
      });
      return waitForResponse<AcpFsWriteResponse>(
        pendingWrites,
        requestId,
        params.turnId,
        { ok: false, error: "Write cancelled." },
        sessionRef.connection.signal
      );
    }
  });

  const output = Writable.toWeb(child.stdin) as WritableStream<Uint8Array>;
  const input = Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>;
  const connection = clientApp.connect(ndJsonStream(output, input));

  child.once("exit", () => {
    if (sessions.get(sessionKey)?.child === child) destroySession(sessionKey);
  });
  child.once("error", () => {
    if (sessions.get(sessionKey)?.child === child) destroySession(sessionKey);
  });

  try {
    const init = await connection.agent.request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: { name: "mdword", version: app.getVersion() },
      clientCapabilities: { fs: { readTextFile: true, writeTextFile: true } }
    });
    const authMethods = normalizeAcpAuthMethods((init as { authMethods?: unknown } | null)?.authMethods);
    let created;
    try {
      created = await connection.agent.request("session/new", { cwd, mcpServers: [] });
    } catch (sessionError) {
      if (isAcpAuthRequiredError(sessionError)) {
        const msg =
          sessionError instanceof Error
            ? redactKeys(sessionError.message)
            : "Authentication required";
        throw new AcpAuthRequiredError(msg, authMethods);
      }
      throw sessionError;
    }
    sessionRef = {
      sessionKey,
      preset,
      fingerprint,
      child,
      connection,
      sessionId: created.sessionId,
      workspaceRoot,
      cwd,
      activeTurnId: turnId,
      sender,
      isScratchCwd,
      configOptions: normalizeAcpConfigOptions(created.configOptions),
      modes: normalizeAcpModes(created.modes),
      turnRpcWrites: new Set()
    };
    await applyPreferredOptions(sessionRef, configValues, modeId);
    sessions.set(sessionKey, sessionRef);
    return sessionRef;
  } catch (error) {
    try {
      connection.close();
    } catch {
      /* ignore */
    }
    killTree(child);
    if (isScratchCwd) void fs.rm(cwd, { recursive: true, force: true }).catch(() => undefined);
    if (error instanceof AcpAuthRequiredError) throw error;
    throw new Error(formatSpawnFailure(error, stderr.read()));
  }
}

async function ensureSession(
  sender: WebContents,
  sessionKey: string,
  turnId: string,
  preset: AcpAgentPreset,
  workspaceRoot: string | null,
  configValues?: Record<string, string | boolean>,
  modeId?: string
): Promise<AcpSessionState> {
  let session = sessions.get(sessionKey) ?? null;
  if (session) {
    const searchDirs = await collectSearchDirs();
    const resolved = await resolveCommandForPreset(preset, searchDirs);
    const nextFingerprint = resolved
      ? JSON.stringify([preset, resolved.command, resolved.args, workspaceRoot ?? ""])
      : "";
    if (!nextFingerprint || session.fingerprint !== nextFingerprint || session.connection.signal.aborted) {
      destroySession(sessionKey);
      session = null;
    }
  }
  if (!session) {
    session = await createSession(
      sender,
      sessionKey,
      turnId,
      preset,
      workspaceRoot,
      configValues,
      modeId
    );
  } else {
    session.sender = sender;
    await applyPreferredOptions(session, configValues, modeId);
  }
  return session;
}

async function prepareSession(
  sender: WebContents,
  raw: unknown,
  isProjectRoot: (root: string) => boolean
): Promise<AcpPrepareSessionResult> {
  const req = prepareSchema.parse(raw);
  const workspaceRoot = req.root ? path.resolve(req.root) : null;
  if (workspaceRoot && !isProjectRoot(workspaceRoot)) return { ok: false, error: "bad-root" };
  try {
    const session = await ensureSession(
      sender,
      req.sessionKey,
      "prepare",
      req.preset,
      workspaceRoot,
      req.configValues,
      req.modeId
    );
    return { ok: true, snapshot: snapshotOf(session) };
  } catch (error) {
    if (error instanceof AcpAuthRequiredError) {
      return {
        ok: false,
        error: error.message,
        authRequired: true,
        authMethods: error.authMethods
      };
    }
    return { ok: false, error: error instanceof Error ? error.message : "spawn-failed" };
  }
}

async function setConfigOption(raw: unknown): Promise<AcpSetConfigResult> {
  const req = setConfigSchema.parse(raw);
  const session = sessions.get(req.sessionKey);
  if (!session || session.connection.signal.aborted) {
    return { ok: false, error: "no-session" };
  }
  try {
    const res =
      typeof req.value === "boolean"
        ? await session.connection.agent.request("session/set_config_option", {
            sessionId: session.sessionId,
            configId: req.configId,
            type: "boolean",
            value: req.value
          })
        : await session.connection.agent.request("session/set_config_option", {
            sessionId: session.sessionId,
            configId: req.configId,
            value: req.value
          });
    session.configOptions = normalizeAcpConfigOptions(res.configOptions);
    return { ok: true, configOptions: session.configOptions };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? redactKeys(error.message) : "config-failed" };
  }
}

async function setMode(raw: unknown): Promise<AcpSetModeResult> {
  const req = setModeSchema.parse(raw);
  const session = sessions.get(req.sessionKey);
  if (!session || session.connection.signal.aborted) {
    return { ok: false, error: "no-session" };
  }
  try {
    await session.connection.agent.request("session/set_mode", {
      sessionId: session.sessionId,
      modeId: req.modeId
    });
    if (session.modes) session.modes = { ...session.modes, currentModeId: req.modeId };
    return { ok: true, currentModeId: req.modeId };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? redactKeys(error.message) : "mode-failed" };
  }
}

const MAX_SNAPSHOT_FILES = 300;
const MAX_SNAPSHOT_TOTAL_BYTES = 16 * 1024 * 1024;

interface WorkspaceMarkdownSnapshot {
  files: Map<string, string>;
  capped: boolean;
}

async function snapshotWorkspaceMarkdown(workspaceRoot: string): Promise<WorkspaceMarkdownSnapshot> {
  const files = new Map<string, string>();
  let totalBytes = 0;
  let capped = false;
  const rootResolved = path.resolve(workspaceRoot);

  async function walk(dir: string, depth: number): Promise<void> {
    if (capped || depth > MAX_WORKSPACE_LIST_DEPTH) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (capped) return;
      if (entry.isSymbolicLink() || shouldSkipWorkspaceFile(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (shouldSkipWorkspaceDir(entry.name)) continue;
        await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || !isMarkdownFileName(entry.name)) continue;
      const rel = normalizeAcpWorkspacePath(full, rootResolved, { writable: true });
      if (!rel) continue;
      if (files.size >= MAX_SNAPSHOT_FILES) {
        capped = true;
        return;
      }
      try {
        const stat = await fs.stat(full);
        if (!stat.isFile() || stat.size > ACP_MAX_FILE_BYTES) {
          capped = true;
          continue;
        }
        if (totalBytes + stat.size > MAX_SNAPSHOT_TOTAL_BYTES) {
          capped = true;
          return;
        }
        const content = await fs.readFile(full, "utf8");
        totalBytes += stat.size;
        files.set(rel, content);
      } catch {
        /* skip unreadable file */
      }
    }
  }

  await walk(rootResolved, 0);
  return { files, capped };
}

async function restoreWorkspaceFileSafely(
  workspaceRoot: string,
  rel: string,
  before: string | null
): Promise<boolean> {
  const safeRel = normalizeAcpWorkspacePath(rel, workspaceRoot, { writable: true });
  if (!safeRel) return false;
  try {
    const realRoot = await fs.realpath(workspaceRoot);
    const candidate = path.resolve(workspaceRoot, safeRel);
    const stat = await fs.lstat(candidate).catch(() => null);
    if (!stat || stat.isSymbolicLink() || !stat.isFile()) return false;
    const realCandidate = await fs.realpath(candidate);
    if (!isInside(realRoot, realCandidate)) return false;
    if (before === null) {
      await fs.rm(realCandidate, { force: true });
    } else {
      await fs.writeFile(realCandidate, before, "utf8");
    }
    return true;
  } catch {
    return false;
  }
}

async function startTurn(
  sender: WebContents,
  raw: unknown,
  isProjectRoot: (root: string) => boolean
): Promise<AcpStartResult> {
  const req = startSchema.parse(raw);
  const workspaceRoot = req.root ? path.resolve(req.root) : null;
  if (workspaceRoot && !isProjectRoot(workspaceRoot)) return { ok: false, error: "bad-root" };
  if (activeTurns.has(req.turnId)) return { ok: false, error: "duplicate-turn" };

  sendEvent(sender, {
    type: "status",
    sessionId: sessions.get(req.sessionKey)?.sessionId ?? "",
    turnId: req.turnId,
    status: "connecting"
  });

  if ([...activeTurns.values()].some((turn) => turn.sessionKey === req.sessionKey)) {
    return { ok: false, error: "busy" };
  }

  let session: AcpSessionState;
  try {
    session = await ensureSession(
      sender,
      req.sessionKey,
      req.turnId,
      req.preset,
      workspaceRoot,
      req.configValues,
      req.modeId
    );
  } catch (error) {
    if (error instanceof AcpAuthRequiredError) {
      sendEvent(sender, { type: "status", sessionId: "", turnId: req.turnId, status: "error", message: error.message });
      return {
        ok: false,
        error: error.message,
        authRequired: true,
        authMethods: error.authMethods
      };
    }
    const message = error instanceof Error ? error.message : "spawn-failed";
    sendEvent(sender, { type: "status", sessionId: "", turnId: req.turnId, status: "error", message });
    return { ok: false, error: message };
  }

  session.sender = sender;
  session.activeTurnId = req.turnId;
  session.turnRpcWrites.clear();
  const activeSession = session;
  let cancelled = false;

  // In scratch mode (no workspace folder open), seed the active open tab into
  // the temp directory so agents using their own native file tools can read/edit
  // it, then surface any change back as a MDWord Apply diff card.
  let seededScratch: { rel: string; absPath: string; before: string } | null = null;
  let workspaceSnapshot: WorkspaceMarkdownSnapshot | null = null;
  if (activeSession.isScratchCwd && req.openFile) {
    const safeName = normalizeAcpWorkspacePath(req.openFile.name, null, { writable: true });
    if (safeName) {
      const absPath = path.join(activeSession.cwd, safeName);
      if (isInside(path.resolve(activeSession.cwd), path.resolve(absPath))) {
        try {
          await fs.writeFile(absPath, req.openFile.content, "utf8");
          seededScratch = { rel: safeName, absPath, before: req.openFile.content };
        } catch {
          /* continue without scratch seed */
        }
      }
    }
  } else if (!activeSession.isScratchCwd && activeSession.workspaceRoot) {
    workspaceSnapshot = await snapshotWorkspaceMarkdown(activeSession.workspaceRoot);
  }

  if (activeSession.configOptions.length > 0) {
    sendEvent(sender, {
      type: "config",
      sessionId: activeSession.sessionId,
      turnId: req.turnId,
      configOptions: activeSession.configOptions
    });
  }
  if (activeSession.modes) {
    sendEvent(sender, {
      type: "mode",
      sessionId: activeSession.sessionId,
      turnId: req.turnId,
      currentModeId: activeSession.modes.currentModeId
    });
  }

  const timer = setTimeout(() => {
    cancelled = true;
    cancelPendingForTurn(req.turnId);
    void activeSession.connection.agent
      .notify("session/cancel", { sessionId: activeSession.sessionId })
      .catch(() => undefined);
  }, ACP_TURN_TIMEOUT_MS);

  activeTurns.set(req.turnId, {
    sessionKey: req.sessionKey,
    cancel: () => {
      cancelled = true;
      cancelPendingForTurn(req.turnId);
      void activeSession.connection.agent
        .notify("session/cancel", { sessionId: activeSession.sessionId })
        .catch(() => undefined);
    }
  });

  sendEvent(sender, {
    type: "status",
    sessionId: activeSession.sessionId,
    turnId: req.turnId,
    status: "running"
  });

  void (async () => {
    try {
      const response = await activeSession.connection.agent.request("session/prompt", {
        sessionId: activeSession.sessionId,
        prompt: [{ type: "text", text: req.prompt }]
      });
      const isCancelled = cancelled || response.stopReason === "cancelled";

      // If the agent modified the seeded scratch file directly on disk (without
      // calling ACP `fs/write_text_file`), restore the seed and emit `fs_write`
      // so the change goes through MDWord's Apply/Discard diff card.
      if (!isCancelled && seededScratch && !activeSession.turnRpcWrites.has(seededScratch.rel.toLowerCase())) {
        try {
          const stat = await fs.stat(seededScratch.absPath);
          if (stat.isFile() && stat.size <= ACP_MAX_FILE_BYTES) {
            const after = await fs.readFile(seededScratch.absPath, "utf8");
            if (after !== seededScratch.before) {
              await fs.writeFile(seededScratch.absPath, seededScratch.before, "utf8").catch(() => undefined);
              const requestId = nextReqId("acp-write");
              sendEvent(activeSession.sender, {
                type: "fs_write",
                sessionId: activeSession.sessionId,
                turnId: req.turnId,
                requestId,
                path: seededScratch.rel,
                content: after
              });
              await waitForResponse<AcpFsWriteResponse>(
                pendingWrites,
                requestId,
                req.turnId,
                { ok: false, error: "Write cancelled." },
                activeSession.connection.signal
              );
            }
          }
        } catch {
          /* file unchanged or unreadable */
        }
      }

      // Same safeguard for real project folders: if an agent wrote or created
      // markdown files directly via its own native tool (bypassing ACP
      // `fs/write_text_file`), restore the disk state first so Discard leaves
      // disk untouched, then route every change through Apply/Discard cards.
      if (!isCancelled && workspaceSnapshot && activeSession.workspaceRoot) {
        const afterSnapshot = await snapshotWorkspaceMarkdown(activeSession.workspaceRoot);
        const changes = diffWorkspaceFileSnapshots(
          workspaceSnapshot.files,
          afterSnapshot.files,
          activeSession.turnRpcWrites,
          { includeCreated: !workspaceSnapshot.capped }
        );
        const restored = await Promise.all(
          changes.map(async (change) => ({
            change,
            ok: await restoreWorkspaceFileSafely(
              activeSession.workspaceRoot!,
              change.rel,
              change.kind === "modified" ? change.before : null
            )
          }))
        );
        for (const { change, ok } of restored) {
          if (!ok || cancelled || activeSession.connection.signal.aborted) continue;
          const requestId = nextReqId("acp-write");
          sendEvent(activeSession.sender, {
            type: "fs_write",
            sessionId: activeSession.sessionId,
            turnId: req.turnId,
            requestId,
            path: change.rel,
            content: change.after
          });
          await waitForResponse<AcpFsWriteResponse>(
            pendingWrites,
            requestId,
            req.turnId,
            { ok: false, error: "Write cancelled." },
            activeSession.connection.signal
          );
        }
      }

      sendEvent(sender, {
        type: "status",
        sessionId: activeSession.sessionId,
        turnId: req.turnId,
        status: isCancelled ? "cancelled" : "done",
        stopReason: response.stopReason
      });
    } catch (error) {
      sendEvent(sender, {
        type: "status",
        sessionId: activeSession.sessionId,
        turnId: req.turnId,
        status: cancelled ? "cancelled" : "error",
        message: cancelled ? undefined : error instanceof Error ? redactKeys(error.message) : "prompt-failed"
      });
    } finally {
      clearTimeout(timer);
      cancelPendingForTurn(req.turnId);
      activeTurns.delete(req.turnId);
    }
  })();

  return { ok: true, sessionId: activeSession.sessionId };
}

export function killAcpSessions(): void {
  activeAuth?.cancel();
  for (const key of [...sessions.keys()]) destroySession(key);
}

export function registerAcpIpc(isProjectRoot: (root: string) => boolean): void {
  ipcMain.handle("assistant.acp.listAgents", () => listAcpAgents());
  ipcMain.handle("assistant.acp.testAgent", (_e, payload: unknown) => testAcpAgent(payload));
  ipcMain.handle("assistant.acp.authenticate", (_e, payload: unknown) =>
    authenticateAcp(payload, isProjectRoot)
  );
  ipcMain.handle("assistant.acp.submitAuthCode", (_e, code: unknown) => {
    const parsed = z.string().min(1).max(4096).parse(code);
    return activeAuth?.submitCode ? activeAuth.submitCode(parsed) : false;
  });
  ipcMain.handle("assistant.acp.cancelAuthenticate", () => {
    activeAuth?.cancel();
  });
  ipcMain.handle("assistant.acp.installAdapter", async (_e, presetRaw: unknown) => {
    const preset = presetSchema.parse(presetRaw);
    const searchDirs = await collectSearchDirs();
    const res = await installAcpAdapter(preset, {
      acpRootDir: acpRootDir(),
      findExecutable: (name) => findExecutable(name, searchDirs),
      searchEnvPath: searchDirs.join(process.platform === "win32" ? ";" : ":")
    });
    if (res.ok) destroySessionsForPreset(preset);
    return res;
  });
  ipcMain.handle("assistant.acp.uninstallAdapter", async (_e, presetRaw: unknown) => {
    const preset = presetSchema.parse(presetRaw);
    destroySessionsForPreset(preset);
    return uninstallAcpAdapter(acpRootDir(), preset);
  });
  ipcMain.handle("assistant.acp.prepareSession", (e, payload: unknown) =>
    prepareSession(e.sender, payload, isProjectRoot)
  );
  ipcMain.handle("assistant.acp.setConfigOption", (_e, payload: unknown) => setConfigOption(payload));
  ipcMain.handle("assistant.acp.setMode", (_e, payload: unknown) => setMode(payload));
  ipcMain.handle("assistant.acp.startTurn", (e, payload: unknown) => startTurn(e.sender, payload, isProjectRoot));
  ipcMain.handle("assistant.acp.cancelTurn", (_e, turnId: unknown) => {
    activeTurns.get(z.string().max(64).parse(turnId))?.cancel();
  });
  ipcMain.handle("assistant.acp.resetSession", (_e, sessionKey: unknown) => {
    destroySession(z.string().max(256).parse(sessionKey));
  });
  ipcMain.handle("assistant.acp.respondPermission", (_e, payload: unknown) => {
    const { requestId, response } = z
      .object({ requestId: z.string().max(128), response: permissionResponseSchema })
      .parse(payload);
    const entry = pendingPermissions.get(requestId);
    if (!entry) return;
    pendingPermissions.delete(requestId);
    entry.resolve(response);
  });
  ipcMain.handle("assistant.acp.respondFsRead", (_e, payload: unknown) => {
    const { requestId, response } = z
      .object({ requestId: z.string().max(128), response: fsReadResponseSchema })
      .parse(payload);
    const entry = pendingReads.get(requestId);
    if (!entry) return;
    pendingReads.delete(requestId);
    entry.resolve(response);
  });
  ipcMain.handle("assistant.acp.respondFsWrite", (_e, payload: unknown) => {
    const { requestId, response } = z
      .object({ requestId: z.string().max(128), response: fsWriteResponseSchema })
      .parse(payload);
    const entry = pendingWrites.get(requestId);
    if (!entry) return;
    pendingWrites.delete(requestId);
    entry.resolve(response);
  });
}
