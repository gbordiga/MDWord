import { eld } from "eld/medium";
import type { GenericNode } from "./constants";
import { isMystCalloutKind } from "./mystRegistry";
import { documentLanguage } from "./title";

const SKIP_TYPES = new Set(["code", "inlineCode", "math", "inlineMath", "html", "yaml", "mermaid"]);
const NON_PROSE_DIRECTIVES = new Set([
  "code",
  "code-block",
  "math",
  "equation",
  "mermaid",
  "include",
  "iframe",
  "toc",
  "contents",
  "page-break"
]);
const MIN_LETTERS = 32;

function letterCount(text: string): number {
  return (text.match(/\p{L}/gu) ?? []).length;
}

function collectPlainText(node: GenericNode, into: string[]): void {
  if (SKIP_TYPES.has(node.type)) return;
  if (node.type === "mystDirective") {
    const name = String(node.name ?? "").toLowerCase();
    if (NON_PROSE_DIRECTIVES.has(name)) return;
    if (node.children?.length) {
      for (const child of node.children) collectPlainText(child, into);
      return;
    }
    if (isMystCalloutKind(name) && typeof node.value === "string" && node.value) {
      into.push(node.value);
    }
    return;
  }
  if (typeof node.value === "string" && node.value) into.push(node.value);
  for (const child of node.children ?? []) collectPlainText(child, into);
}

/** Visible prose from a document AST, without code, math, or raw HTML. */
export function documentPlainText(ast: GenericNode | null | undefined): string {
  if (!ast) return "";
  const parts: string[] = [];
  collectPlainText(ast, parts);
  return parts.join(" ");
}

/**
 * Best-effort ISO 639-1 tag from prose, using ELD. Empty when the sample is
 * too short or the detector is not reliable.
 */
export function detectLanguage(text: string): string {
  const sample = text.trim();
  if (letterCount(sample) < MIN_LETTERS) return "";
  const result = eld.detect(sample);
  if (!result.language || !result.isReliable()) return "";
  return result.language;
}

/**
 * Language for print and export. An explicit `language` / `lingua` wins.
 * Otherwise the body may supply a detected tag. Detection is never written
 * back to the file.
 */
export function resolveDocumentLanguage(
  frontmatter: Record<string, unknown> | null | undefined,
  astOrText?: GenericNode | string | null
): string {
  const declared = documentLanguage(frontmatter);
  if (declared) return declared;
  const sample = typeof astOrText === "string" ? astOrText : documentPlainText(astOrText);
  return detectLanguage(sample);
}
