import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./parse";

function walk(node: { type?: string; value?: unknown; children?: unknown[] }, visit: (n: { type?: string; value?: unknown }) => void) {
  visit(node);
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      walk(child as { type?: string; value?: unknown; children?: unknown[] }, visit);
    }
  }
}

describe("currency dollar signs vs inline math", () => {
  it("keeps bold currency prose as text instead of inline math", () => {
    const md =
      "Northline expects to close 2026 with **$4.80 million in revenue**, up 20% from 2025. Existing clients accounted for $520,000 of the $800,000 increase as more teams kept the studio on after launch.";
    const { ast } = parseMarkdown(md);
    const types: string[] = [];
    const strongTexts: string[] = [];
    walk(ast, (n) => {
      if (n.type) types.push(n.type);
      if (n.type === "strong") {
        const parts: string[] = [];
        walk(n as { children?: unknown[] }, (c) => {
          if (c.type === "text" && typeof c.value === "string") parts.push(c.value);
        });
        strongTexts.push(parts.join(""));
      }
    });
    expect(types).not.toContain("inlineMath");
    expect(strongTexts).toEqual(["$4.80 million in revenue"]);
  });

  it("still parses real inline math and currency in the same paragraph", () => {
    const md = "Tickets cost $10 and $20, with growth $g = 1.2$ today.";
    const { ast } = parseMarkdown(md);
    const maths: string[] = [];
    const texts: string[] = [];
    walk(ast, (n) => {
      if (n.type === "inlineMath" && typeof n.value === "string") maths.push(n.value);
      if (n.type === "text" && typeof n.value === "string") texts.push(n.value);
    });
    expect(maths).toEqual(["g = 1.2"]);
    expect(texts.join("")).toContain("$10 and $20");
  });

  it("preserves currency ranges like $10-$20 as literal text", () => {
    const { ast } = parseMarkdown("Budget is $10-$20 per seat.");
    const types: string[] = [];
    const texts: string[] = [];
    walk(ast, (n) => {
      if (n.type) types.push(n.type);
      if (n.type === "text" && typeof n.value === "string") texts.push(n.value);
    });
    expect(types).not.toContain("inlineMath");
    expect(texts.join("")).toBe("Budget is $10-$20 per seat.");
  });

  it("preserves display math and inline code untouched", () => {
    const md = "Code `$a$ and $b$` and math:\n\n$$\nS = \\frac{1}{n} \\sum_{i=1}^n x_i\n$$\n";
    const { ast } = parseMarkdown(md);
    const code: string[] = [];
    const blocks: string[] = [];
    walk(ast, (n) => {
      if (n.type === "inlineCode" && typeof n.value === "string") code.push(n.value);
      if (n.type === "math" && typeof n.value === "string") blocks.push(n.value);
    });
    expect(code).toEqual(["$a$ and $b$"]);
    expect(blocks.length).toBe(1);
    expect(blocks[0]).toContain("\\frac{1}{n}");
  });
});
