import { describe, expect, it } from "vitest";
import {
  acpAgentLabel,
  acpAgentPrefKey,
  buildAcpTurnPrompt,
  buildAcpWriteProposal,
  evaluateAcpExecutePermission,
  groupAcpConfigOptions,
  sliceAcpLines
} from "./acpBridge";

describe("sliceAcpLines", () => {
  const sample = "one\ntwo\nthree\nfour";

  it("returns the full text when no bounds are given", () => {
    expect(sliceAcpLines(sample)).toBe(sample);
  });

  it("slices by 1-based line and limit", () => {
    expect(sliceAcpLines(sample, 2, 2)).toBe("two\nthree");
    expect(sliceAcpLines(sample, 3)).toBe("three\nfour");
  });
});

describe("acpAgentLabel", () => {
  it("returns preset labels", () => {
    expect(acpAgentLabel("claude")).toBe("Claude Code");
    expect(acpAgentLabel("codex")).toBe("Codex");
    expect(acpAgentLabel("agy")).toBe("Antigravity");
    expect(acpAgentLabel("cursor")).toBe("Cursor");
    expect(acpAgentLabel("grok")).toBe("Grok Build");
    expect(acpAgentLabel("opencode")).toBe("OpenCode");
  });
});

describe("buildAcpWriteProposal", () => {
  it("builds a create proposal when the file does not exist", () => {
    expect(buildAcpWriteProposal("e1", "notes.md", null, "# Hi\n")).toEqual({
      id: "e1",
      path: "notes.md",
      before: "",
      after: "# Hi\n",
      create: true,
      edits: [{ line: 1, oldText: "", newText: "# Hi\n" }]
    });
  });

  it("returns null when content is unchanged", () => {
    expect(buildAcpWriteProposal("e1", "notes.md", "# Same", "# Same")).toBeNull();
  });

  it("computes the minimal changed line hunk", () => {
    expect(buildAcpWriteProposal("e2", "notes.md", "line 1\nold 2\nline 3", "line 1\nnew 2\nline 3")?.edits).toEqual([
      { line: 2, oldText: "old 2", newText: "new 2" }
    ]);
  });
  it("anchors pure insertions inside non-empty files with one neighboring line", () => {
    const proposal = buildAcpWriteProposal("e3", "notes.md", "line 1\nline 2", "line 1\nline 2\nline 3");
    expect(proposal?.edits).toEqual([{ line: 2, oldText: "line 2", newText: "line 2\nline 3" }]);
  });
});

describe("buildAcpTurnPrompt", () => {
  it("includes open unsaved tab name, empty content hint, and standard file tool instructions", () => {
    const prompt = buildAcpTurnPrompt("Insert the poem", {
      openFile: "Untitled-1.md",
      unsaved: true,
      openTabs: ["Untitled-1.md"],
      workspaceRoot: null,
      openContent: ""
    });
    expect(prompt).toContain("Open document: Untitled-1.md (active tab, unsaved)");
    expect(prompt).toContain("Open tabs: Untitled-1.md");
    expect(prompt).toContain("standard file reading, editing, or writing tool");
    expect(prompt).toContain("(empty document)");
    expect(prompt.endsWith("Insert the poem")).toBe(true);
  });

  it("omits huge inline buffers and instructs the agent to read the file", () => {
    const prompt = buildAcpTurnPrompt("Summarize", {
      openFile: "docs/long.md",
      workspaceRoot: "/ws",
      openContent: "a".repeat(9000)
    });
    expect(prompt).toContain("9000 characters");
    expect(prompt).toContain("read it with your file reading tool");
    expect(prompt).not.toContain("a".repeat(100));
  });
});

describe("acpAgentPrefKey and groupAcpConfigOptions", () => {
  it("generates stable preference keys per preset", () => {
    expect(acpAgentPrefKey("agy")).toBe("agy");
    expect(acpAgentPrefKey("codex")).toBe("codex");
  });

  it("buckets model, reasoning, mode, and extra options", () => {
    const grouped = groupAcpConfigOptions([
      { id: "model", name: "Model", category: "model", type: "select", currentValue: "m1", options: [] },
      { id: "effort", name: "Reasoning", category: "thought_level", type: "select", currentValue: "high", options: [] },
      { id: "mode", name: "Mode", category: "mode", type: "select", currentValue: "ask", options: [] },
      { id: "compact", name: "Compact", type: "boolean", currentValue: false }
    ]);
    expect(grouped.model?.id).toBe("model");
    expect(grouped.reasoning?.id).toBe("effort");
    expect(grouped.mode?.id).toBe("mode");
    expect(grouped.extra.map((o) => o.id)).toEqual(["compact"]);
  });
});

describe("evaluateAcpExecutePermission", () => {
  const options = [
    { optionId: "allow_session", name: "Allow for session", kind: "allow_always" as const },
    { optionId: "allow_once", name: "Allow once", kind: "allow_once" as const },
    { optionId: "deny", name: "Deny", kind: "reject_once" as const }
  ];
  const allowCheck = () => ({ auto: true as const });
  const denyCheck = () => ({ auto: false as const, reason: "redirection" });

  it("always asks when no project folder is open", () => {
    expect(
      evaluateAcpExecutePermission({
        hasWorkspaceRoot: false,
        mode: "off",
        command: "ls",
        shell: "bash",
        options,
        check: allowCheck
      })
    ).toEqual({ action: "ask" });
  });

  it("denies immediately when mode is off inside a workspace", () => {
    expect(
      evaluateAcpExecutePermission({
        hasWorkspaceRoot: true,
        mode: "off",
        command: "ls",
        shell: "bash",
        options,
        check: allowCheck
      })
    ).toEqual({ action: "deny", optionId: "deny" });
  });

  it("selects only allow_once when mode is always and policy passes", () => {
    expect(
      evaluateAcpExecutePermission({
        hasWorkspaceRoot: true,
        mode: "always",
        command: "git status",
        shell: "bash",
        options,
        check: allowCheck
      })
    ).toEqual({ action: "allow", optionId: "allow_once", optionName: "Allow once" });
  });

  it("falls back to manual approval when command is missing or blocked by policy", () => {
    expect(
      evaluateAcpExecutePermission({
        hasWorkspaceRoot: true,
        mode: "always",
        command: undefined,
        shell: "bash",
        options,
        check: allowCheck
      })
    ).toEqual({ action: "ask" });
    expect(
      evaluateAcpExecutePermission({
        hasWorkspaceRoot: true,
        mode: "always",
        command: "ls > out.txt",
        shell: "bash",
        options,
        check: denyCheck
      })
    ).toEqual({ action: "ask", reason: "redirection" });
  });
});
