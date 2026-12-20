import { diffLines } from "./lineDiff";

export type ChangeHunkKind = "add" | "modify" | "delete";

/** One contiguous unsaved edit, measured in lines of the current document. */
export interface ChangeHunk {
  id: string;
  kind: ChangeHunkKind;
  /** 0-based line in the current document. A pure deletion sits on this line. */
  afterLine: number;
  /** Lines in the current document covered by the hunk. Zero for a pure deletion. */
  afterLineCount: number;
  beforeLine: number;
  beforeLineCount: number;
  beforeText: string;
  afterText: string;
  added: number;
  removed: number;
}

export type WordChangeKind = "equal" | "add" | "remove";

export interface WordChange {
  kind: WordChangeKind;
  text: string;
}

function lineCount(text: string): number {
  return text.length === 0 ? 0 : text.split("\n").length;
}

/**
 * Group a line diff into hunks. Added, removed, and replaced lines that touch
 * each other become one bar instead of a stack of single-line marks.
 */
export function changeHunks(before: string, after: string): ChangeHunk[] {
  if (before === after) return [];
  const changes = diffLines(before, after);
  const hunks: ChangeHunk[] = [];
  let beforeLine = 0;
  let afterLine = 0;
  let open: {
    beforeLine: number;
    afterLine: number;
    before: string[];
    after: string[];
  } | null = null;

  const flush = () => {
    if (!open) return;
    const added = open.after.length;
    const removed = open.before.length;
    const kind: ChangeHunkKind = added > 0 && removed > 0 ? "modify" : added > 0 ? "add" : "delete";
    const beforeText = open.before.join("\n");
    const afterText = open.after.join("\n");
    hunks.push({
      id: `${kind}:${open.beforeLine}:${open.afterLine}:${added}:${removed}`,
      kind,
      afterLine: open.afterLine,
      afterLineCount: added,
      beforeLine: open.beforeLine,
      beforeLineCount: removed,
      beforeText,
      afterText,
      added,
      removed
    });
    open = null;
  };

  for (const change of changes) {
    if (change.kind === "equal") {
      flush();
      beforeLine += 1;
      afterLine += 1;
      continue;
    }
    if (!open) {
      open = { beforeLine, afterLine, before: [], after: [] };
    }
    if (change.kind === "remove") {
      open.before.push(change.text);
      beforeLine += 1;
    } else {
      open.after.push(change.text);
      afterLine += 1;
    }
  }
  flush();
  return hunks;
}

/** Put one hunk back to the baseline text. Other hunks stay as they are. */
export function revertChangeHunk(current: string, hunk: ChangeHunk): string {
  const lines = current.split("\n");
  const start = Math.max(0, Math.min(hunk.afterLine, lines.length));
  const count = Math.max(0, Math.min(hunk.afterLineCount, lines.length - start));
  const replacement = hunk.beforeLineCount === 0 ? [] : hunk.beforeText.split("\n");
  lines.splice(start, count, ...replacement);
  return lines.join("\n");
}

function wordTokens(text: string): string[] {
  return text.match(/\s+|\S+/g) ?? [];
}

function lcsWords(a: string[], b: string[]): WordChange[] {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array.from({ length: m + 1 }, () => 0));
  for (let i = 1; i <= n; i++) {
    const prev = dp[i - 1]!;
    const row = dp[i]!;
    for (let j = 1; j <= m; j++) {
      row[j] = a[i - 1] === b[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, row[j - 1]!);
    }
  }
  const out: WordChange[] = [];
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      out.push({ kind: "equal", text: a[i - 1]! });
      i -= 1;
      j -= 1;
    } else if (dp[i - 1]![j]! >= dp[i]![j - 1]!) {
      out.push({ kind: "remove", text: a[i - 1]! });
      i -= 1;
    } else {
      out.push({ kind: "add", text: b[j - 1]! });
      j -= 1;
    }
  }
  while (i > 0) {
    out.push({ kind: "remove", text: a[i - 1]! });
    i -= 1;
  }
  while (j > 0) {
    out.push({ kind: "add", text: b[j - 1]! });
    j -= 1;
  }
  return out.reverse();
}

/** Word diff for the change peek. Whitespace stays attached so the preview reads as text. */
export function diffWords(before: string, after: string): WordChange[] {
  if (before === after) return before ? [{ kind: "equal", text: before }] : [];
  const a = wordTokens(before);
  const b = wordTokens(after);
  if (a.length * b.length > 40_000) {
    const out: WordChange[] = [];
    if (before) out.push({ kind: "remove", text: before });
    if (after) out.push({ kind: "add", text: after });
    return out;
  }
  return normalizeWordDiff(lcsWords(a, b));
}

function normalizeWordDiff(changes: WordChange[]): WordChange[] {
  const out: WordChange[] = [];
  let index = 0;
  const push = (kind: WordChangeKind, text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  while (index < changes.length) {
    if (changes[index]!.kind === "equal") {
      push("equal", changes[index]!.text);
      index += 1;
      continue;
    }
    let removed = "";
    let added = "";
    while (index < changes.length && changes[index]!.kind !== "equal") {
      if (changes[index]!.kind === "remove") removed += changes[index]!.text;
      else added += changes[index]!.text;
      index += 1;
    }
    push("remove", removed);
    push("add", added);
  }
  return out;
}

export function hunkTouchesLines(hunk: ChangeHunk, lines: ReadonlySet<number>): boolean {
  if (hunk.afterLineCount === 0) return lines.has(hunk.afterLine) || lines.has(Math.max(0, hunk.afterLine - 1));
  for (let line = hunk.afterLine; line < hunk.afterLine + hunk.afterLineCount; line++) {
    if (lines.has(line)) return true;
  }
  return false;
}

export function changedAfterLines(before: string, after: string): Set<number> {
  const lines = new Set<number>();
  for (const hunk of changeHunks(before, after)) {
    if (hunk.afterLineCount === 0) {
      lines.add(hunk.afterLine);
      continue;
    }
    for (let line = hunk.afterLine; line < hunk.afterLine + hunk.afterLineCount; line++) lines.add(line);
  }
  return lines;
}

export function sourceLineCount(source: string): number {
  return Math.max(1, lineCount(source) || source.split("\n").length);
}
