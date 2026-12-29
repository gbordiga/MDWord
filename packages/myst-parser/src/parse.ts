import { mystParse } from "myst-parser";
import { VFile } from "vfile";
import {
  type Diagnostic,
  type GenericNode,
  extractTableFromDirective,
  getTableMeta,
  MYST_TABLE_DIRECTIVES,
  restoreEmbeddedImagesInTree,
  decodeFileImageUrls,
  quoteSpacedImageDestinations,
  resolveImageReferences,
  rewriteEmbeddedImageFences,
  rewriteWikiLinksToMarkdown,
  recoverGfmTableSource,
  promotePipeParagraphs,
  stubEmbeddedImages,
  withTableMeta
} from "@mdword/shared";
import { parseMdoc, type Mdoc } from "@mdword/layout-engine";
import { extractFrontmatter, splitMarkdownSource, yamlToPlain } from "./frontmatter";
import { blockSpansFromAst, type SourceSpan } from "./blockSpans";
import { maskCurrencyDollars, restoreCurrencyDollarsInTree } from "./currencyMath";
import type { Document as YamlDocument } from "yaml";

export interface ParseResult {
  source: string;
  head: string;
  body: string;
  ast: GenericNode;
  frontmatter: Record<string, unknown>;
  yaml: YamlDocument | null;
  mdoc: Mdoc;
  diagnostics: Diagnostic[];
  blockSpans: SourceSpan[];
}

function isKnownPageBreakMessage(message: string): boolean {
  return /unknown directive:\s*page-break/i.test(message);
}

/** Docutils/MyST `{table}`, `{list-table}`, and `{csv-table}` all accept `:width:` / `:widths:`. */
function isStandardTableSizeOptionMessage(message: string): boolean {
  return /unexpected option "(?:width|widths)" provided \(in (?:table|list-table|csv-table)\)/i.test(
    message
  );
}

function isKnownMystMessage(message: string): boolean {
  return isKnownPageBreakMessage(message) || isStandardTableSizeOptionMessage(message);
}

const TASK_CHECKBOX_HTML =
  /^<input\b[^>]*\bclass=["'][^"']*\btask-list-item-checkbox\b[^"']*["'][^>]*>$/i;

/**
 * `myst-parser` lifts `checked` onto tight task-list items, but leaves loose
 * items (separated by blank lines) as an inline `<input class="task-list-item-checkbox">`
 * HTML node inside the item's first paragraph. Normalize them to the same AST shape.
 */
function normalizeLooseTaskLists(ast: GenericNode): void {
  const walk = (node: GenericNode) => {
    if (node.type === "listItem" && node.checked === undefined) {
      const first = node.children?.[0];
      const firstInline = first?.type === "paragraph" ? first.children?.[0] : undefined;
      if (
        first &&
        firstInline?.type === "html" &&
        typeof firstInline.value === "string" &&
        TASK_CHECKBOX_HTML.test(firstInline.value.trim())
      ) {
        node.checked = /\bchecked(?:\s*=|[\s/>])/i.test(firstInline.value);
        const rest = (first.children ?? []).slice(1);
        if (rest[0]?.type === "text" && typeof rest[0].value === "string") {
          const stripped = rest[0].value.replace(/^ /, "");
          if (stripped) {
            rest[0] = { ...rest[0], value: stripped };
          } else {
            rest.shift();
          }
        }
        first.children = rest;
      }
    }
    node.children?.forEach(walk);
  };
  walk(ast);
}

function stampTableDirectiveMeta(ast: GenericNode): void {
  const walk = (node: GenericNode) => {
    if (node.type === "mystDirective" && MYST_TABLE_DIRECTIVES.has(String(node.name ?? ""))) {
      const extracted = extractTableFromDirective(node);
      if (extracted.table) {
        const stamped = withTableMeta(extracted.table, {
          ...getTableMeta(extracted.table),
          ...extracted.meta
        });
        extracted.table.data = stamped.data;
      }
    }
    node.children?.forEach(walk);
  };
  walk(ast);
}

function collectUnknown(ast: GenericNode, diagnostics: Diagnostic[]): void {
  const walk = (node: GenericNode) => {
    if (node.type === "mystDirective" && typeof node.name === "string") {
      const known = new Set([
        "note",
        "tip",
        "warning",
        "important",
        "attention",
        "caution",
        "danger",
        "error",
        "hint",
        "seealso",
        "admonition",
        "figure",
        "image",
        "code",
        "code-block",
        "math",
        "equation",
        "table",
        "list-table",
        "csv-table",
        "include",
        "toc",
        "contents",
        "page-break",
        "mermaid",
        "iframe"
      ]);
      if (!known.has(node.name) && !node.children?.length && node.value) {
        diagnostics.push({
          severity: "info",
          message: `Unsupported directive "${node.name}" preserved as raw block`,
          code: "unknown-directive"
        });
      }
    }
    node.children?.forEach(walk);
  };
  walk(ast);
}

export function parseMarkdown(source: string): ParseResult {
  const fm = extractFrontmatter(source);
  const diagnostics = [...fm.diagnostics];
  const plain = yamlToPlain(fm.yaml);
  const { value: mdoc, issues } = parseMdoc(plain.mdoc ?? {});
  for (const issue of issues) {
    diagnostics.push({
      severity: "warning",
      message: `mdoc: ${issue}`,
      code: "mdoc-schema"
    });
  }

  const rewritten = recoverGfmTableSource(
    rewriteWikiLinksToMarkdown(rewriteEmbeddedImageFences(quoteSpacedImageDestinations(fm.body)))
  );
  const stubbed = stubEmbeddedImages(rewritten);
  const currency = maskCurrencyDollars(stubbed.display);
  const vfile = new VFile();
  let ast: GenericNode = { type: "root", children: [] };
  try {
    ast = mystParse(currency.display, {
      vfile,
      extensions: {
        strikethrough: true,
        frontmatter: false,
        colonFences: true,
        math: true,
        footnotes: true,
        tables: true,
        tasklist: true,
        citations: true
      }
    }) as GenericNode;
  } catch (error) {
    diagnostics.push({
      severity: "error",
      message: error instanceof Error ? error.message : "Markdown parse failed",
      code: "md-parse"
    });
    ast = {
      type: "root",
      children: [
        {
          type: "code",
          lang: "markdown",
          value: stubbed.display
        }
      ]
    };
  }
  restoreCurrencyDollarsInTree(ast, currency.sentinel);
  restoreEmbeddedImagesInTree(ast, stubbed.restore);
  decodeFileImageUrls(ast);
  normalizeLooseTaskLists(ast);
  ast = promotePipeParagraphs(resolveImageReferences(ast));
  stampTableDirectiveMeta(ast);

  for (const msg of vfile.messages) {
    if (isKnownMystMessage(msg.message)) continue;
    diagnostics.push({
      severity: msg.fatal ? "error" : "warning",
      message: msg.message,
      line: msg.line ?? undefined,
      column: msg.column ?? undefined,
      code: "myst"
    });
  }

  collectUnknown(ast, diagnostics);

  const split = splitMarkdownSource(source);
  const parseBody = fm.body;
  const prefix = split.rest.endsWith(parseBody) ? split.rest.length - parseBody.length : 0;
  const parsedSpans = blockSpansFromAst(ast, parseBody, stubbed.display);
  const blockSpans =
    prefix === 0 ? parsedSpans : parsedSpans.map((span) => ({ start: span.start + prefix, end: span.end + prefix }));

  return {
    source,
    head: split.head,
    body: split.rest,
    ast,
    frontmatter: plain,
    yaml: fm.yaml,
    mdoc,
    diagnostics,
    blockSpans
  };
}
