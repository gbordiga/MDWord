import { describe, expect, it } from "vitest";
import { acpAgentLabel, buildAcpWriteProposal, parseCustomAcpArgs, sliceAcpLines } from "./acpBridge";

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

describe("parseCustomAcpArgs", () => {
  it("handles spaces, quotes, and escapes", () => {
    expect(parseCustomAcpArgs(`--acp --name "My Agent" '--flag'`)).toEqual([
      "--acp",
      "--name",
      "My Agent",
      "--flag"
    ]);
    expect(parseCustomAcpArgs("")).toEqual([]);
  });
});

describe("acpAgentLabel", () => {
  it("uses preset labels and custom executable basenames", () => {
    expect(acpAgentLabel("claude", "", "Custom")).toBe("Claude Code");
    expect(acpAgentLabel("gemini", "", "Custom")).toBe("Gemini CLI");
    expect(acpAgentLabel("custom", "/usr/local/bin/my-agent", "Custom")).toBe("my-agent");
    expect(acpAgentLabel("custom", "   ", "Custom")).toBe("Custom");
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
    const proposal = buildAcpWriteProposal(
      "e2",
      "notes.md",
      "line 1\nold 2\nline 3",
      "line 1\nnew 2\nline 3"
    );
    expect(proposal?.edits).toEqual([{ line: 2, oldText: "old 2", newText: "new 2" }]);
  });
});
