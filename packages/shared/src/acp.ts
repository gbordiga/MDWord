/** Local agent provider integration via Agent Client Protocol (desktop only). See ADR-012. */

export type AssistantProvider = "openrouter" | "acp";

export type AcpAgentPreset = "agy" | "claude" | "codex" | "cursor" | "grok" | "opencode";

export type AgentId = AcpAgentPreset | "openrouter";

export const ACP_PRESETS: readonly AcpAgentPreset[] = ["agy", "claude", "codex", "cursor", "grok", "opencode"];

export const ALL_AGENT_IDS: readonly AgentId[] = ["agy", "claude", "codex", "cursor", "grok", "opencode", "openrouter"];

export const ACP_MAX_PROMPT_CHARS = 100_000;
export const ACP_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const ACP_TURN_TIMEOUT_MS = 10 * 60_000;
export const ACP_TEST_TIMEOUT_MS = 15_000;
export const ACP_AUTH_TIMEOUT_MS = 2 * 60_000;
export const ACP_REGISTRY_URL = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";

export interface AcpPresetSpec {
  preset: AcpAgentPreset;
  label: string;
  /** Official ACP Registry agent id used for on-demand installs into userData/acp. */
  registryId: string;
  /** Preferred ACP-capable binary on PATH when installed globally. */
  binary: string;
  /** Arguments passed to `binary`. */
  binaryArgs: readonly string[];
  /** Base CLI binary to detect when the ACP adapter is distributed separately (e.g. `codex`, `claude`). */
  cliBinary: string;
  /** Fallback command executed through `npx` when the binary is not installed locally. */
  npxPackage?: string;
  /** Arguments passed after `npx -y <package>`. */
  npxArgs: readonly string[];
  /** Suggested command shown when the ACP executable is not available locally. */
  installHint?: string;
}

export const ACP_PRESET_SPECS: readonly AcpPresetSpec[] = [
  {
    preset: "agy",
    label: "Antigravity",
    registryId: "antigravity-acp",
    binary: "agy",
    binaryArgs: ["acp"],
    cliBinary: "agy",
    npxArgs: []
  },
  {
    preset: "claude",
    label: "Claude Code",
    registryId: "claude-acp",
    binary: "claude-agent-acp",
    binaryArgs: [],
    cliBinary: "claude",
    npxPackage: "@agentclientprotocol/claude-agent-acp",
    npxArgs: [],
    installHint: "npm install -g @agentclientprotocol/claude-agent-acp"
  },
  {
    preset: "codex",
    label: "Codex",
    registryId: "codex-acp",
    binary: "codex-acp",
    binaryArgs: [],
    cliBinary: "codex",
    npxPackage: "@agentclientprotocol/codex-acp",
    npxArgs: [],
    installHint: "npm install -g @agentclientprotocol/codex-acp"
  },
  {
    preset: "cursor",
    label: "Cursor",
    registryId: "cursor",
    binary: "cursor-agent",
    binaryArgs: ["--trust", "acp"],
    cliBinary: "cursor-agent",
    npxArgs: []
  },
  {
    preset: "grok",
    label: "Grok Build",
    registryId: "grok-build",
    binary: "grok",
    binaryArgs: ["agent", "stdio"],
    cliBinary: "grok",
    npxPackage: "@xai-official/grok",
    npxArgs: ["agent", "stdio"],
    installHint: "npm install -g @xai-official/grok"
  },
  {
    preset: "opencode",
    label: "OpenCode",
    registryId: "opencode",
    binary: "opencode",
    binaryArgs: ["acp"],
    cliBinary: "opencode",
    npxPackage: "opencode-ai",
    npxArgs: ["acp"],
    installHint: "npm install -g opencode-ai"
  }
];

export interface AcpAgentInfo {
  preset: AcpAgentPreset;
  label: string;
  available: boolean;
  /** How it will launch when selected (e.g. `/usr/bin/agy acp`). */
  command: string;
  args: string[];
  /** True when launching via `npx` fallback rather than a local binary. */
  viaNpx: boolean;
  /** Resolved local executable path when found directly on disk. */
  binaryPath?: string;
  /** Resolved base CLI path when detected separately from its ACP adapter. */
  cliPath?: string;
  /** True when the underlying CLI is installed even if its ACP adapter/npx is missing. */
  cliDetected?: boolean;
  /** Suggested install command when unavailable locally. */
  installHint?: string;
  /** True when this agent/adapter was installed into MDWord's userData/acp directory. */
  installedByMdword?: boolean;
  /** Installed version when managed by MDWord. */
  installedVersion?: string;
  /** Whether MDWord can install this preset on demand from the official ACP registry. */
  canInstall?: boolean;
}

export interface AcpConfigOptionValue {
  value: string;
  name: string;
  description?: string | null;
}

export interface AcpConfigOption {
  id: string;
  name: string;
  description?: string | null;
  /** ACP semantic category: "mode", "model", "thought_level", "speed", etc. */
  category?: string | null;
  type: "select" | "boolean";
  currentValue: string | boolean;
  options?: AcpConfigOptionValue[];
}

export interface AcpModeOption {
  id: string;
  name: string;
  description?: string | null;
}

export interface AcpModesState {
  currentModeId: string;
  availableModes: AcpModeOption[];
}

export interface AcpSessionSnapshot {
  sessionId: string;
  preset: AcpAgentPreset;
  configOptions: AcpConfigOption[];
  modes: AcpModesState | null;
}

export interface AcpAgentPreferences {
  config?: Record<string, string | boolean>;
  modeId?: string;
}

export type AcpPermissionOptionKind = "allow_once" | "allow_always" | "reject_once" | "reject_always";

export interface AcpPermissionOption {
  optionId: string;
  name: string;
  kind: AcpPermissionOptionKind;
}

export interface AcpPromptRequest {
  /** Unique id for this turn. */
  turnId: string;
  /** Conversation / workspace key used to reuse the ACP session across turns. */
  sessionKey: string;
  preset: AcpAgentPreset;
  /** Absolute workspace root, or null when no folder is open. Checked in main process. */
  root: string | null;
  /**
   * When no folder is open (`root === null`), the active editor buffer seeded
   * into the temporary scratch directory so native CLI file tools can read/edit
   * it and MDWord can surface any change as an Apply diff card.
   */
  openFile?: { name: string; content: string };
  /** Prompt text sent to the agent. */
  prompt: string;
  /** Desired session config values to apply when starting a new session. */
  configValues?: Record<string, string | boolean>;
  /** Desired mode id to apply when starting a new session. */
  modeId?: string;
}

export interface AcpPrepareSessionRequest {
  sessionKey: string;
  preset: AcpAgentPreset;
  root: string | null;
  configValues?: Record<string, string | boolean>;
  modeId?: string;
}

export interface AcpAuthMethod {
  id: string;
  name: string;
  description?: string | null;
  type?: "agent" | "terminal";
}

export interface AcpAuthenticateRequest {
  preset: AcpAgentPreset;
  methodId: string;
  root: string | null;
  sessionKey?: string;
}

export type AcpAuthenticateResult = { ok: true } | { ok: false; error: string };

export type AcpPrepareSessionResult =
  | { ok: true; snapshot: AcpSessionSnapshot }
  | { ok: false; error: string; authRequired?: boolean; authMethods?: AcpAuthMethod[] };

export interface AcpSetConfigRequest {
  sessionKey: string;
  configId: string;
  value: string | boolean;
}

export type AcpSetConfigResult =
  | { ok: true; configOptions: AcpConfigOption[] }
  | { ok: false; error: string };

export interface AcpSetModeRequest {
  sessionKey: string;
  modeId: string;
}

export type AcpSetModeResult =
  | { ok: true; currentModeId: string }
  | { ok: false; error: string };

export interface AcpInstallResult {
  ok: true;
  version: string;
  method: "binary" | "package";
  command: string;
}

export interface AcpInstallError {
  ok: false;
  error: string;
}

export interface AcpTestRequest {
  preset: AcpAgentPreset;
}

export type AcpTestResult =
  | {
      ok: true;
      command: string;
      args: string[];
      agentName?: string;
      agentVersion?: string;
      authRequired?: boolean;
      authMethods?: AcpAuthMethod[];
    }
  | {
      ok: false;
      error: string;
      detail?: string;
    };

export type AcpToolStatus = "running" | "ok" | "error";

export type AcpTurnStatus = "connecting" | "running" | "done" | "cancelled" | "error";

export type AcpHostEvent =
  | { type: "text"; sessionId: string; turnId: string; text: string }
  | { type: "thought"; sessionId: string; turnId: string; text: string }
  | {
      type: "tool";
      sessionId: string;
      turnId: string;
      toolCallId: string;
      title?: string;
      kind?: string;
      status: AcpToolStatus;
      detail?: string;
    }
  | {
      type: "config";
      sessionId: string;
      turnId: string;
      configOptions: AcpConfigOption[];
    }
  | {
      type: "mode";
      sessionId: string;
      turnId: string;
      currentModeId: string;
    }
  | {
      type: "permission";
      sessionId: string;
      turnId: string;
      requestId: string;
      title: string;
      toolCallId?: string;
      /** ACP tool call kind (e.g. "execute", "edit", "read", "delete"). */
      kind?: string;
      /** Exact shell command extracted conservatively from `rawInput`, never from `title`. */
      command?: string;
      options: AcpPermissionOption[];
    }
  | {
      type: "fs_read";
      sessionId: string;
      turnId: string;
      requestId: string;
      /** Workspace-relative POSIX path when a folder is open, or filename otherwise. */
      path: string;
      line?: number | null;
      limit?: number | null;
    }
  | {
      type: "fs_write";
      sessionId: string;
      turnId: string;
      requestId: string;
      /** Workspace-relative POSIX path when a folder is open, or filename otherwise. */
      path: string;
      content: string;
    }
  | {
      type: "usage";
      sessionId: string;
      turnId: string;
      costUsd?: number | null;
      inputTokens?: number | null;
      outputTokens?: number | null;
    }
  | {
      type: "status";
      sessionId: string;
      turnId: string;
      status: AcpTurnStatus;
      stopReason?: string;
      message?: string;
    };

export type AcpPermissionResponse = { outcome: "selected"; optionId: string } | { outcome: "cancelled" };

export type AcpFsReadResponse = { ok: true; content: string } | { ok: false; error: string };

export type AcpFsWriteResponse = { ok: true } | { ok: false; error: string };

export type AcpStartResult =
  | { ok: true; sessionId: string }
  | { ok: false; error: string; authRequired?: boolean; authMethods?: AcpAuthMethod[] };

export interface AcpHostApi {
  listAgents(): Promise<AcpAgentInfo[]>;
  testAgent?(request: AcpTestRequest): Promise<AcpTestResult>;
  authenticate?(request: AcpAuthenticateRequest): Promise<AcpAuthenticateResult>;
  submitAuthCode?(code: string): Promise<boolean>;
  cancelAuthenticate?(): Promise<void>;
  installAdapter?(preset: AcpAgentPreset): Promise<AcpInstallResult | AcpInstallError>;
  uninstallAdapter?(preset: AcpAgentPreset): Promise<{ ok: boolean; error?: string }>;
  prepareSession?(request: AcpPrepareSessionRequest): Promise<AcpPrepareSessionResult>;
  setConfigOption?(request: AcpSetConfigRequest): Promise<AcpSetConfigResult>;
  setMode?(request: AcpSetModeRequest): Promise<AcpSetModeResult>;
  startTurn(request: AcpPromptRequest): Promise<AcpStartResult>;
  cancelTurn(turnId: string): Promise<void>;
  resetSession(sessionKey: string): Promise<void>;
  respondPermission(requestId: string, response: AcpPermissionResponse): Promise<void>;
  respondFsRead(requestId: string, response: AcpFsReadResponse): Promise<void>;
  respondFsWrite(requestId: string, response: AcpFsWriteResponse): Promise<void>;
  onEvent(handler: (event: AcpHostEvent) => void): () => void;
}
