import path from "node:path";
import { client, RequestError, type ClientApp, type SessionUpdate, type ToolCallStatus } from "@agentclientprotocol/sdk";
import {
  ACP_PRESET_SPECS,
  type AcpAgentPreset,
  type AcpFsReadResponse,
  type AcpFsWriteResponse,
  type AcpHostEvent,
  type AcpPermissionOption,
  type AcpPermissionOptionKind,
  type AcpPermissionResponse,
  type AcpToolStatus
} from "@mdword/shared";
import { isInside } from "./shellCore";

/** Pure ACP helpers and SDK client factory (ADR-012). No Electron, no disk I/O. */

const ACP_ENV_ALLOW = new Set([
  "PATH",
  "PATHEXT",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "USER",
  "USERNAME",
  "LOGNAME",
  "APPDATA",
  "LOCALAPPDATA",
  "SYSTEMROOT",
  "WINDIR",
  "COMSPEC",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LANGUAGE",
  "TZ",
  "TERM",
  "COLORTERM",
  "SHELL",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "NODE_EXTRA_CA_CERTS",
  // Local agent CLIs may authenticate via their own explicit host env vars.
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_BASE_URL",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "CODEX_API_KEY"
]);

const NEVER_FORWARD_ENV = /^(OPENROUTER_API_KEY|MDWORD_)/i;
const WRITABLE_EXT = /\.(md|markdown|mdown|mkd|txt|yaml|yml)$/i;

/**
 * Build a scrubbed environment for spawned ACP processes. Keeps standard OS/XDG
 * paths and explicit provider auth keys when present on the host, while never
 * forwarding MDWord's OpenRouter key or unrelated app secrets.
 */
export function scrubAcpEnv(source: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value == null) continue;
    if (NEVER_FORWARD_ENV.test(name)) continue;
    const upper = name.toUpperCase();
    if (ACP_ENV_ALLOW.has(upper) || upper.startsWith("LC_") || upper.startsWith("XDG_")) {
      out[name] = value;
    }
  }
  out.NO_COLOR = "1";
  return out;
}

export interface AcpResolvedCommand {
  command: string;
  args: string[];
  viaNpx: boolean;
}

export function resolveAcpPresetCommand(
  preset: AcpAgentPreset,
  foundBinary: string | null,
  npxPath: string | null,
  customCommand?: string,
  customArgs?: string[]
): AcpResolvedCommand | null {
  if (preset === "custom") {
    const command = customCommand?.trim();
    if (!command) return null;
    return { command, args: customArgs ?? [], viaNpx: false };
  }
  const spec = ACP_PRESET_SPECS.find((s) => s.preset === preset);
  if (!spec) return null;
  if (foundBinary) {
    return { command: foundBinary, args: [...spec.binaryArgs], viaNpx: false };
  }
  if (npxPath) {
    return { command: npxPath, args: ["-y", spec.npxPackage, ...spec.npxArgs], viaNpx: true };
  }
  return null;
}

/**
 * Check whether an ACP file path is valid inside the open workspace root (or
 * as a simple filename when no folder is open). Returns the normalized
 * workspace-relative POSIX path, or `null` when refused.
 */
export function normalizeAcpWorkspacePath(
  filePath: string,
  workspaceRoot: string | null,
  options: { writable?: boolean } = {}
): string | null {
  if (!filePath || filePath.includes("\0")) return null;
  if (workspaceRoot) {
    const root = path.resolve(workspaceRoot);
    const resolved = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(root, filePath);
    if (!isInside(root, resolved)) return null;
    const rel = path.relative(root, resolved).split(path.sep).join("/");
    if (!rel || rel === "." || rel.startsWith("../")) return null;
    if (options.writable && !WRITABLE_EXT.test(rel)) return null;
    return rel;
  }
  // When no folder is open, allow only bare filenames (open tabs).
  const base = path.basename(filePath);
  if (!base || base === "." || base === ".." || filePath.includes("..")) return null;
  if (options.writable && !WRITABLE_EXT.test(base)) return null;
  return base;
}

function mapToolStatus(status: ToolCallStatus | null | undefined): AcpToolStatus {
  if (status === "completed") return "ok";
  if (status === "failed") return "error";
  return "running";
}

function extractText(content: unknown): string {
  if (!content || typeof content !== "object") return "";
  const block = content as { type?: unknown; text?: unknown };
  return block.type === "text" && typeof block.text === "string" ? block.text : "";
}

function extractPermissionKind(kind: string): AcpPermissionOptionKind {
  switch (kind) {
    case "allow_once":
    case "allow_always":
    case "reject_once":
    case "reject_always":
      return kind;
    default:
      return "allow_once";
  }
}

export function mapSessionUpdateToEvents(
  sessionId: string,
  turnId: string,
  update: SessionUpdate
): AcpHostEvent[] {
  switch (update.sessionUpdate) {
    case "agent_message_chunk": {
      const text = extractText(update.content);
      return text ? [{ type: "text", sessionId, turnId, text }] : [];
    }
    case "agent_thought_chunk": {
      const text = extractText(update.content);
      return text ? [{ type: "thought", sessionId, turnId, text }] : [];
    }
    case "tool_call": {
      return [
        {
          type: "tool",
          sessionId,
          turnId,
          toolCallId: update.toolCallId,
          title: update.title || update.name || "Tool call",
          ...(update.kind ? { kind: update.kind } : {}),
          status: mapToolStatus(update.status)
        }
      ];
    }
    case "tool_call_update": {
      return [
        {
          type: "tool",
          sessionId,
          turnId,
          toolCallId: update.toolCallId,
          title: update.title ?? "Tool call",
          ...(update.kind ? { kind: update.kind } : {}),
          status: mapToolStatus(update.status)
        }
      ];
    }
    case "usage_update": {
      const costUsd = update.cost && update.cost.currency === "USD" ? update.cost.amount : null;
      return [
        {
          type: "usage",
          sessionId,
          turnId,
          costUsd,
          inputTokens: update.used
        }
      ];
    }
    default:
      return [];
  }
}

export interface AcpClientCallbacks {
  getTurnId(sessionId: string): string;
  onEvent(event: AcpHostEvent): void;
  onPermission(params: {
    sessionId: string;
    turnId: string;
    title: string;
    toolCallId?: string;
    options: AcpPermissionOption[];
  }): Promise<AcpPermissionResponse>;
  onFsRead(params: {
    sessionId: string;
    turnId: string;
    path: string;
    line?: number | null;
    limit?: number | null;
  }): Promise<AcpFsReadResponse>;
  onFsWrite(params: {
    sessionId: string;
    turnId: string;
    path: string;
    content: string;
  }): Promise<AcpFsWriteResponse>;
}

/**
 * Create a typed ACP v1 client app wired to MDWord's IPC callbacks.
 * Kept pure so unit tests can connect it directly to an in-process `agent()`.
 */
export function createAcpClientApp(callbacks: AcpClientCallbacks): ClientApp {
  return client({ name: "mdword" })
    .onNotification("session/update", ({ params }) => {
      const turnId = callbacks.getTurnId(params.sessionId);
      const events = mapSessionUpdateToEvents(params.sessionId, turnId, params.update);
      for (const event of events) callbacks.onEvent(event);
    })
    .onRequest("session/request_permission", async ({ params }) => {
      const turnId = callbacks.getTurnId(params.sessionId);
      const options: AcpPermissionOption[] = params.options.map((option) => ({
        optionId: option.optionId,
        name: option.name,
        kind: extractPermissionKind(option.kind)
      }));
      const decision = await callbacks.onPermission({
        sessionId: params.sessionId,
        turnId,
        title: params.toolCall.title ?? "Permission request",
        toolCallId: params.toolCall.toolCallId,
        options
      });
      if (decision.outcome === "cancelled") {
        return { outcome: { outcome: "cancelled" } };
      }
      return { outcome: { outcome: "selected", optionId: decision.optionId } };
    })
    .onRequest("fs/read_text_file", async ({ params }) => {
      const turnId = callbacks.getTurnId(params.sessionId);
      const result = await callbacks.onFsRead({
        sessionId: params.sessionId,
        turnId,
        path: params.path,
        line: params.line,
        limit: params.limit
      });
      if (!result.ok) {
        throw RequestError.invalidParams(undefined, result.error);
      }
      return { content: result.content };
    })
    .onRequest("fs/write_text_file", async ({ params }) => {
      const turnId = callbacks.getTurnId(params.sessionId);
      const result = await callbacks.onFsWrite({
        sessionId: params.sessionId,
        turnId,
        path: params.path,
        content: params.content
      });
      if (!result.ok) {
        throw RequestError.invalidParams(undefined, result.error);
      }
      return {};
    });
}
