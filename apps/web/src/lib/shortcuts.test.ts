import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SHORTCUTS, formatShortcut, isShortcutHelpKey, matchShortcut, shortcutSheet, type ShortcutId } from "./shortcuts";

describe("keyboard shortcut sheet", () => {
  it("lists every toolbar shortcut and the help keys", () => {
    const rows = shortcutSheet(false);
    for (const id of Object.keys(SHORTCUTS) as ShortcutId[]) {
      expect(rows.some((row) => row.keys.at(-1) === SHORTCUTS[id].key && row.keys[0] === "Ctrl")).toBe(true);
    }
    expect(rows.some((row) => row.label === "Bold" && formatShortcut(row.keys) === "Ctrl+B")).toBe(true);
    expect(rows.some((row) => formatShortcut(row.keys) === "F1")).toBe(true);
    expect(rows.some((row) => formatShortcut(row.keys) === "Ctrl+?")).toBe(true);
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
  });

  it("opens from F1 and Ctrl+?", () => {
    expect(isShortcutHelpKey({ key: "F1", code: "F1", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false })).toBe(true);
    expect(isShortcutHelpKey({ key: "?", code: "Slash", ctrlKey: true, metaKey: false, altKey: false, shiftKey: true })).toBe(true);
    expect(isShortcutHelpKey({ key: "?", code: "Minus", ctrlKey: true, metaKey: false, altKey: false, shiftKey: true })).toBe(true);
    expect(isShortcutHelpKey({ key: "/", code: "Slash", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe(true);
    expect(isShortcutHelpKey({ key: "/", code: "Digit7", ctrlKey: true, metaKey: false, altKey: false, shiftKey: true })).toBe(false);
    expect(
      matchShortcut({
        key: "/",
        code: "Digit7",
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: true
      } as KeyboardEvent)
    ).toBe("orderedList");
    expect(isShortcutHelpKey({ key: "-", code: "Minus", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe(false);
    // Italian and German layouts type "-" on the physical Slash key.
    expect(isShortcutHelpKey({ key: "-", code: "Slash", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe(false);
    expect(isShortcutHelpKey({ key: "_", code: "Slash", ctrlKey: true, metaKey: false, altKey: false, shiftKey: true })).toBe(false);
    expect(isShortcutHelpKey({ key: "b", code: "KeyB", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe(false);
  });

  it("matches the README shortcut table", () => {
    const readme = readFileSync(path.resolve(__dirname, "../../../../README.md"), "utf8");
    expect(readme).toContain("## Keyboard shortcuts");
    expect(readme).toContain("F1");
    expect(readme).toContain("Ctrl+?");
    for (const row of shortcutSheet(false)) {
      expect(readme).toContain(`| ${row.label} | ${formatShortcut(row.keys)} |`);
    }
  });
});
