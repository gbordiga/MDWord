/** Local agent provider integration via Agent Client Protocol (desktop only). See ADR-012. */

export type AssistantProvider = "openrouter" | "acp";

export type AcpAgentPreset = "claude" | "gemini" | "codex" | "custom";

export const ACP_PRESETS: readonly AcpAgentPreset[] = ["claude", "gemini", "codex", "custom"];

export const ACP_MAX_PROMPT_CHARS = 100_000;
export const ACP_MAX_CUSTOM_COMMAND_CHARS = 512;
export const ACP_MAX_CUSTOM_ARGS = 32;
export const ACP_MAX_CUSTOM_ARG_CHARS = 512;
export const ACP_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const ACP_TURN_TIMEOUT_MS = 10 * 60_000;

export interface AcpPresetSpec {
  preset: Exclude<AcpAgentPreset, "custom">;
  label: string;
  /** Preferred binary on PATH when installed globally. */
  binary: string;
  /** Arguments passed to `binary`. */
  binaryArgs: readonly string[];
  /** Fallback command executed through `npx` when the binary is not on PATH. */
  npxPackage: string;
  /** Arguments passed after `npx -y <package>`. */
  npxArgs: readonly string[];
}

export const ACP_PRESET_SPECS: readonly AcpPresetSpec[] = [
  {
    preset: "claude",
    label: "Claude Code",
    binary: "claude-agent-acp",
    binaryArgs: [],
    npxPackage: "@agentclientprotocol/claude-agent-acp",
    npxArgs: []
  },
  {
    preset: "gemini",
    label: "Gemini CLI",
    binary: "gemini",
    binaryArgs: ["--acp"],
    npxPackage: "@google/gemini-cli",
    npxArgs: ["--acp"]
  },
  {
    preset: "codex",
    label: "Codex",
    binary: "codex-acp",
    binaryArgs: [],
    npxPackage: "@zed-industries/codex-acp",
    npxArgs: []
  }
];

export interface AcpAgentInfo {
  preset: AcpAgentPreset;
  label: string;
  available: boolean;
  /** How it will launch when selected (e.g. `gemini --acp` or `npx -y @google/gemini-cli --acp`). */
  command: string;
  args: string[];
  /** True when launching via `npx` fallback rather than a local binary on PATH. */
  viaNpx: boolean;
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
  customCommand?: string;
  customArgs?: string[];
  /** Absolute workspace root, or null when no folder is open. Checked in main process. */
  root: string | null;
  /** Prompt text sent to the agent. */
  prompt: string;
}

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
      title: string;
      kind?: string;
      status: AcpToolStatus;
      detail?: string;
    }
  | {
      type: "permission";
      sessionId: string;
      turnId: string;
      requestId: string;
      title: string;
      toolCallId?: string;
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

export type AcpStartResult = { ok: true; sessionId: string } | { ok: false; error: string };

export interface AcpHostApi {
  listAgents(): Promise<AcpAgentInfo[]>;
  startTurn(request: AcpPromptRequest): Promise<AcpStartResult>;
  cancelTurn(turnId: string): Promise<void>;
  resetSession(sessionKey: string): Promise<void>;
  respondPermission(requestId: string, response: AcpPermissionResponse): Promise<void>;
  respondFsRead(requestId: string, response: AcpFsReadResponse): Promise<void>;
  respondFsWrite(requestId: string, response: AcpFsWriteResponse): Promise<void>;
  onEvent(handler: (event: AcpHostEvent) => void): () => void;
}
