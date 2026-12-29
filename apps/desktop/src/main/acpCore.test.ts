import path from "node:path";
import { agent, PROTOCOL_VERSION } from "@agentclientprotocol/sdk";
import { describe, expect, it } from "vitest";
import type { AcpHostEvent } from "@mdword/shared";
import {
  createAcpClientApp,
  mapSessionUpdateToEvents,
  normalizeAcpWorkspacePath,
  resolveAcpPresetCommand,
  scrubAcpEnv
} from "./acpCore";

describe("scrubAcpEnv", () => {
  it("strips OpenRouter keys, MDWord vars, and unrelated secrets", () => {
    const env = scrubAcpEnv({
      PATH: "/usr/bin",
      HOME: "/home/alice",
      XDG_CONFIG_HOME: "/home/alice/.config",
      LANG: "en_US.UTF-8",
      LC_ALL: "en_US.UTF-8",
      OPENROUTER_API_KEY: "sk-or-secret",
      MDWORD_TEST: "1",
      AWS_SECRET_ACCESS_KEY: "aws-secret",
      GEMINI_API_KEY: "gem-host-key"
    });
    expect(env.PATH).toBe("/usr/bin");
    expect(env.HOME).toBe("/home/alice");
    expect(env.XDG_CONFIG_HOME).toBe("/home/alice/.config");
    expect(env.LC_ALL).toBe("en_US.UTF-8");
    expect(env.GEMINI_API_KEY).toBe("gem-host-key");
    expect(env.OPENROUTER_API_KEY).toBeUndefined();
    expect(env.MDWORD_TEST).toBeUndefined();
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
    expect(env.NO_COLOR).toBe("1");
  });
});

describe("resolveAcpPresetCommand", () => {
  it("prefers local binary over npx fallback", () => {
    expect(resolveAcpPresetCommand("gemini", "/usr/local/bin/gemini", "/usr/bin/npx")).toEqual({
      command: "/usr/local/bin/gemini",
      args: ["--acp"],
      viaNpx: false
    });
    expect(resolveAcpPresetCommand("claude", null, "/usr/bin/npx")).toEqual({
      command: "/usr/bin/npx",
      args: ["-y", "@agentclientprotocol/claude-agent-acp"],
      viaNpx: true
    });
    expect(resolveAcpPresetCommand("codex", null, null)).toBeNull();
  });

  it("resolves custom commands directly", () => {
    expect(resolveAcpPresetCommand("custom", null, null, "my-agent", ["--stdio"])).toEqual({
      command: "my-agent",
      args: ["--stdio"],
      viaNpx: false
    });
    expect(resolveAcpPresetCommand("custom", null, null, "   ")).toBeNull();
  });
});

describe("normalizeAcpWorkspacePath", () => {
  const root = path.resolve("/tmp/mdword-workspace");

  it("keeps paths inside the workspace and rejects escapes", () => {
    expect(normalizeAcpWorkspacePath(path.join(root, "docs", "notes.md"), root)).toBe("docs/notes.md");
    expect(normalizeAcpWorkspacePath("notes.md", root, { writable: true })).toBe("notes.md");
    expect(normalizeAcpWorkspacePath(path.join(root, "..", "etc", "passwd"), root)).toBeNull();
    expect(normalizeAcpWorkspacePath("script.sh", root, { writable: true })).toBeNull();
    expect(normalizeAcpWorkspacePath("script.sh", root, { writable: false })).toBe("script.sh");
  });

  it("only allows bare filenames when no workspace folder is open", () => {
    expect(normalizeAcpWorkspacePath("report.md", null, { writable: true })).toBe("report.md");
    expect(normalizeAcpWorkspacePath("../secret.md", null, { writable: true })).toBeNull();
    expect(normalizeAcpWorkspacePath("run.exe", null, { writable: true })).toBeNull();
  });
});

describe("mapSessionUpdateToEvents", () => {
  it("maps message chunks, thoughts, tools, and USD usage", () => {
    expect(
      mapSessionUpdateToEvents("s1", "t1", {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Hello " }
      })
    ).toEqual([{ type: "text", sessionId: "s1", turnId: "t1", text: "Hello " }]);

    expect(
      mapSessionUpdateToEvents("s1", "t1", {
        sessionUpdate: "agent_thought_chunk",
        content: { type: "text", text: "Thinking..." }
      })
    ).toEqual([{ type: "thought", sessionId: "s1", turnId: "t1", text: "Thinking..." }]);

    expect(
      mapSessionUpdateToEvents("s1", "t1", {
        sessionUpdate: "tool_call",
        toolCallId: "tc1",
        title: "Read report.md",
        kind: "read",
        status: "in_progress"
      })
    ).toEqual([
      {
        type: "tool",
        sessionId: "s1",
        turnId: "t1",
        toolCallId: "tc1",
        title: "Read report.md",
        kind: "read",
        status: "running"
      }
    ]);

    expect(
      mapSessionUpdateToEvents("s1", "t1", {
        sessionUpdate: "usage_update",
        used: 1200,
        size: 100000,
        cost: { amount: 0.05, currency: "USD" }
      })
    ).toEqual([{ type: "usage", sessionId: "s1", turnId: "t1", costUsd: 0.05, inputTokens: 1200 }]);
  });
});

describe("createAcpClientApp end-to-end with in-process agent", () => {
  it("handles initialize, session/new, prompt streaming, fs read/write, and permission requests", async () => {
    const events: AcpHostEvent[] = [];
    const writes: { path: string; content: string }[] = [];
    let permissionSeen = false;

    const fakeAgent = agent({ name: "fake-acp-agent" })
      .onRequest("initialize", async () => ({
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: {}
      }))
      .onRequest("session/new", async () => ({
        sessionId: "sess-1"
      }))
      .onRequest("session/prompt", async (ctx) => {
        const readRes = await ctx.client.request("fs/read_text_file", {
          sessionId: "sess-1",
          path: "/ws/report.md"
        });
        const permRes = await ctx.client.request("session/request_permission", {
          sessionId: "sess-1",
          toolCall: { toolCallId: "tc-write", title: "Update report.md" },
          options: [
            { optionId: "allow", name: "Allow once", kind: "allow_once" },
            { optionId: "reject", name: "Reject", kind: "reject_once" }
          ]
        });
        if (permRes.outcome.outcome === "selected" && permRes.outcome.optionId === "allow") {
          await ctx.client.request("fs/write_text_file", {
            sessionId: "sess-1",
            path: "/ws/report.md",
            content: `${readRes.content}\nEdited!`
          });
        }
        await ctx.client.notify("session/update", {
          sessionId: "sess-1",
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "Done updating report.md." }
          }
        });
        return { stopReason: "end_turn" };
      });

    const clientApp = createAcpClientApp({
      getTurnId: () => "turn-1",
      onEvent: (event) => events.push(event),
      onPermission: async (params) => {
        permissionSeen = true;
        expect(params.title).toBe("Update report.md");
        return { outcome: "selected", optionId: "allow" };
      },
      onFsRead: async (params) => {
        expect(params.path).toBe("/ws/report.md");
        return { ok: true, content: "# Hello" };
      },
      onFsWrite: async (params) => {
        writes.push({ path: params.path, content: params.content });
        return { ok: true };
      }
    });

    await clientApp.connectWith(fakeAgent, async (ctx) => {
      const init = await ctx.request("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: true, writeTextFile: true } }
      });
      expect(init.protocolVersion).toBe(PROTOCOL_VERSION);

      const session = await ctx.request("session/new", { cwd: "/ws", mcpServers: [] });
      expect(session.sessionId).toBe("sess-1");

      const prompt = await ctx.request("session/prompt", {
        sessionId: session.sessionId,
        prompt: [{ type: "text", text: "Edit report.md" }]
      });
      expect(prompt.stopReason).toBe("end_turn");
    });

    expect(permissionSeen).toBe(true);
    expect(writes).toEqual([{ path: "/ws/report.md", content: "# Hello\nEdited!" }]);
    expect(events).toEqual([
      { type: "text", sessionId: "sess-1", turnId: "turn-1", text: "Done updating report.md." }
    ]);
  });
});
