import type { GenericNode } from "./constants";
import { isMystCalloutKind, MYST_TABLE_DIRECTIVES } from "./mystRegistry";
import { documentLanguage } from "./title";

type EldDetector = {
  detect: (text: string) => {
    language: string;
    isReliable: () => boolean;
  };
};

let eldLoading: Promise<EldDetector> | null = null;

/** Load the medium ELD database only when a print or export actually infers a language. */
function loadEld(): Promise<EldDetector> {
  if (!eldLoading) {
    eldLoading = import("eld/medium")
      .then((mod) => mod.eld)
      .catch((error: unknown) => {
        eldLoading = null;
        throw error;
      });
  }
  return eldLoading;
}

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
const FIGURE_DIRECTIVES = new Set(["figure", "image"]);
const MIN_LETTERS = 32;

function letterCount(text: string): number {
  return (text.match(/\p{L}/gu) ?? []).length;
}

function directiveText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Code units matched by JavaScript `\s`. Same set as the GFM cell scan. */
function isJsWhitespace(code: number): boolean {
  return (
    code === 9 ||
    code === 10 ||
    code === 11 ||
    code === 12 ||
    code === 13 ||
    code === 32 ||
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

/**
 * True when a line start, after optional whitespace, is a fence or directive opener.
 * A regex such as `/(^|\n)\s*(```|~~~|:::)/` is polynomial on long newline runs.
 */
function holdsFencedOrDirectiveSource(value: string): boolean {
  const length = value.length;
  let index = 0;
  while (index < length) {
    while (index < length && isJsWhitespace(value.charCodeAt(index))) index += 1;
    if (
      value.startsWith("```", index) ||
      value.startsWith("~~~", index) ||
      value.startsWith(":::", index)
    ) {
      return true;
    }
    const newline = value.indexOf("\n", index);
    if (newline < 0) return false;
    index = newline + 1;
  }
  return false;
}

/** Figure `value` is a caption unless it still holds fenced diagram or code source. */
function isVisibleFigureCaption(value: string): boolean {
  if (!value) return false;
  if (holdsFencedOrDirectiveSource(value)) return false;
  if (value.startsWith("![")) return false;
  return true;
}

function collectDirectiveProse(node: GenericNode, name: string, into: string[]): void {
  const args = directiveText(node.args);
  if (args && (isMystCalloutKind(name) || MYST_TABLE_DIRECTIVES.has(name))) {
    into.push(args);
  }
  const value = directiveText(node.value);
  if (!value) return;
  if (isMystCalloutKind(name) && !node.children?.length) {
    into.push(value);
    return;
  }
  if (FIGURE_DIRECTIVES.has(name) && isVisibleFigureCaption(value)) {
    into.push(value);
  }
}

function collectPlainText(node: GenericNode, into: string[]): void {
  if (SKIP_TYPES.has(node.type)) return;
  if (node.type === "mystDirective") {
    const name = String(node.name ?? "").toLowerCase();
    if (NON_PROSE_DIRECTIVES.has(name)) return;
    collectDirectiveProse(node, name, into);
    for (const child of node.children ?? []) collectPlainText(child, into);
    return;
  }
  if (typeof node.value === "string" && node.value) into.push(node.value);
  for (const child of node.children ?? []) collectPlainText(child, into);
}

/** Visible prose from a document AST, including captions and titles, without code, math, or raw HTML. */
export function documentPlainText(ast: GenericNode | null | undefined): string {
  if (!ast) return "";
  const parts: string[] = [];
  collectPlainText(ast, parts);
  return parts.join(" ");
}

/**
 * Best-effort ISO 639-1 tag from prose, using ELD. Empty when the sample is
 * too short or the detector is not reliable. The detector loads on first use.
 */
export async function detectLanguage(text: string): Promise<string> {
  const sample = text.trim();
  if (letterCount(sample) < MIN_LETTERS) return "";
  const eld = await loadEld();
  const result = eld.detect(sample);
  if (!result.language || !result.isReliable()) return "";
  return result.language;
}

/**
 * Language for print and export. An explicit `language` / `lingua` wins.
 * Otherwise the body may supply a detected tag. Detection is never written
 * back to the file. ELD loads only when inference runs.
 */
export async function resolveDocumentLanguage(
  frontmatter: Record<string, unknown> | null | undefined,
  astOrText?: GenericNode | string | null
): Promise<string> {
  const declared = documentLanguage(frontmatter);
  if (declared) return declared;
  const sample = typeof astOrText === "string" ? astOrText : documentPlainText(astOrText);
  return detectLanguage(sample);
}
