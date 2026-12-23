import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("compact title-bar container", () => {
  it("queries the usable drag width rather than the full title bar", () => {
    const css = readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css).toMatch(/\.md-titlebar-drag \{[^}]*container-type: inline-size;/);
    expect(css).toContain("container-name: md-titlebar-drag;");
    expect(css).toMatch(/@container md-titlebar-drag \(max-width: 27rem\)/);
    expect(css).toMatch(/@container md-titlebar-drag \(max-width: 22rem\)/);
    expect(css).not.toMatch(/\.md-titlebar \{[^}]*container-type: inline-size;/);
  });
});
