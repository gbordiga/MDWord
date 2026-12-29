# ADR-012 ACP local agent provider (desktop)

## Status

Accepted. Extends `docs/ai-assistant.md` with an optional desktop-only backend using the [Agent Client Protocol (ACP)](https://agentclientprotocol.com/). OpenRouter BYOK stays the default across web, mobile, and desktop.

## Context

MDWord's built-in assistant runs through OpenRouter (`@mdword/agent`, AI SDK `streamText`). Many users already have local coding-agent CLIs installed and authenticated on their machine — **Claude Code**, **Gemini CLI**, or **Codex** — and want to drive them inside MDWord without paying for a separate OpenRouter key.

Two constraints apply:

1. **MDWord's contract (ADR-001, ADR-006):** The Markdown buffer in the editor is the source of truth. The renderer never spawns a process. Every document write passes through the Apply diff card (one undo step) unless the user explicitly enables automatic edit approval.
2. **Avoid reinventing the wheel:** We considered reusing `pingdotgg/t3code` (`packages/provider-acp`, MIT). It is a great protocol reference for permission modes, cancellation, and session lifecycle, but it depends deeply on the Effect runtime and T3 Code's server control plane. Pulling it into MDWord would add an unnecessary framework layer.

## Decision

Add an optional **ACP** provider mode alongside OpenRouter, **desktop (Electron) only**:

- **SDK:** Use the official **`@agentclientprotocol/sdk`** (stable v1 entrypoint) directly inside `apps/desktop/src/main`. No Effect runtime, no external daemon.
- **Supported presets:**
  - `claude`: Claude Code ACP adapter (`claude-agent-acp` on `PATH`, or `npx -y @agentclientprotocol/claude-agent-acp`)
  - `gemini`: Gemini CLI native ACP (`gemini --acp` on `PATH`, or `npx -y @google/gemini-cli --acp`)
  - `codex`: Codex ACP adapter (`codex-acp` on `PATH`, or `npx -y @zed-industries/codex-acp`)
  - `custom`: User-supplied executable and arguments stored in **user settings only** (never read from a workspace directory).
- **IPC boundary (`packages/shared/src/acp.ts`, `AssistantHostApi.acp`):**
  - The renderer never spawns processes. Electron main validates every payload with Zod, owns the stdio JSON-RPC connection, and forwards structured `AcpHostEvent` messages over IPC.
  - Web and mobile hosts omit `assistant.acp`, so ACP controls stay hidden there.
- **Buffer-first filesystem bridge & Apply cards:**
  - `fs/read_text_file`: Electron main validates the path stays inside the active workspace root (resolving symlinks with `fs.realpath`), then forwards a reverse request to the renderer so open unsaved buffers win over disk reads.
  - `fs/write_text_file`: Electron main validates the path stays inside the active workspace root and is an openable Markdown/text file, then forwards the proposed content to the renderer. The renderer converts it into MDWord's existing `EditProposal` diff card (`Apply` / `Discard`, 1 undo step). Nothing is written silently unless the user enabled `editApproval: "auto"`.
  - When no folder is open, ACP still runs inside a dedicated scratch directory and rejects arbitrary host paths outside open buffers.
- **Permissions & process hygiene:**
  - `session/request_permission` requests are forwarded to the renderer as an explicit approval card (`Allow once`, `Allow always`, `Reject once`, `Reject always`). Cancelling a turn cancels any pending permission or file request.
  - Spawned ACP processes receive a scrubbed environment (allowlist of `PATH`, `HOME`/`USERPROFILE`, `XDG_*`, locale, temp, `TERM`, plus common agent API key variables only when explicitly present in the user's host environment — never the MDWord OpenRouter key).
  - On turn cancel or app quit, MDWord sends `session/cancel` and terminates the child process tree if it does not exit promptly.
- **Privacy & logging:**
  - Do not log document bodies, prompts, or agent responses.
  - Conversation history stores thread text, tool titles, and edit outcomes only (never raw file contents or sensitive tokens).

## Alternatives considered

1. **Depend on `pingdotgg/t3code` directly.** Rejected due to the Effect runtime and server coupling; kept as an MIT design reference.
2. **Hand-roll JSON-RPC over stdio.** Rejected when `@agentclientprotocol/sdk` already provides the official typed v1 client, stream framing, and protocol types.
3. **Let ACP agents write directly to disk.** Rejected because it breaks MDWord's open-buffer source of truth, Apply cards, and single-undo guarantee.

## Consequences

- Desktop users can choose **OpenRouter** or **Local ACP (Claude Code / Gemini CLI / Codex / Custom)** in Assistant settings.
- `@agentclientprotocol/sdk` is added as a dependency of `@mdword/desktop` only (zero impact on the web static export bundle).
- `docs/ai-assistant.md` and `docs/security.md` describe the optional desktop ACP backend.
- Web and mobile remain completely unaffected (`assistant.acp` is absent).
