import {
  changedAfterLines,
  changeHunks,
  hunkTouchesLines,
  type ChangeHunk
} from "@mdword/shared";

/** Hit area for a change bar. The painted stroke sits inside this, clear of the scrollbar. */
export const CHANGE_BAR_HIT = 16;
export const CHANGE_BAR_STROKE = 6;
export const CHANGE_BAR_GAP = 8;
export const CHANGE_MARK = 8;
/** Room beside the page for the bar, the overview marks, and a gap before the scrollbar. */
export const CHANGE_GUTTER = CHANGE_BAR_GAP + CHANGE_BAR_HIT + 6 + CHANGE_MARK + 6;

const STORAGE_KEY = "mdword-show-change-bars";

const assistantBaselines = new Map<string, string>();

export function readShowChangeBars(): boolean {
  if (typeof localStorage === "undefined") return true;
  try {
    return localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

export function writeShowChangeBars(show: boolean): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, show ? "1" : "0");
  } catch {
    /* private mode can refuse storage */
  }
}

/**
 * Baseline for the margin bars. Today this is the last saved text, which works
 * for new files, the web app, and the desktop app. A later baseline can swap
 * this for a desktop Git HEAD or a manual snapshot without changing the bars.
 */
export function changeBaseline(lastSavedContent: string): string {
  return lastSavedContent;
}

export function noteAssistantBaseline(tabId: string, before: string): void {
  assistantBaselines.set(tabId, before);
}

export function clearAssistantBaseline(tabId: string): void {
  assistantBaselines.delete(tabId);
}

export function assistantBaseline(tabId: string): string | null {
  return assistantBaselines.get(tabId) ?? null;
}

export function documentChangeHunks(baseline: string, source: string): ChangeHunk[] {
  return changeHunks(changeBaseline(baseline), source);
}

export function assistantHunkIds(tabId: string, source: string, hunks: ChangeHunk[]): Set<string> {
  const before = assistantBaselines.get(tabId);
  if (before == null) return new Set();
  const lines = changedAfterLines(before, source);
  return new Set(hunks.filter((hunk) => hunkTouchesLines(hunk, lines)).map((hunk) => hunk.id));
}

export function newlineCount(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") count += 1;
  return count;
}

/** Body line index for a source line, or null when the line is still in frontmatter. */
export function bodyLineForSourceLine(head: string, sourceLine: number): number | null {
  const bodyStart = newlineCount(head);
  if (sourceLine < bodyStart) return null;
  return sourceLine - bodyStart;
}

export function blockLineRange(
  body: string,
  span: { start: number; end: number }
): { start: number; end: number } {
  const start = newlineCount(body.slice(0, span.start));
  const endOffset = Math.max(span.start, span.end - (span.end > span.start && body[span.end - 1] === "\n" ? 1 : 0));
  const end = newlineCount(body.slice(0, endOffset));
  return { start, end: Math.max(start, end) };
}

export type HunkAnchor =
  | { kind: "frontmatter" }
  | { kind: "blocks"; start: number; end: number }
  | { kind: "between"; block: number };

/**
 * Map a source hunk onto visual blocks. A deletion has no block of its own, so
 * it anchors between the blocks that surrounded the removed lines.
 */
export function anchorHunk(
  head: string,
  body: string,
  spans: { start: number; end: number }[],
  hunk: ChangeHunk
): HunkAnchor {
  const first = bodyLineForSourceLine(head, hunk.afterLine);
  if (first == null && hunk.afterLineCount === 0) return { kind: "frontmatter" };
  if (first == null) {
    const lastSourceLine = hunk.afterLine + Math.max(0, hunk.afterLineCount - 1);
    if (bodyLineForSourceLine(head, lastSourceLine) == null) return { kind: "frontmatter" };
  }

  const ranges = spans.map((span) => blockLineRange(body, span));
  if (hunk.afterLineCount === 0) {
    const line = first ?? 0;
    const next = ranges.findIndex((range) => range.start >= line);
    if (next >= 0) return { kind: "between", block: next };
    return { kind: "between", block: ranges.length };
  }

  const startLine = first ?? 0;
  const endLine = startLine + hunk.afterLineCount - 1;
  let start = -1;
  let end = -1;
  ranges.forEach((range, index) => {
    if (range.end < startLine || range.start > endLine) return;
    if (start < 0) start = index;
    end = index;
  });
  if (start < 0) {
    const next = ranges.findIndex((range) => range.start > endLine);
    return { kind: "between", block: next >= 0 ? next : ranges.length };
  }
  return { kind: "blocks", start, end };
}

/** Visual nodes that came from a markdown block range. */
export function visualIndexesForBlocks(
  origins: { from: number; to: number }[],
  start: number,
  end: number
): number[] {
  const indexes: number[] = [];
  origins.forEach((origin, visualIndex) => {
    if (origin.to <= origin.from) return;
    if (origin.to <= start || origin.from > end) return;
    indexes.push(visualIndex);
  });
  return indexes;
}

function normalizedBlockText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Match projected blocks to the live editor. Empty paragraphs can stay in the
 * editor after Markdown has folded them away, so the indexes drift apart.
 */
export function alignVisualBlocks(editorTexts: string[], blockTexts: string[]): number[] {
  const indexes: number[] = [];
  let cursor = 0;
  for (const block of blockTexts) {
    const want = normalizedBlockText(block);
    while (
      cursor < editorTexts.length - 1 &&
      normalizedBlockText(editorTexts[cursor] ?? "") !== want &&
      normalizedBlockText(editorTexts[cursor] ?? "") === "" &&
      want !== ""
    ) {
      cursor += 1;
    }
    indexes.push(Math.min(cursor, Math.max(0, editorTexts.length - 1)));
    if (cursor < editorTexts.length) cursor += 1;
  }
  return indexes;
}

/** Keep a change mark inside the visible scroll area. */
export function clipChangeSpan(
  top: number,
  height: number,
  clipTop: number,
  clipBottom: number
): { top: number; height: number } | null {
  const bottom = top + Math.max(height, 0);
  const nextTop = Math.max(top, clipTop);
  const nextBottom = Math.min(bottom, clipBottom);
  if (nextBottom - nextTop < 2) return null;
  return { top: nextTop, height: nextBottom - nextTop };
}

/** Place the change peek vertically inside the clipped scroll overlay. */
export function placeChangePeekY(
  markTop: number,
  clipHeight: number,
  margin = 8,
  minBottomSpace = 180
): { top: number; maxHeight: number } {
  const top = Math.min(Math.max(margin, markTop), Math.max(margin, clipHeight - minBottomSpace));
  const maxHeight = Math.max(0, clipHeight - top - margin);
  return { top, maxHeight };
}

export function displayLineForSourceLine(source: string, display: string, sourceLine: number): number {
  if (source === display) return sourceLine;
  const sourceLines = source.split("\n").length;
  const displayLines = display.split("\n").length;
  if (sourceLines === displayLines) return sourceLine;
  const ratio = sourceLine / Math.max(1, sourceLines - 1);
  return Math.round(ratio * Math.max(0, displayLines - 1));
}
