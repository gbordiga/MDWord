import { describe, expect, it } from "vitest";
import { changeHunks, changedAfterLines, diffWords, revertChangeHunk } from "./changeHunks";

describe("changeHunks", () => {
  it("returns nothing when the document matches the baseline", () => {
    expect(changeHunks("a\nb\n", "a\nb\n")).toEqual([]);
  });

  it("groups a replacement and a neighbouring insertion into one hunk", () => {
    const hunks = changeHunks("one\ntwo\nthree\n", "one\nTWO\nextra\nthree\n");
    expect(hunks).toHaveLength(1);
    expect(hunks[0]).toMatchObject({
      kind: "modify",
      afterLine: 1,
      afterLineCount: 2,
      added: 2,
      removed: 1,
      beforeText: "two",
      afterText: "TWO\nextra"
    });
  });

  it("keeps a pure deletion as a zero-height hunk", () => {
    const hunks = changeHunks("one\ntwo\nthree\n", "one\nthree\n");
    expect(hunks).toHaveLength(1);
    expect(hunks[0]).toMatchObject({
      kind: "delete",
      afterLine: 1,
      afterLineCount: 0,
      beforeText: "two",
      removed: 1,
      added: 0
    });
  });

  it("marks a pure insertion", () => {
    const hunks = changeHunks("one\nthree\n", "one\ntwo\nthree\n");
    expect(hunks[0]).toMatchObject({ kind: "add", afterLine: 1, afterLineCount: 1, added: 1 });
  });
});

describe("revertChangeHunk", () => {
  it("restores only the selected hunk", () => {
    const before = "one\ntwo\nthree\nfour\n";
    const after = "one\nTWO\nthree\nFOUR\n";
    const hunks = changeHunks(before, after);
    expect(hunks).toHaveLength(2);
    expect(revertChangeHunk(after, hunks[0]!)).toBe("one\ntwo\nthree\nFOUR\n");
  });

  it("puts a deleted line back and removes an inserted line", () => {
    const deleted = changeHunks("one\ntwo\nthree\n", "one\nthree\n")[0]!;
    expect(revertChangeHunk("one\nthree\n", deleted)).toBe("one\ntwo\nthree\n");
    const added = changeHunks("one\nthree\n", "one\ntwo\nthree\n")[0]!;
    expect(revertChangeHunk("one\ntwo\nthree\n", added)).toBe("one\nthree\n");
  });
});

describe("diffWords", () => {
  it("highlights the changed word inside a line", () => {
    expect(diffWords("the quick fox", "the slow fox")).toEqual([
      { kind: "equal", text: "the " },
      { kind: "remove", text: "quick" },
      { kind: "add", text: "slow" },
      { kind: "equal", text: " fox" }
    ]);
  });
});

describe("changedAfterLines", () => {
  it("lists the current lines touched by the edit", () => {
    expect([...changedAfterLines("a\nb\nc", "a\nB\nc")]).toEqual([1]);
  });
});
