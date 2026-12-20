import { describe, expect, it } from "vitest";
import { changeHunks } from "@mdword/shared";
import {
  alignVisualBlocks,
  anchorHunk,
  bodyLineForSourceLine,
  changeBaseline,
  clipChangeSpan,
  placeChangePeekY,
  visualIndexesForBlocks
} from "./changeBars";

describe("changeBaseline", () => {
  it("uses the last saved text", () => {
    expect(changeBaseline("saved\n")).toBe("saved\n");
  });
});

describe("visual block mapping", () => {
  it("maps a markdown block onto the visual nodes that came from it", () => {
    const origins = [
      { from: 0, to: 1 },
      { from: 1, to: 3 },
      { from: 3, to: 4 }
    ];
    expect(visualIndexesForBlocks(origins, 1, 2)).toEqual([1]);
    expect(visualIndexesForBlocks(origins, 0, 0)).toEqual([0]);
  });

  it("skips empty editor paragraphs that Markdown folded away", () => {
    expect(
      alignVisualBlocks(
        [
          { emptyParagraph: false },
          { emptyParagraph: true },
          { emptyParagraph: true },
          { emptyParagraph: false }
        ],
        [{ emptyParagraph: false }, { emptyParagraph: false }]
      )
    ).toEqual([0, 3]);
  });

  it("keeps empty-text non-paragraph blocks like images and rules aligned across blank paragraphs", () => {
    expect(
      alignVisualBlocks(
        [
          { emptyParagraph: false },
          { emptyParagraph: true },
          { emptyParagraph: false },
          { emptyParagraph: true },
          { emptyParagraph: false }
        ],
        [
          { emptyParagraph: false },
          { emptyParagraph: false },
          { emptyParagraph: false }
        ]
      )
    ).toEqual([0, 2, 4]);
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

describe("placeChangePeekY", () => {
  it("sizes maxHeight to the remaining space below top", () => {
    expect(placeChangePeekY(100, 600)).toEqual({ top: 100, maxHeight: 492 });
  });

  it("clamps top near the bottom and keeps the peek inside the overlay", () => {
    const placed = placeChangePeekY(540, 600);
    expect(placed).toEqual({ top: 420, maxHeight: 172 });
    expect(placed.top + placed.maxHeight).toBeLessThanOrEqual(600 - 8);
  });

  it("keeps the peek inside short viewports without a 160px overflow floor", () => {
    const placed = placeChangePeekY(60, 140);
    expect(placed).toEqual({ top: 8, maxHeight: 124 });
    expect(placed.top + placed.maxHeight).toBeLessThanOrEqual(140 - 8);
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
