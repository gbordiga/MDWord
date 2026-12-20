import { describe, expect, it } from "vitest";
import { changeHunks } from "@mdword/shared";
import { anchorHunk, bodyLineForSourceLine, changeBaseline, clipChangeSpan } from "./changeBars";

describe("changeBaseline", () => {
  it("uses the last saved text", () => {
    expect(changeBaseline("saved\n")).toBe("saved\n");
  });
});

describe("clipChangeSpan", () => {
  it("keeps a mark that is already inside the scroll area", () => {
    expect(clipChangeSpan(40, 20, 10, 200)).toEqual({ top: 40, height: 20 });
  });

  it("cuts a mark that runs past the visible edges", () => {
    expect(clipChangeSpan(-30, 80, 0, 100)).toEqual({ top: 0, height: 50 });
    expect(clipChangeSpan(80, 40, 0, 100)).toEqual({ top: 80, height: 20 });
  });

  it("drops a mark that is fully outside the scroll area", () => {
    expect(clipChangeSpan(-40, 20, 0, 100)).toBeNull();
    expect(clipChangeSpan(120, 16, 0, 100)).toBeNull();
  });
});

describe("anchorHunk", () => {
  const head = "---\ntitle: Doc\n---\n";
  const body = "# Title\n\nHello\n\nWorld\n";
  const spans = [
    { start: 0, end: 8 },
    { start: 9, end: 15 },
    { start: 16, end: 22 }
  ];

  it("keeps a frontmatter edit on the frontmatter", () => {
    const hunk = changeHunks(`${head}${body}`, `---\ntitle: Note\n---\n${body}`)[0]!;
    expect(anchorHunk(head, body, spans, hunk)).toEqual({ kind: "frontmatter" });
  });

  it("maps a body edit to the overlapping block", () => {
    const nextBody = "# Title\n\nHello there\n\nWorld\n";
    const hunk = changeHunks(`${head}${body}`, `${head}${nextBody}`)[0]!;
    expect(bodyLineForSourceLine(head, hunk.afterLine)).toBe(2);
    expect(anchorHunk(head, nextBody, [
      { start: 0, end: 8 },
      { start: 9, end: 21 },
      { start: 22, end: 28 }
    ], hunk)).toEqual({ kind: "blocks", start: 1, end: 1 });
  });

  it("anchors a deletion between the surrounding blocks", () => {
    const nextBody = "# Title\n\nWorld\n";
    const hunk = changeHunks(`${head}${body}`, `${head}${nextBody}`)[0]!;
    expect(hunk.kind).toBe("delete");
    const anchor = anchorHunk(head, nextBody, [
      { start: 0, end: 8 },
      { start: 9, end: 15 }
    ], hunk);
    expect(anchor.kind).toBe("between");
  });
});
