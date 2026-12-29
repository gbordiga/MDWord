import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { app, ipcMain, type WebContents } from "electron";
import { z } from "zod";
import { ndJsonStream, PROTOCOL_VERSION, type ClientConnection } from "@agentclientprotocol/sdk";
import {
  ACP_MAX_CUSTOM_ARG_CHARS,
  ACP_MAX_CUSTOM_ARGS,
  ACP_MAX_CUSTOM_COMMAND_CHARS,
  ACP_MAX_FILE_BYTES,
  ACP_MAX_PROMPT_CHARS,
  ACP_PRESET_SPECS,
  ACP_TURN_TIMEOUT_MS,
  type AcpAgentInfo,
  type AcpAgentPreset,
  type AcpFsReadResponse,
  type AcpFsWriteResponse,
  type AcpHostEvent,
  type AcpPermissionResponse,
  type AcpStartResult
} from "@mdword/shared";
import {
  createAcpClientApp,
  normalizeAcpWorkspacePath,
  resolveAcpPresetCommand,
  scrubAcpEnv
} from "./acpCore";
import { isInside } from "./shellCore";

/**
 * Manages local ACP agent child processes in the Electron main process (ADR-012).
 * The renderer never spawns a process; it communicates strictly via IPC events
 * and responds to reverse `fs/read_text_file`, `fs/write_text_file`, and
 * `session/request_permission` requests so open buffers and Apply cards win.
 */

const startSchema = z.object({
  turnId: z.string().min(1).max(64),
  sessionKey: z.string().min(1).max(256),
  preset: z.enum(["claude", "gemini", "codex", "custom"]),
  customCommand: z.string().max(ACP_MAX_CUSTOM_COMMAND_CHARS).optional(),
  customArgs: z.array(z.string().max(ACP_MAX_CUSTOM_ARG_CHARS)).max(ACP_MAX_CUSTOM_ARGS).optional(),
  root: z.string().min(1).max(4096).nullable(),
  prompt: z.string().min(1).max(ACP_MAX_PROMPT_CHARS)
});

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
  fingerprint: string;
  child: ChildProcess;
  connection: ClientConnection;
  sessionId: string;
  workspaceRoot: string | null;
  cwd: string;
  activeTurnId: string;
  sender: WebContents;
  isScratchCwd: boolean;
}

const sessions = new Map<string, AcpSessionState>();
const activeTurns = new Map<string, { sessionKey: string; cancel: () => void }>();
const pendingPermissions = new Map<string, PendingRequest<AcpPermissionResponse>>();
const pendingReads = new Map<string, PendingRequest<AcpFsReadResponse>>();
const pendingWrites = new Map<string, PendingRequest<AcpFsWriteResponse>>();
let requestCounter = 0;

function nextReqId(prefix: string): string {
  requestCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${requestCounter}`;
}

function sendEvent(sender: WebContents, event: AcpHostEvent): void {
  if (!sender.isDestroyed()) sender.send("assistant.acp.event", event);
}

async function isExecutable(file: string): Promise<boolean> {
  try {
    await fs.access(file, process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK);
    return (await fs.stat(file)).isFile();
  } catch {
    return false;
  }
}

async function findOnPath(name: string): Promise<string | null> {
  const dirs = (process.env.PATH ?? process.env.Path ?? "").split(path.delimiter).filter(Boolean);
  const candidates = process.platform === "win32" ? [`${name}.cmd`, `${name}.exe`, name] : [name];
  for (const dir of dirs) {
    for (const candidate of candidates) {
      const full = path.join(dir, candidate);
      if (await isExecutable(full)) return full;
    }
  }
  return null;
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

export async function listAcpAgents(): Promise<AcpAgentInfo[]> {
  const npxPath = await findOnPath("npx");
  const out: AcpAgentInfo[] = [];
  for (const spec of ACP_PRESET_SPECS) {
    const binary = await findOnPath(spec.binary);
    const resolved = resolveAcpPresetCommand(spec.preset, binary, npxPath);
    out.push({
      preset: spec.preset,
      label: spec.label,
      available: resolved != null,
      command: resolved?.command ?? spec.binary,
      args: resolved?.args ?? [...spec.binaryArgs],
      viaNpx: resolved?.viaNpx ?? false
    });
  }
  return out;
}

async function createSession(
  sender: WebContents,
  sessionKey: string,
  turnId: string,
  preset: AcpAgentPreset,
  workspaceRoot: string | null,
  customCommand?: string,
  customArgs?: string[]
): Promise<AcpSessionState> {
  const binary =
    preset === "custom"
      ? null
      : await findOnPath(ACP_PRESET_SPECS.find((s) => s.preset === preset)?.binary ?? "");
  const npxPath = binary ? null : await findOnPath("npx");
  const resolved = resolveAcpPresetCommand(preset, binary, npxPath, customCommand, customArgs);
  if (!resolved) throw new Error("agent-unavailable");

  const isScratchCwd = workspaceRoot == null;
  const cwd = isScratchCwd
    ? await fs.mkdtemp(path.join(os.tmpdir(), "mdword-acp-"))
    : path.resolve(workspaceRoot);
  const fingerprint = JSON.stringify([preset, resolved.command, resolved.args, workspaceRoot ?? ""]);

  const child = spawn(resolved.command, resolved.args, {
    cwd,
    env: scrubAcpEnv(process.env),
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    detached: process.platform !== "win32"
  });

  if (!child.stdin || !child.stdout) {
    killTree(child);
    throw new Error("spawn-failed");
  }

  let sessionRef: AcpSessionState | null = null;
  const clientApp = createAcpClientApp({
    getTurnId: () => sessionRef?.activeTurnId ?? turnId,
    onEvent: (event) => {
      if (sessionRef) sendEvent(sessionRef.sender, event);
    },
    onPermission: async (params) => {
      if (!sessionRef) return { outcome: "cancelled" };
      const requestId = nextReqId("acp-perm");
      sendEvent(sessionRef.sender, {
        type: "permission",
        sessionId: params.sessionId,
        turnId: params.turnId,
        requestId,
        title: params.title,
        toolCallId: params.toolCallId,
        options: params.options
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
    await connection.agent.request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: { name: "mdword", version: app.getVersion() },
      clientCapabilities: { fs: { readTextFile: true, writeTextFile: true } }
    });
    const created = await connection.agent.request("session/new", { cwd, mcpServers: [] });
    sessionRef = {
      sessionKey,
      fingerprint,
      child,
      connection,
      sessionId: created.sessionId,
      workspaceRoot,
      cwd,
      activeTurnId: turnId,
      sender,
      isScratchCwd
    };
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
    throw error;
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

  let session = sessions.get(req.sessionKey) ?? null;
  if (session) {
    if ([...activeTurns.values()].some((turn) => turn.sessionKey === req.sessionKey)) {
      return { ok: false, error: "busy" };
    }
    const binary =
      req.preset === "custom"
        ? null
        : await findOnPath(ACP_PRESET_SPECS.find((s) => s.preset === req.preset)?.binary ?? "");
    const npxPath = binary ? null : await findOnPath("npx");
    const resolved = resolveAcpPresetCommand(req.preset, binary, npxPath, req.customCommand, req.customArgs);
    const nextFingerprint = resolved
      ? JSON.stringify([req.preset, resolved.command, resolved.args, workspaceRoot ?? ""])
      : "";
    if (!nextFingerprint || session.fingerprint !== nextFingerprint || session.connection.signal.aborted) {
      destroySession(req.sessionKey);
      session = null;
    }
  }

  try {
    if (!session) {
      session = await createSession(
        sender,
        req.sessionKey,
        req.turnId,
        req.preset,
        workspaceRoot,
        req.customCommand,
        req.customArgs
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "spawn-failed";
    sendEvent(sender, { type: "status", sessionId: "", turnId: req.turnId, status: "error", message });
    return { ok: false, error: message };
  }

  session.sender = sender;
  session.activeTurnId = req.turnId;
  const activeSession = session;
  let cancelled = false;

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
        message: cancelled ? undefined : error instanceof Error ? error.message : "prompt-failed"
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
  for (const key of [...sessions.keys()]) destroySession(key);
}

export function registerAcpIpc(isProjectRoot: (root: string) => boolean): void {
  ipcMain.handle("assistant.acp.listAgents", () => listAcpAgents());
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
