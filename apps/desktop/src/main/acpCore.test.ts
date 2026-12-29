import path from "node:path";
import { agent, PROTOCOL_VERSION } from "@agentclientprotocol/sdk";
import { describe, expect, it } from "vitest";
import type { AcpHostEvent } from "@mdword/shared";
import {
  buildAcpSearchDirs,
  createAcpClientApp,
  createStderrTail,
  diffWorkspaceFileSnapshots,
  expandTilde,
  extractAcpCommandFromRawInput,
  isAcpAuthRequiredError,
  mapSessionUpdateToEvents,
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

describe("expandTilde", () => {
  it("expands leading tilde paths using homeDir", () => {
    expect(expandTilde("~/.local/bin/my-agent", "/home/alice")).toBe(
      path.join("/home/alice", ".local/bin/my-agent")
    );
    expect(expandTilde("~", "/home/alice")).toBe("/home/alice");
    expect(expandTilde("/usr/bin/agy", "/home/alice")).toBe("/usr/bin/agy");
  });
});

describe("buildAcpSearchDirs", () => {
  it("keeps existing PATH first and appends common POSIX toolchain dirs without duplicates", () => {
    const dirs = buildAcpSearchDirs(
      { PATH: "/custom/bin:/usr/bin" },
      "/home/alice",
      "linux",
      ["/home/alice/.nvm/versions/node/v26/bin"]
    );
    expect(dirs[0]).toBe("/custom/bin");
    expect(dirs[1]).toBe("/usr/bin");
    expect(dirs).toContain("/home/alice/.nvm/versions/node/v26/bin");
    expect(dirs).toContain("/home/alice/.local/state/omarchy/agent-accounts/bin");
    expect(dirs).toContain("/home/alice/.local/bin");
    expect(dirs).toContain("/home/alice/.local/share/mise/shims");
    expect(dirs.filter((d) => d === "/usr/bin")).toHaveLength(1);
  });

  it("includes Windows user bin dirs", () => {
    const dirs = buildAcpSearchDirs(
      { Path: "C:\\Windows\\System32", APPDATA: "C:\\Users\\Alice\\AppData\\Roaming" },
      "C:\\Users\\Alice",
      "win32"
    );
    expect(dirs[0]).toBe("C:\\Windows\\System32");
    expect(dirs).toContain("C:\\Users\\Alice\\AppData\\Roaming\\npm");
    expect(dirs).toContain("C:\\Users\\Alice\\.local\\bin");
  });
});

describe("createStderrTail", () => {
  it("keeps only the most recent stderr text up to maxChars", () => {
    const tail = createStderrTail(10);
    tail.append("abcdef");
    tail.append("12345678");
    expect(tail.read()).toBe("ef12345678");
  });
});

describe("scrubAcpEnv", () => {
  it("strips OpenRouter keys, MDWord vars, and unrelated secrets", () => {
    const env = scrubAcpEnv(
      {
        PATH: "/usr/bin",
        HOME: "/home/alice",
        XDG_CONFIG_HOME: "/home/alice/.config",
        LANG: "en_US.UTF-8",
        LC_ALL: "en_US.UTF-8",
        OPENROUTER_API_KEY: "sk-or-secret",
        MDWORD_TEST: "1",
        AWS_SECRET_ACCESS_KEY: "aws-secret",
        GEMINI_API_KEY: "gem-host-key"
      },
      ["/home/alice/.local/bin", "/usr/bin"],
      "linux"
    );
    expect(env.PATH).toBe("/home/alice/.local/bin:/usr/bin");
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
  it("prefers local binary over npx fallback and respects presets without npx packages", () => {
    expect(resolveAcpPresetCommand("opencode", "/usr/local/bin/opencode", "/usr/bin/npx")).toEqual({
      command: "/usr/local/bin/opencode",
      args: ["acp"],
      viaNpx: false
    });
    expect(resolveAcpPresetCommand("agy", "/usr/bin/agy", "/usr/bin/npx")).toEqual({
      command: "/usr/bin/agy",
      args: ["acp"],
      viaNpx: false
    });
    expect(resolveAcpPresetCommand("agy", null, "/usr/bin/npx")).toBeNull();
    expect(resolveAcpPresetCommand("claude", null, "/usr/bin/npx")).toEqual({
      command: "/usr/bin/npx",
      args: ["-y", "@agentclientprotocol/claude-agent-acp"],
      viaNpx: true
    });
    expect(resolveAcpPresetCommand("codex", null, null)).toBeNull();
    expect(resolveAcpPresetCommand("cursor", "/usr/local/bin/cursor-agent", "/usr/bin/npx")).toEqual({
      command: "/usr/local/bin/cursor-agent",
      args: ["--trust", "acp"],
      viaNpx: false
    });
    expect(resolveAcpPresetCommand("cursor", null, "/usr/bin/npx")).toBeNull();
    expect(resolveAcpPresetCommand("grok", "/usr/local/bin/grok", "/usr/bin/npx")).toEqual({
      command: "/usr/local/bin/grok",
      args: ["agent", "stdio"],
      viaNpx: false
    });
    expect(resolveAcpPresetCommand("grok", null, "/usr/bin/npx")).toEqual({
      command: "/usr/bin/npx",
      args: ["-y", "@xai-official/grok", "agent", "stdio"],
      viaNpx: true
    });
  });
});

describe("normalizeAcpAuthMethods and isAcpAuthRequiredError", () => {
  it("normalizes agent and terminal auth methods", () => {
    expect(
      normalizeAcpAuthMethods([
        { id: "grok.com", name: "Grok", description: "Sign in with Grok" },
        { id: "cli-login", name: "Terminal", args: ["login"] },
        { name: "missing-id" }
      ])
    ).toEqual([
      { id: "grok.com", name: "Grok", description: "Sign in with Grok", type: "agent" },
      { id: "cli-login", name: "Terminal", description: null, type: "terminal" }
    ]);
    expect(normalizeAcpAuthMethods(undefined)).toEqual([]);
  });

  it("detects JSON-RPC -32000 and auth-required messages", () => {
    expect(isAcpAuthRequiredError({ code: -32000, message: "Authentication required" })).toBe(true);
    expect(isAcpAuthRequiredError(new Error("Authentication required"))).toBe(true);
    expect(isAcpAuthRequiredError({ code: -32601, message: "Method not found" })).toBe(false);
    expect(isAcpAuthRequiredError(new Error("ENOENT"))).toBe(false);
  });
});

describe("sanitizeAcpScratchText and sanitizeAcpPermissionLabel", () => {
  const scratch = "/tmp/mdword-acp-xBULI8";

  it("strips temporary scratch directory paths from tool and permission titles", () => {
    expect(sanitizeAcpScratchText("Edit `/tmp/mdword-acp-xBULI8/Untitled-1.md`", scratch)).toBe(
      "Edit `Untitled-1.md`"
    );
    expect(sanitizeAcpScratchText("Edit `/home/alice/notes.md`", null)).toBe(
      "Edit `/home/alice/notes.md`"
    );
  });

  it("cleans up verbose or scratch-leaking permission option labels", () => {
    expect(
      sanitizeAcpPermissionLabel(
        "Yes, allow edits in mdword-acp-xBULI8/ and memory for this session",
        "allow_always",
        scratch
      )
    ).toBe("Allow for this session");
    expect(sanitizeAcpPermissionLabel("Yes", "allow_once", scratch)).toBe("Allow once");
    expect(
      sanitizeAcpPermissionLabel("No, and tell Grok what to do differently", "reject_once", scratch)
    ).toBe("Deny");
  });
});

describe("pickScratchAutoAllowOption", () => {
  const scratch = "/tmp/mdword-acp-xBULI8";
  const options = [
    { optionId: "allow_session", name: "Allow for session", kind: "allow_always" as const },
    { optionId: "allow_once", name: "Allow once", kind: "allow_once" as const },
    { optionId: "deny", name: "Deny", kind: "reject_once" as const }
  ];

  it("auto-selects allow_once for edit/read confined strictly to the scratch directory", () => {
    expect(
      pickScratchAutoAllowOption(
        {
          title: "Edit `/tmp/mdword-acp-xBULI8/Untitled-1.md`",
          kind: "edit",
          locations: [{ path: "/tmp/mdword-acp-xBULI8/Untitled-1.md" }],
          options
        },
        scratch
      )
    ).toBe("allow_once");

    expect(
      pickScratchAutoAllowOption(
        {
          title: "Edit `/tmp/mdword-acp-xBULI8/Untitled-1.md`",
          options
        },
        scratch
      )
    ).toBe("allow_once");
  });

  it("never auto-allows commands, deletes, external paths, or real workspaces", () => {
    expect(
      pickScratchAutoAllowOption(
        { title: "Run rm -rf", kind: "execute", locations: [], options },
        scratch
      )
    ).toBeNull();
    expect(
      pickScratchAutoAllowOption(
        {
          title: "Edit `/etc/passwd`",
          kind: "edit",
          locations: [{ path: "/etc/passwd" }],
          options
        },
        scratch
      )
    ).toBeNull();
    expect(
      pickScratchAutoAllowOption(
        {
          title: "Edit `/home/alice/notes.md`",
          kind: "edit",
          locations: [{ path: "/home/alice/notes.md" }],
          options
        },
        null
      )
    ).toBeNull();
  });
});

describe("extractAcpCommandFromRawInput", () => {
  it("extracts exact string commands from command or cmd fields only", () => {
    expect(extractAcpCommandFromRawInput({ command: "git status" })).toBe("git status");
    expect(extractAcpCommandFromRawInput({ cmd: "  ls -la  " })).toBe("ls -la");
    expect(extractAcpCommandFromRawInput({ command: ["git", "status"] })).toBeNull();
    expect(extractAcpCommandFromRawInput({ command: "a\0b" })).toBeNull();
    expect(extractAcpCommandFromRawInput({ command: "" })).toBeNull();
    expect(extractAcpCommandFromRawInput("git status")).toBeNull();
    expect(extractAcpCommandFromRawInput(null)).toBeNull();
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
        sessionUpdate: "tool_call_update",
        toolCallId: "tc1",
        status: "completed"
      })
    ).toEqual([
      {
        type: "tool",
        sessionId: "s1",
        turnId: "t1",
        toolCallId: "tc1",
        status: "ok"
      }
    ]);

    expect(
      mapSessionUpdateToEvents("s1", "t1", {
        sessionUpdate: "tool_call",
        toolCallId: "tc2",
        title: "Tool call",
        kind: "execute",
        status: "in_progress",
        rawInput: { command: "git status" }
      })
    ).toEqual([
      {
        type: "tool",
        sessionId: "s1",
        turnId: "t1",
        toolCallId: "tc2",
        title: "Run git status",
        kind: "execute",
        status: "running"
      }
    ]);

    expect(
      mapSessionUpdateToEvents("s1", "t1", {
        sessionUpdate: "tool_call_update",
        toolCallId: "tc3",
        title: "Read file",
        kind: "read",
        status: "failed",
        locations: [{ path: "notes/draft.md", line: 14 }],
        rawOutput: { error: "ENOENT: no such file" }
      })
    ).toEqual([
      {
        type: "tool",
        sessionId: "s1",
        turnId: "t1",
        toolCallId: "tc3",
        title: "Read file",
        kind: "read",
        status: "error",
        detail: "notes/draft.md:14 · ENOENT: no such file"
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

    expect(
      mapSessionUpdateToEvents("s1", "t1", {
        sessionUpdate: "current_mode_update",
        currentModeId: "plan"
      })
    ).toEqual([{ type: "mode", sessionId: "s1", turnId: "t1", currentModeId: "plan" }]);

    expect(
      mapSessionUpdateToEvents("s1", "t1", {
        sessionUpdate: "config_option_update",
        configOptions: [
          {
            id: "thought_level",
            name: "Reasoning",
            category: "thought_level",
            type: "select",
            currentValue: "medium",
            options: [
              { value: "low", name: "Low" },
              { value: "medium", name: "Medium" },
              { value: "high", name: "High" }
            ]
          }
        ]
      })
    ).toEqual([
      {
        type: "config",
        sessionId: "s1",
        turnId: "t1",
        configOptions: [
          {
            id: "thought_level",
            name: "Reasoning",
            description: null,
            category: "thought_level",
            type: "select",
            currentValue: "medium",
            options: [
              { value: "low", name: "Low", description: null },
              { value: "medium", name: "Medium", description: null },
              { value: "high", name: "High", description: null }
            ]
          }
        ]
      }
    ]);
  });
});

describe("normalizeAcpConfigOptions / normalizeAcpModes", () => {
  it("flattens grouped select options and preserves booleans", () => {
    const out = normalizeAcpConfigOptions([
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: "pro",
        options: [
          {
            group: "g1",
            name: "Fast",
            options: [{ value: "flash", name: "Flash" }]
          },
          {
            group: "g2",
            name: "Deep",
            options: [{ value: "pro", name: "Pro", description: "Best quality" }]
          }
        ]
      },
      {
        id: "fast_mode",
        name: "Fast mode",
        type: "boolean",
        currentValue: true
      }
    ]);
    expect(out).toEqual([
      {
        id: "model",
        name: "Model",
        description: null,
        category: "model",
        type: "select",
        currentValue: "pro",
        options: [
          { value: "flash", name: "Fast · Flash", description: null },
          { value: "pro", name: "Deep · Pro", description: "Best quality" }
        ]
      },
      {
        id: "fast_mode",
        name: "Fast mode",
        description: null,
        category: null,
        type: "boolean",
        currentValue: true
      }
    ]);
  });

  it("normalizes legacy modes and ignores empty lists", () => {
    expect(
      normalizeAcpModes({
        currentModeId: "edit",
        availableModes: [
          { id: "edit", name: "Edit" },
          { id: "plan", name: "Plan", description: "Read only" }
        ]
      })
    ).toEqual({
      currentModeId: "edit",
      availableModes: [
        { id: "edit", name: "Edit", description: null },
        { id: "plan", name: "Plan", description: "Read only" }
      ]
    });
    expect(normalizeAcpModes({ currentModeId: "edit", availableModes: [] })).toBeNull();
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

describe("diffWorkspaceFileSnapshots", () => {
  it("detects modified and created files while skipping RPC-written paths", () => {
    const before = new Map<string, string>([
      ["a.md", "# A\n"],
      ["rpc.md", "# Old\n"],
      ["same.md", "# Same\n"]
    ]);
    const after = new Map<string, string>([
      ["a.md", "# A updated\n"],
      ["rpc.md", "# RPC updated\n"],
      ["same.md", "# Same\n"],
      ["new.md", "# New\n"]
    ]);
    const rpcWritten = new Set<string>(["rpc.md"]);

    expect(diffWorkspaceFileSnapshots(before, after, rpcWritten)).toEqual([
      { kind: "modified", rel: "a.md", before: "# A\n", after: "# A updated\n" },
      { kind: "created", rel: "new.md", after: "# New\n" }
    ]);
  });

  it("omits created files when includeCreated is false (capped snapshot)", () => {
    const before = new Map<string, string>([["a.md", "# A\n"]]);
    const after = new Map<string, string>([
      ["a.md", "# A updated\n"],
      ["unseen.md", "# Pre-existing\n"]
    ]);
    expect(diffWorkspaceFileSnapshots(before, after, new Set(), { includeCreated: false })).toEqual([
      { kind: "modified", rel: "a.md", before: "# A\n", after: "# A updated\n" }
    ]);
  });
});
