import path from "node:path";
import { client, RequestError, type ClientApp, type SessionUpdate, type ToolCallStatus } from "@agentclientprotocol/sdk";
import {
  ACP_PRESET_SPECS,
  type AcpAgentPreset,
  type AcpAuthMethod,
  type AcpConfigOption,
  type AcpConfigOptionValue,
  type AcpFsReadResponse,
  type AcpFsWriteResponse,
  type AcpHostEvent,
  type AcpModesState,
  type AcpPermissionOption,
  type AcpPermissionOptionKind,
  type AcpPermissionResponse,
  type AcpToolStatus
} from "@mdword/shared";
import { isInside } from "./shellCore";

/** Pure ACP helpers and SDK client factory (ADR-012). No Electron, no disk I/O. */

/**
 * Resolve a safe relative JS entrypoint from a package.json `bin` field so
 * managed npm adapters can be launched directly via `node <script>` without
 * invoking `cmd.exe` or `.cmd` shims on Windows.
 */
export function parsePackageBinEntry(
  pkgJson: unknown,
  binName: string
): string | null {
  if (!pkgJson || typeof pkgJson !== "object" || Array.isArray(pkgJson)) return null;
  const bin = (pkgJson as { bin?: unknown }).bin;
  let rel: string | null = null;
  if (typeof bin === "string") {
    rel = bin;
  } else if (bin && typeof bin === "object" && !Array.isArray(bin)) {
    const map = bin as Record<string, unknown>;
    if (typeof map[binName] === "string") rel = map[binName];
    else {
      const first = Object.values(map).find((v): v is string => typeof v === "string");
      rel = first ?? null;
    }
  }
  if (!rel || rel.includes("\0")) return null;
  const cleaned = rel.replace(/\\/g, "/").replace(/^\.\//, "").trim();
  if (!cleaned || cleaned.startsWith("/") || cleaned.split("/").includes("..")) return null;
  return /\.(cjs|mjs|js)$/i.test(cleaned) ? cleaned : null;
}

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
  // Desktop GUI vars so agent auth flows can open the user's browser on Linux.
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "DBUS_SESSION_BUS_ADDRESS",
  "BROWSER",
  // Local agent CLIs may authenticate via their own explicit host env vars.
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_BASE_URL",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "CODEX_API_KEY",
  "CURSOR_API_KEY",
  "XAI_API_KEY"
]);

const NEVER_FORWARD_ENV = /^(OPENROUTER_API_KEY|MDWORD_)/i;
const WRITABLE_EXT = /\.(md|markdown|mdown|mkd|txt|yaml|yml)$/i;

/**
 * Expand a leading `~` or `~/` to the user's home directory.
 */
export function expandTilde(input: string, homeDir: string): string {
  const trimmed = input.trim();
  if (!trimmed || !homeDir) return trimmed;
  if (trimmed === "~") return homeDir;
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(homeDir, trimmed.slice(2));
  }
  return trimmed;
}

/**
 * Build a deduplicated list of directories to search for local ACP binaries and
 * `npx`. Desktop apps launched from a GUI/compositor often inherit a minimal
 * `PATH` that omits user-local toolchains (mise, nvm, pnpm, cargo, Omarchy,
 * Homebrew, etc.).
 */
export function buildAcpSearchDirs(
  env: Record<string, string | undefined>,
  homeDir: string,
  platform: NodeJS.Platform,
  dynamicDirs: readonly string[] = []
): string[] {
  const pathKey = platform === "win32" ? "Path" : "PATH";
  const currentRaw = env.PATH ?? env[pathKey] ?? "";
  const sep = platform === "win32" ? ";" : ":";
  const raw: string[] = [];

  for (const dir of currentRaw.split(sep)) {
    if (dir.trim()) raw.push(dir.trim());
  }

  for (const dir of dynamicDirs) {
    if (dir.trim()) raw.push(dir.trim());
  }

  if (platform === "win32") {
    const p = path.win32;
    if (env.APPDATA) raw.push(p.join(env.APPDATA, "npm"));
    if (env.LOCALAPPDATA) {
      raw.push(
        p.join(env.LOCALAPPDATA, "pnpm"),
        p.join(env.LOCALAPPDATA, "Volta", "bin"),
        p.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"),
        p.join(env.LOCALAPPDATA, "Programs", "nodejs")
      );
    }
    if (homeDir) {
      raw.push(
        p.join(homeDir, ".local", "bin"),
        p.join(homeDir, ".cargo", "bin"),
        p.join(homeDir, ".bun", "bin"),
        p.join(homeDir, ".deno", "bin")
      );
    }
    if (env.ProgramFiles) raw.push(p.join(env.ProgramFiles, "nodejs"));
  } else {
    const p = path.posix;
    if (homeDir) {
      raw.push(
        p.join(homeDir, ".local", "state", "omarchy", "agent-accounts", "bin"),
        p.join(homeDir, ".local", "share", "mise", "shims"),
        p.join(homeDir, ".local", "bin"),
        p.join(homeDir, ".npm-global", "bin"),
        p.join(homeDir, ".npm", "bin"),
        p.join(homeDir, ".local", "share", "pnpm"),
        p.join(homeDir, ".volta", "bin"),
        p.join(homeDir, ".asdf", "shims"),
        p.join(homeDir, ".cargo", "bin"),
        p.join(homeDir, ".bun", "bin"),
        p.join(homeDir, ".deno", "bin"),
        p.join(homeDir, ".local", "share", "fnm", "aliases", "default", "bin"),
        p.join(homeDir, ".nodenv", "shims"),
        p.join(homeDir, ".config", "yarn", "global", "node_modules", ".bin")
      );
    }
    if (platform === "darwin") {
      raw.push("/opt/homebrew/bin", "/opt/homebrew/sbin");
    }
    raw.push("/usr/local/bin", "/usr/bin", "/bin");
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of raw) {
    const key = platform === "win32" ? dir.toLowerCase() : dir;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(dir);
  }
  return out;
}

/**
 * Build a scrubbed environment for spawned ACP processes. Keeps standard OS/XDG
 * paths and explicit provider auth keys when present on the host, while never
 * forwarding MDWord's OpenRouter key or unrelated app secrets.
 * Optionally augments `PATH` with discovered user bin directories so wrapper
 * scripts and npx-launched adapters can locate their sibling binaries.
 */
export function scrubAcpEnv(
  source: Record<string, string | undefined>,
  searchPathDirs?: readonly string[],
  platform: NodeJS.Platform = process.platform
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value == null) continue;
    if (NEVER_FORWARD_ENV.test(name)) continue;
    const upper = name.toUpperCase();
    if (ACP_ENV_ALLOW.has(upper) || upper.startsWith("LC_") || upper.startsWith("XDG_")) {
      out[name] = value;
    }
  }
  if (searchPathDirs && searchPathDirs.length > 0) {
    const sep = platform === "win32" ? ";" : ":";
    out.PATH = searchPathDirs.join(sep);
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
  npxPath: string | null
): AcpResolvedCommand | null {
  const spec = ACP_PRESET_SPECS.find((s) => s.preset === preset);
  if (!spec) return null;
  if (foundBinary) {
    return { command: foundBinary, args: [...spec.binaryArgs], viaNpx: false };
  }
  if (npxPath && spec.npxPackage) {
    return { command: npxPath, args: ["-y", spec.npxPackage, ...spec.npxArgs], viaNpx: true };
  }
  return null;
}

/**
 * Append stderr output into a small bounded tail buffer so startup failures can
 * be surfaced to the user without risking pipe deadlocks or unbounded memory.
 */
export function createStderrTail(maxChars = 2048): {
  append(chunk: string | Buffer): void;
  read(): string;
} {
  let buf = "";
  return {
    append(chunk) {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      buf += text;
      if (buf.length > maxChars) buf = buf.slice(-maxChars);
    },
    read() {
      return buf.trim();
    }
  };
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Strip MDWord's temporary scratch directory path from tool/permission labels
 * so users see `Untitled-1.md` instead of `/tmp/mdword-acp-XXXXXX/Untitled-1.md`.
 */
export function sanitizeAcpScratchText(text: string, scratchDir: string | null): string {
  if (!text || !scratchDir) return text;
  const normalized = scratchDir.replace(/[\\/]+$/, "");
  const base = path.basename(normalized);
  let out = text;
  // Strip full scratch dir path with optional trailing separator (POSIX or Windows).
  out = out.replace(new RegExp(`${escapeRegExp(normalized)}[\\\\/]*`, "g"), "");
  // Strip bare scratch folder name (e.g. "in mdword-acp-xBULI8/ and memory").
  if (base) {
    out = out.replace(new RegExp(`\\s+in\\s+${escapeRegExp(base)}[\\\\/]*(\\s+and\\s+memory)?`, "gi"), "");
    out = out.replace(new RegExp(`${escapeRegExp(base)}[\\\\/]+`, "g"), "");
    out = out.replace(new RegExp(`\\b${escapeRegExp(base)}\\b`, "g"), "this document");
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

/**
 * Clean up verbose or scratch-leaking permission button labels returned by CLIs.
 */
export function sanitizeAcpPermissionLabel(
  name: string,
  kind: AcpPermissionOptionKind,
  scratchDir: string | null
): string {
  const cleaned = sanitizeAcpScratchText(name, scratchDir);
  if (kind === "reject_once" && /what to do differently/i.test(cleaned)) {
    return "Deny";
  }
  if (kind === "reject_always" && /what to do differently/i.test(cleaned)) {
    return "Always deny";
  }
  if (kind === "allow_always" && scratchDir) {
    const base = path.basename(scratchDir.replace(/[\\/]+$/, ""));
    if (base && name.includes(base)) {
      return "Allow for this session";
    }
  }
  if (kind === "allow_once" && /^yes$/i.test(cleaned)) {
    return "Allow once";
  }
  return cleaned;
}

const MAX_EXTRACTED_COMMAND_CHARS = 4000;

/**
 * Conservatively extract an exact shell command string from an ACP tool call's
 * `rawInput`. Never guesses from human-readable `title` text and returns `null`
 * for ambiguous shapes (such as argv arrays) so policy checks fail closed.
 */
export function extractAcpCommandFromRawInput(rawInput: unknown): string | null {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) return null;
  const obj = rawInput as Record<string, unknown>;
  const raw = typeof obj.command === "string" ? obj.command : typeof obj.cmd === "string" ? obj.cmd : null;
  if (!raw) return null;
  if (raw.includes("\0")) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_EXTRACTED_COMMAND_CHARS) return null;
  return trimmed;
}

/**
 * When MDWord runs a local agent in scratch mode (no folder open), MDWord owns
 * a disposable temp copy of the active tab and still gates every resulting edit
 * through its own `Edits` setting (Apply/Discard card). Return an `allow_once`
 * option id to skip redundant double-prompts for pure read/edit permissions
 * confined strictly to `scratchDir`; return `null` for everything else
 * (commands, deletes, external paths, real workspaces).
 */
export function pickScratchAutoAllowOption(
  params: {
    title: string;
    kind?: string | null;
    locations?: readonly { path: string }[] | null;
    options: readonly AcpPermissionOption[];
  },
  scratchDir: string | null
): string | null {
  if (!scratchDir) return null;
  const once = params.options.find((opt) => opt.kind === "allow_once");
  if (!once) return null;

  const normalizedScratch = path.resolve(scratchDir);
  const safeKind = params.kind === "read" || params.kind === "edit";
  const locations = params.locations ?? [];

  if (safeKind && locations.length > 0) {
    const allInside = locations.every((loc) => {
      if (!loc.path || loc.path.includes("\0")) return false;
      const resolved = path.isAbsolute(loc.path)
        ? path.resolve(loc.path)
        : path.resolve(normalizedScratch, loc.path);
      return isInside(normalizedScratch, resolved);
    });
    if (allInside) return once.optionId;
  }

  // Fallback when an agent omits `kind`/`locations` but titles the call as an
  // edit/read of a single file inside MDWord's scratch directory.
  if (params.kind == null || safeKind) {
    const titleMatch = /^(?:Edit|Read|Write)\s+`([^`]+)`\s*$/i.exec(params.title.trim());
    if (titleMatch?.[1]) {
      const target = titleMatch[1];
      const resolved = path.isAbsolute(target)
        ? path.resolve(target)
        : path.resolve(normalizedScratch, target);
      if (isInside(normalizedScratch, resolved)) return once.optionId;
    }
  }

  return null;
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

/**
 * Normalize ACP v1 `configOptions` (flattening grouped select options) so the
 * renderer can display model, reasoning level (`thought_level`), mode, and any
 * extra agent controls consistently.
 */
export function normalizeAcpConfigOptions(raw: unknown): AcpConfigOption[] {
  if (!Array.isArray(raw)) return [];
  const out: AcpConfigOption[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    if (typeof entry.id !== "string" || typeof entry.name !== "string") continue;
    const description = typeof entry.description === "string" ? entry.description : null;
    const category = typeof entry.category === "string" ? entry.category : null;
    if (entry.type === "boolean" && typeof entry.currentValue === "boolean") {
      out.push({
        id: entry.id,
        name: entry.name,
        description,
        category,
        type: "boolean",
        currentValue: entry.currentValue
      });
      continue;
    }
    if (entry.type === "select" && typeof entry.currentValue === "string") {
      const options: AcpConfigOptionValue[] = [];
      if (Array.isArray(entry.options)) {
        for (const opt of entry.options) {
          if (!opt || typeof opt !== "object") continue;
          const obj = opt as Record<string, unknown>;
          if (typeof obj.value === "string" && typeof obj.name === "string") {
            options.push({
              value: obj.value,
              name: obj.name,
              description: typeof obj.description === "string" ? obj.description : null
            });
          } else if (Array.isArray(obj.options)) {
            const groupName = typeof obj.name === "string" ? obj.name : "";
            for (const sub of obj.options) {
              if (!sub || typeof sub !== "object") continue;
              const subObj = sub as Record<string, unknown>;
              if (typeof subObj.value === "string" && typeof subObj.name === "string") {
                options.push({
                  value: subObj.value,
                  name: groupName ? `${groupName} · ${subObj.name}` : subObj.name,
                  description: typeof subObj.description === "string" ? subObj.description : null
                });
              }
            }
          }
        }
      }
      out.push({
        id: entry.id,
        name: entry.name,
        description,
        category,
        type: "select",
        currentValue: entry.currentValue,
        options
      });
    }
  }
  return out;
}

/**
 * Normalize legacy ACP `modes` state returned by `session/new`.
 */
export function normalizeAcpModes(raw: unknown): AcpModesState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.currentModeId !== "string" || !Array.isArray(obj.availableModes)) return null;
  const availableModes = obj.availableModes
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .filter((item) => typeof item.id === "string" && typeof item.name === "string")
    .map((item) => ({
      id: item.id as string,
      name: item.name as string,
      description: typeof item.description === "string" ? item.description : null
    }));
  if (availableModes.length === 0) return null;
  return { currentModeId: obj.currentModeId, availableModes };
}

/**
 * Normalize ACP v1 `authMethods` returned by `initialize`.
 */
export function normalizeAcpAuthMethods(raw: unknown): AcpAuthMethod[] {
  if (!Array.isArray(raw)) return [];
  const out: AcpAuthMethod[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== "string" || !obj.id.trim()) continue;
    const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : obj.id;
    const description = typeof obj.description === "string" ? obj.description : null;
    const isTerminal = Array.isArray(obj.args) || (obj.env != null && typeof obj.env === "object");
    out.push({
      id: obj.id,
      name,
      description,
      type: isTerminal ? "terminal" : "agent"
    });
  }
  return out;
}

/**
 * True when an ACP RPC error indicates the user must authenticate before
 * starting a session (JSON-RPC `-32000` or explicit auth-required message).
 */
export function isAcpAuthRequiredError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const obj = error as { code?: unknown; message?: unknown };
  if (obj.code === -32000) {
    const msg = typeof obj.message === "string" ? obj.message : "";
    if (!msg || /auth|sign in|login|unauthoriz/i.test(msg)) return true;
  }
  const message =
    error instanceof Error
      ? error.message
      : typeof obj.message === "string"
        ? obj.message
        : "";
  return /authentication required|auth required|not authenticated|unauthorized|please sign in|login required/i.test(
    message
  );
}

const MAX_TOOL_DETAIL_CHARS = 300;

function truncateToolText(text: string, max = MAX_TOOL_DETAIL_CHARS): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function isGenericToolTitle(title: string | null | undefined): boolean {
  const t = (title ?? "").trim().toLowerCase();
  return !t || t === "tool call" || t === "tool";
}

function formatToolLocation(loc: { path?: string; line?: number | null }): string | null {
  if (!loc.path || loc.path.includes("\0")) return null;
  const p = loc.path.trim();
  if (!p) return null;
  return typeof loc.line === "number" && Number.isFinite(loc.line) && loc.line > 0 ? `${p}:${loc.line}` : p;
}

function summarizeToolInput(rawInput: unknown): string | null {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) return null;
  const obj = rawInput as Record<string, unknown>;
  const cmd =
    typeof obj.command === "string"
      ? obj.command
      : Array.isArray(obj.command) && obj.command.every((v) => typeof v === "string")
        ? obj.command.join(" ")
        : typeof obj.cmd === "string"
          ? obj.cmd
          : null;
  if (cmd && !cmd.includes("\0")) {
    const t = truncateToolText(cmd, 240);
    if (t) return t;
  }
  for (const key of ["query", "pattern", "search", "url", "file_path", "filePath", "target_file", "path"]) {
    const val = obj[key];
    if (typeof val === "string" && !val.includes("\0")) {
      const t = truncateToolText(val, 240);
      if (t) return t;
    }
  }
  return null;
}

function extractToolErrorText(
  content: readonly unknown[] | null | undefined,
  rawOutput: unknown
): string | null {
  if (typeof rawOutput === "string" && rawOutput.trim()) {
    return truncateToolText(rawOutput);
  }
  if (rawOutput && typeof rawOutput === "object" && !Array.isArray(rawOutput)) {
    const obj = rawOutput as Record<string, unknown>;
    for (const key of ["error", "message", "stderr"]) {
      if (typeof obj[key] === "string" && obj[key].trim()) {
        return truncateToolText(obj[key]);
      }
    }
  }
  if (Array.isArray(content)) {
    for (const entry of content) {
      if (entry && typeof entry === "object" && (entry as { type?: string }).type === "content") {
        const inner = (entry as { content?: unknown }).content;
        const text = extractText(inner);
        if (text) return truncateToolText(text);
      }
    }
  }
  return null;
}

function toolKindVerb(kind: string | null | undefined): string | null {
  switch (kind) {
    case "read":
      return "Read";
    case "edit":
      return "Edit";
    case "delete":
      return "Delete";
    case "move":
      return "Move";
    case "search":
      return "Search";
    case "execute":
      return "Run";
    case "fetch":
      return "Fetch";
    default:
      return null;
  }
}

function buildToolEvent(
  sessionId: string,
  turnId: string,
  update: {
    toolCallId: string;
    title?: string | null;
    name?: string | null;
    kind?: string | null;
    status?: ToolCallStatus | null;
    locations?: readonly { path: string; line?: number | null }[] | null;
    rawInput?: unknown;
    rawOutput?: unknown;
    content?: readonly unknown[] | null;
  },
  isUpdate: boolean
): AcpHostEvent {
  const status = mapToolStatus(update.status);
  const locText =
    update.locations
      ?.map((loc) => formatToolLocation(loc))
      .filter((v): v is string => Boolean(v)) ?? [];
  const inputSummary = summarizeToolInput(update.rawInput);
  const rawTitle = update.title?.trim();
  const rawName = update.name?.trim();

  let title: string | undefined;
  if (rawTitle && !isGenericToolTitle(rawTitle)) {
    title = truncateToolText(rawTitle, 160);
  } else {
    const verb = toolKindVerb(update.kind);
    const subject = locText[0] ?? inputSummary;
    if (verb && subject) {
      title = truncateToolText(`${verb} ${subject}`, 160);
    } else if (rawName && !isGenericToolTitle(rawName)) {
      title = truncateToolText(rawName, 160);
    } else if (rawTitle) {
      title = truncateToolText(rawTitle, 160);
    } else if (!isUpdate) {
      title = "Tool call";
    }
  }

  const detailParts: string[] = [];
  const seen = new Set<string>();
  const addPart = (part: string | null | undefined) => {
    const clean = part ? truncateToolText(part) : "";
    if (!clean) return;
    const norm = clean.toLowerCase();
    if (seen.has(norm)) return;
    if (title && title.toLowerCase().includes(norm)) return;
    seen.add(norm);
    detailParts.push(clean);
  };

  if (locText.length > 0) addPart(locText.join(", "));
  addPart(inputSummary);
  if (status === "error") {
    addPart(extractToolErrorText(update.content, update.rawOutput));
  }
  const detail = detailParts.length > 0 ? truncateToolText(detailParts.join(" · ")) : undefined;

  return {
    type: "tool",
    sessionId,
    turnId,
    toolCallId: update.toolCallId,
    ...(title ? { title } : {}),
    ...(update.kind ? { kind: update.kind } : {}),
    status,
    ...(detail ? { detail } : {})
  };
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
      return [buildToolEvent(sessionId, turnId, update, false)];
    }
    case "tool_call_update": {
      return [buildToolEvent(sessionId, turnId, update, true)];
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
    case "config_option_update": {
      return [
        {
          type: "config",
          sessionId,
          turnId,
          configOptions: normalizeAcpConfigOptions(update.configOptions)
        }
      ];
    }
    case "current_mode_update": {
      return typeof update.currentModeId === "string"
        ? [{ type: "mode", sessionId, turnId, currentModeId: update.currentModeId }]
        : [];
    }
    default:
      return [];
  }
}

export type AcpWorkspaceFileChange =
  | { kind: "modified"; rel: string; before: string; after: string }
  | { kind: "created"; rel: string; after: string };

/**
 * Find markdown files modified or created directly on disk during an ACP turn
 * (skipping paths already routed through ACP `fs/write_text_file`).
 * Set `includeCreated: false` when the pre-turn snapshot hit its cap so
 * un-snapshotted pre-existing files are never mistaken for new files.
 */
export function diffWorkspaceFileSnapshots(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  rpcWrittenPaths: ReadonlySet<string>,
  options: { includeCreated?: boolean } = {}
): AcpWorkspaceFileChange[] {
  const includeCreated = options.includeCreated ?? true;
  const changes: AcpWorkspaceFileChange[] = [];
  for (const [rel, afterContent] of after) {
    if (rpcWrittenPaths.has(rel.toLowerCase())) continue;
    const beforeContent = before.get(rel);
    if (beforeContent === undefined) {
      if (includeCreated) changes.push({ kind: "created", rel, after: afterContent });
    } else if (beforeContent !== afterContent) {
      changes.push({ kind: "modified", rel, before: beforeContent, after: afterContent });
    }
  }
  return changes.sort((a, b) => a.rel.localeCompare(b.rel));
}

export interface AcpClientCallbacks {
  getTurnId(sessionId: string): string;
  onEvent(event: AcpHostEvent): void;
  onPermission(params: {
    sessionId: string;
    turnId: string;
    title: string;
    toolCallId?: string;
    kind?: string | null;
    locations?: { path: string; line?: number | null }[] | null;
    rawInput?: unknown;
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
        kind: params.toolCall.kind ?? null,
        locations: params.toolCall.locations ?? null,
        rawInput: params.toolCall.rawInput,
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
