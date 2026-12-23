import type { GenericNode } from "./constants";
import { documentLanguage } from "./title";

const SKIP_TYPES = new Set(["code", "inlineCode", "math", "inlineMath", "html", "yaml"]);

const STOPWORDS: Record<string, ReadonlySet<string>> = {
  en: new Set([
    "the",
    "and",
    "that",
    "with",
    "this",
    "from",
    "have",
    "were",
    "been",
    "which",
    "their",
    "there",
    "would",
    "about",
    "into",
    "than",
    "them",
    "then",
    "these",
    "those",
    "what",
    "when",
    "your"
  ]),
  it: new Set([
    "il",
    "lo",
    "gli",
    "della",
    "delle",
    "degli",
    "questo",
    "questa",
    "questi",
    "queste",
    "anche",
    "perché",
    "perche",
    "nella",
    "nelle",
    "negli",
    "sono",
    "quindi",
    "oppure",
    "senza",
    "dopo",
    "prima",
    "molto",
    "più",
    "piu",
    "già",
    "gia",
    "così",
    "cosi",
    "tutto",
    "tutti",
    "tutte",
    "nel",
    "sul",
    "sulla"
  ]),
  fr: new Set([
    "les",
    "des",
    "une",
    "dans",
    "pour",
    "avec",
    "cette",
    "ces",
    "sont",
    "pas",
    "qui",
    "aux",
    "leur",
    "leurs",
    "nous",
    "vous",
    "mais",
    "plus",
    "tout",
    "être",
    "etre"
  ]),
  de: new Set([
    "der",
    "die",
    "das",
    "und",
    "nicht",
    "ein",
    "eine",
    "mit",
    "den",
    "dem",
    "ist",
    "auf",
    "für",
    "fur",
    "auch",
    "sich",
    "von",
    "zu",
    "im",
    "oder",
    "werden",
    "wird"
  ]),
  es: new Set([
    "los",
    "las",
    "por",
    "para",
    "como",
    "este",
    "esta",
    "estos",
    "más",
    "mas",
    "también",
    "tambien",
    "pero",
    "sus",
    "hay",
    "muy",
    "porque",
    "cuando",
    "donde"
  ]),
  pt: new Set([
    "não",
    "nao",
    "uma",
    "com",
    "dos",
    "das",
    "pelo",
    "pela",
    "são",
    "sao",
    "também",
    "tambem",
    "isso",
    "mais",
    "muito",
    "quando",
    "onde",
    "pelo",
    "numa"
  ])
};

const MIN_LETTERS = 32;
const MIN_TOKENS = 8;
const MIN_HITS = 3;
const MIN_LEAD = 2;

function letterCount(text: string): number {
  return (text.match(/\p{L}/gu) ?? []).length;
}

function tokensOf(text: string): string[] {
  return text.toLowerCase().match(/\p{L}+/gu) ?? [];
}

function collectPlainText(node: GenericNode, into: string[]): void {
  if (SKIP_TYPES.has(node.type)) return;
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
 * Best-effort ISO 639-1 tag from prose. Empty when the sample is too short
 * or the winner is not clearly ahead.
 */
export function detectLanguage(text: string): string {
  const sample = text.trim();
  if (letterCount(sample) < MIN_LETTERS) return "";
  const tokens = tokensOf(sample);
  if (tokens.length < MIN_TOKENS) return "";

  const scores = Object.entries(STOPWORDS)
    .map(([lang, words]) => ({
      lang,
      score: tokens.reduce((count, token) => count + (words.has(token) ? 1 : 0), 0)
    }))
    .sort((a, b) => b.score - a.score);

  const winner = scores[0];
  const runnerUp = scores[1];
  if (!winner || winner.score < MIN_HITS) return "";
  if (runnerUp && winner.score < runnerUp.score + MIN_LEAD) return "";
  return winner.lang;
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
