import type { GenericNode } from "@mdword/shared";

/**
 * Mask single `$` characters that cannot form valid inline math under Pandoc's
 * dollarmath rules (`allow_space: false`, `allow_digits: false`) so currency
 * prose like `**$4.80 million**, ... $520,000` is parsed as plain text instead
 * of swallowing formatting between two dollar signs.
 *
 * Uses a single-character sentinel so all source offsets stay identical for
 * `blockSpansFromAst`. Fenced code blocks, inline code spans, `$$...$$` math,
 * and backslash-escaped `\$` are left untouched.
 */

function pickSentinel(text: string): string {
  for (let code = 0xe000; code <= 0xe0ff; code++) {
    const ch = String.fromCharCode(code);
    if (!text.includes(ch)) return ch;
  }
  return "\uFFFC";
}

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= "0" && ch <= "9";
}

function isWs(ch: string | undefined): boolean {
  return ch !== undefined && /\s/.test(ch);
}

function isEscaped(text: string, pos: number): boolean {
  let backslashes = 0;
  for (let i = pos - 1; i >= 0 && text[i] === "\\"; i--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function findFenceClose(text: string, start: number, markerChar: string, markerLen: number): number {
  let pos = text.indexOf("\n", start);
  if (pos === -1) return text.length;
  pos += 1;
  while (pos < text.length) {
    let lineStart = pos;
    let lineEnd = text.indexOf("\n", pos);
    if (lineEnd === -1) lineEnd = text.length;
    let i = lineStart;
    while (i < lineEnd && i - lineStart < 3 && text[i] === " ") i++;
    let count = 0;
    while (i + count < lineEnd && text[i + count] === markerChar) count++;
    if (count >= markerLen) {
      let tail = i + count;
      while (tail < lineEnd && (text[tail] === " " || text[tail] === "\t" || text[tail] === "\r")) tail++;
      if (tail === lineEnd) return lineEnd;
    }
    pos = lineEnd + 1;
  }
  return text.length;
}

function nextSingleDollar(text: string, from: number): number {
  let pos = from;
  while (pos < text.length) {
    const idx = text.indexOf("$", pos);
    if (idx === -1) return -1;
    // Stop at paragraph breaks (blank line).
    if (/\r?\n[ \t]*\r?\n/.test(text.slice(from, idx))) return -1;
    if (isEscaped(text, idx)) {
      pos = idx + 1;
      continue;
    }
    // Skip `$$` inside the paragraph.
    if (text[idx + 1] === "$") {
      pos = idx + 2;
      continue;
    }
    return idx;
  }
  return -1;
}

export function maskCurrencyDollars(text: string): { display: string; sentinel: string; masked: boolean } {
  if (!text.includes("$")) return { display: text, sentinel: "", masked: false };
  const sentinel = pickSentinel(text);
  const chars = text.split("");
  let masked = false;
  let i = 0;
  let atLineStart = true;

  while (i < text.length) {
    const ch = text[i]!;

    // Track fenced code blocks (``` or ~~~) at line starts.
    if (atLineStart) {
      let lead = i;
      while (lead < text.length && lead - i < 3 && text[lead] === " ") lead++;
      const marker = text[lead];
      if (marker === "`" || marker === "~") {
        let len = 0;
        while (lead + len < text.length && text[lead + len] === marker) len++;
        if (len >= 3) {
          i = findFenceClose(text, lead + len, marker, len);
          atLineStart = false;
          continue;
        }
      }
      if (marker === "$" && text[lead + 1] === "$") {
        // Display math block `$$...$$`: leave completely untouched.
        const close = text.indexOf("$$", lead + 2);
        if (close !== -1) {
          i = close + 2;
          atLineStart = false;
          continue;
        }
      }
    }

    if (ch === "\n") {
      atLineStart = true;
      i++;
      continue;
    }
    if (ch !== " " && ch !== "\t") {
      atLineStart = false;
    }

    // Skip inline code spans (`...`).
    if (ch === "`" && !isEscaped(text, i)) {
      let ticks = 0;
      while (i + ticks < text.length && text[i + ticks] === "`") ticks++;
      const closer = "`".repeat(ticks);
      let scan = i + ticks;
      let found = -1;
      while (scan < text.length) {
        const hit = text.indexOf(closer, scan);
        if (hit === -1) break;
        // Ensure exact backtick run length.
        if (text[hit - 1] !== "`" && text[hit + ticks] !== "`") {
          found = hit;
          break;
        }
        scan = hit + 1;
      }
      if (found !== -1) {
        i = found + ticks;
        continue;
      }
      i += ticks;
      continue;
    }

    // Leave inline `$$...$$` untouched.
    if (ch === "$" && !isEscaped(text, i) && text[i + 1] === "$") {
      const close = text.indexOf("$$", i + 2);
      if (close !== -1) {
        i = close + 2;
        continue;
      }
      i += 2;
      continue;
    }

    if (ch === "$" && !isEscaped(text, i)) {
      const prev = text[i - 1];
      const next = text[i + 1];
      const canOpen = !isDigit(prev) && !isWs(next) && next !== undefined;
      if (!canOpen) {
        chars[i] = sentinel;
        masked = true;
        i++;
        continue;
      }
      const closeIdx = nextSingleDollar(text, i + 1);
      if (closeIdx === -1) {
        chars[i] = sentinel;
        masked = true;
        i++;
        continue;
      }
      const beforeClose = text[closeIdx - 1];
      const afterClose = text[closeIdx + 1];
      const canClose = !isWs(beforeClose) && !isDigit(afterClose) && closeIdx > i + 1;
      if (!canClose) {
        // Mask the opener so markdown-it-dollarmath won't match across currency.
        chars[i] = sentinel;
        masked = true;
        i++;
        continue;
      }
      // Valid inline math `$...$`: keep both delimiters untouched.
      i = closeIdx + 1;
      continue;
    }

    i++;
  }

  return masked ? { display: chars.join(""), sentinel, masked: true } : { display: text, sentinel: "", masked: false };
}

export function restoreCurrencyDollarsInTree(node: GenericNode, sentinel: string): void {
  if (!sentinel) return;
  const walk = (current: GenericNode) => {
    if (typeof current.value === "string" && current.value.includes(sentinel)) {
      current.value = current.value.split(sentinel).join("$");
    }
    current.children?.forEach(walk);
  };
  walk(node);
}
