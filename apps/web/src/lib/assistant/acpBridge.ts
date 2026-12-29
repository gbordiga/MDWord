import { ACP_PRESET_SPECS, type AcpAgentPreset } from "@mdword/shared";
import type { EditProposal } from "@mdword/agent";

/** Slice a file's text by ACP's 1-based `line` and `limit` parameters. */
export function sliceAcpLines(content: string, line?: number | null, limit?: number | null): string {
  if (line == null && limit == null) return content;
  const lines = content.split("\n");
  const start = line != null && line > 0 ? line - 1 : 0;
  const end = limit != null && limit >= 0 ? start + limit : lines.length;
  return lines.slice(start, end).join("\n");
}

/** Parse user-typed CLI arguments into an array, respecting simple single/double quotes. */
export function parseCustomAcpArgs(raw: string): string[] {
  const out: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaping = false;
  for (const ch of raw) {
    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escaping = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        out.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (current) out.push(current);
  return out;
}

/** Human-readable name for the active ACP preset. */
export function acpAgentLabel(preset: AcpAgentPreset, customCommand: string, customFallback: string): string {
  if (preset === "custom") {
    const trimmed = customCommand.trim();
    return trimmed ? trimmed.split(/[/\\]/).pop() || customFallback : customFallback;
  }
  return ACP_PRESET_SPECS.find((s) => s.preset === preset)?.label ?? preset;
}

/**
 * Convert an ACP `fs/write_text_file` request into a MDWord `EditProposal`
 * so the write goes through the exact same diff card and Apply path (1 undo step).
 */
export function buildAcpWriteProposal(
  id: string,
  path: string,
  before: string | null,
  after: string
): EditProposal | null {
  if (before === null) {
    return {
      id,
      path,
      before: "",
      after,
      create: true,
      edits: [{ line: 1, oldText: "", newText: after }]
    };
  }
  if (before === after) return null;
  // Find the smallest changed region so the EditCard diff is compact and accurate.
  const beforeLines = before.split("\n");
  const afterLines = after.split("\n");
  let prefix = 0;
  while (prefix < beforeLines.length && prefix < afterLines.length && beforeLines[prefix] === afterLines[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < beforeLines.length - prefix &&
    suffix < afterLines.length - prefix &&
    beforeLines[beforeLines.length - 1 - suffix] === afterLines[afterLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const oldSlice = beforeLines.slice(prefix, beforeLines.length - suffix).join("\n");
  const newSlice = afterLines.slice(prefix, afterLines.length - suffix).join("\n");
  return {
    id,
    path,
    before,
    after,
    edits: [{ line: prefix + 1, oldText: oldSlice, newText: newSlice }]
  };
}
