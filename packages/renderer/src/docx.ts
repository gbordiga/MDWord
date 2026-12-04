import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TabStopType,
  TextRun,
  UnderlineType,
  WidthType,
  type ILevelsOptions,
  type ParagraphChild
} from "docx";

type BlockChild = Paragraph | Table;
import { pageMetrics, resolveRunningForPrint, type Mdoc } from "@mdword/layout-engine";
import {
  buildNumberingIndex,
  decodeWikiHref,
  extractTableFromDirective,
  formatReferenceDisplay,
  getTableMeta,
  imageNodeUrl,
  isImageLike,
  isLength,
  isMermaidAstNode,
  isMystCalloutKind,
  mermaidSourceFromNode,
  promotePipeParagraphs,
  resolveCrossReference,
  resolveImageReferences,
  toMm,
  WIKI_SCHEME,
  type GenericNode,
  type NumberingIndex,
  type TableMeta
} from "@mdword/shared";
import { collectTocItems } from "./toc";

export interface DocxImageData {
  data: Uint8Array;
  type: "png" | "jpg" | "gif" | "bmp";
  widthPx: number;
  heightPx: number;
}

export interface RenderDocxOptions {
  ast: GenericNode;
  mdoc: Mdoc;
  title?: string;
  subtitle?: string;
  author?: string;
  date?: string;
  language?: string;
  filename?: string;
  /** Resolve an image URL (data URL or workspace-relative path) into raster bytes + pixel size. */
  resolveImage?: (url: string) => Promise<DocxImageData | null>;
  /** Render a Mermaid diagram source into raster bytes + pixel size. */
  renderMermaid?: (source: string) => Promise<DocxImageData | null>;
}

const MM_TO_TWIPS = 1440 / 25.4;
const PX_PER_INCH = 96;
const TWIPS_PER_INCH = 1440;
const MONO_FONT = "Consolas";
const MATH_FONT = "Cambria Math";
const BULLET_REF = "mdword-bullet";

function mmToTwips(mm: number): number {
  return Math.max(0, Math.round(mm * MM_TO_TWIPS));
}

function lengthToTwips(input: string | undefined, fallbackMm: number): number {
  if (input && isLength(input)) return mmToTwips(toMm(input));
  return mmToTwips(fallbackMm);
}

function lengthToHalfPoints(input: string | undefined, fallbackPt: number): number {
  if (input && isLength(input)) {
    const pt = (toMm(input) / 25.4) * 72;
    return Math.max(12, Math.round(pt * 2));
  }
  return Math.round(fallbackPt * 2);
}

function primaryFontFamily(raw: string | undefined): string {
  if (!raw) return "Aptos";
  const first = raw.split(",")[0]?.trim().replace(/^["']|["']$/g, "");
  return first || "Aptos";
}

function parseLineHeight(raw: number | string | undefined): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (Number.isFinite(n) && n >= 0.8 && n <= 4) return Math.round(n * 240);
  return Math.round(1.15 * 240);
}

function headingLevelOf(depth: number): (typeof HeadingLevel)[keyof typeof HeadingLevel] {
  switch (Math.min(6, Math.max(1, depth))) {
    case 1:
      return HeadingLevel.HEADING_1;
    case 2:
      return HeadingLevel.HEADING_2;
    case 3:
      return HeadingLevel.HEADING_3;
    case 4:
      return HeadingLevel.HEADING_4;
    case 5:
      return HeadingLevel.HEADING_5;
    default:
      return HeadingLevel.HEADING_6;
  }
}

function alignmentOf(align: unknown): (typeof AlignmentType)[keyof typeof AlignmentType] | undefined {
  switch (String(align ?? "").toLowerCase()) {
    case "center":
      return AlignmentType.CENTER;
    case "right":
      return AlignmentType.RIGHT;
    case "left":
      return AlignmentType.LEFT;
    case "justify":
      return AlignmentType.JUSTIFIED;
    default:
      return undefined;
  }
}

function decodeBase64(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Read pixel dimensions from PNG, JPEG, GIF, or BMP headers without DOM APIs. */
export function readImageDimensions(
  bytes: Uint8Array,
  type: "png" | "jpg" | "gif" | "bmp"
): { widthPx: number; heightPx: number } | null {
  if (type === "png" && bytes.length >= 24) {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const widthPx = view.getUint32(16, false);
      const heightPx = view.getUint32(20, false);
      if (widthPx > 0 && heightPx > 0) return { widthPx, heightPx };
    }
  }
  if (type === "gif" && bytes.length >= 10) {
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const widthPx = view.getUint16(6, true);
      const heightPx = view.getUint16(8, true);
      if (widthPx > 0 && heightPx > 0) return { widthPx, heightPx };
    }
  }
  if (type === "bmp" && bytes.length >= 26) {
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const widthPx = Math.abs(view.getInt32(18, true));
      const heightPx = Math.abs(view.getInt32(22, true));
      if (widthPx > 0 && heightPx > 0) return { widthPx, heightPx };
    }
  }
  if (type === "jpg" && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1]!;
      if (marker === 0xd9 || marker === 0xda) break;
      const len = view.getUint16(offset + 2, false);
      if (len < 2 || offset + 2 + len > bytes.length) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 9 <= bytes.length) {
        const heightPx = view.getUint16(offset + 5, false);
        const widthPx = view.getUint16(offset + 7, false);
        if (widthPx > 0 && heightPx > 0) return { widthPx, heightPx };
      }
      offset += 2 + len;
    }
  }
  return null;
}

/** Decode a raster data:image/...;base64,... URL directly into DocxImageData. */
export function decodeRasterDataUrl(url: string): DocxImageData | null {
  const match = /^data:image\/(png|jpeg|jpg|gif|bmp)(?:;[^,]*)?;base64,(.+)$/i.exec(url.trim());
  if (!match) return null;
  const rawType = match[1]!.toLowerCase();
  const type: DocxImageData["type"] = rawType === "jpeg" ? "jpg" : (rawType as DocxImageData["type"]);
  try {
    const data = decodeBase64(match[2]!);
    const dims = readImageDimensions(data, type) ?? { widthPx: 480, heightPx: 320 };
    return { data, type, ...dims };
  } catch {
    return null;
  }
}

interface InlineStyle {
  bold?: boolean;
  italics?: boolean;
  strike?: boolean;
  underline?: boolean;
  subScript?: boolean;
  superScript?: boolean;
  code?: boolean;
  color?: string;
}

interface RenderContext {
  mdoc: Mdoc;
  numberingIndex: NumberingIndex;
  bodyFont: string;
  bodySizeHalfPt: number;
  lineSpacing: number;
  contentWidthTwips: number;
  contentWidthPx: number;
  maxImageHeightPx: number;
  headingCounters: number[];
  numberedHeadings: boolean;
  orderedListCount: number;
  orderedReferences: string[];
  resolveImage: (url: string) => Promise<DocxImageData | null>;
  renderMermaid: (source: string) => Promise<DocxImageData | null>;
}

function plainTextOf(node: GenericNode): string {
  if (typeof node.value === "string" && !node.children?.length) return node.value;
  return (node.children ?? []).map(plainTextOf).join("");
}

function stripHtmlTags(html: string): string {
  let out = "";
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf("<", i);
    if (open === -1) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, open);
    const close = html.indexOf(">", open + 1);
    if (close === -1) break;
    i = close + 1;
  }
  return out;
}

function makeTextRun(text: string, style: InlineStyle, ctx: RenderContext): TextRun {
  return new TextRun({
    text,
    bold: style.bold,
    italics: style.italics,
    strike: style.strike,
    underline: style.underline ? { type: UnderlineType.SINGLE } : undefined,
    subScript: style.subScript,
    superScript: style.superScript,
    font: style.code ? MONO_FONT : ctx.bodyFont,
    size: style.code ? Math.max(16, Math.round(ctx.bodySizeHalfPt * 0.9)) : undefined,
    color: style.color,
    shading: style.code ? { type: ShadingType.CLEAR, fill: "F2F4F7" } : undefined
  });
}

function computeImageBox(
  img: DocxImageData,
  requestedWidth: unknown,
  ctx: RenderContext
): { width: number; height: number } {
  const naturalW = Math.max(1, img.widthPx);
  const naturalH = Math.max(1, img.heightPx);
  const ratio = naturalH / naturalW;
  let targetW = Math.min(naturalW, ctx.contentWidthPx);

  if (requestedWidth != null && String(requestedWidth).trim()) {
    const raw = String(requestedWidth).trim();
    const pct = /^([0-9]+(?:\.[0-9]+)?)%$/.exec(raw);
    const px = /^([0-9]+(?:\.[0-9]+)?)(?:px)?$/i.exec(raw);
    if (pct) {
      targetW = ctx.contentWidthPx * (Math.min(100, Math.max(5, Number(pct[1]))) / 100);
    } else if (isLength(raw)) {
      targetW = (toMm(raw) / 25.4) * PX_PER_INCH;
    } else if (px) {
      targetW = Number(px[1]);
    }
  }

  targetW = Math.min(targetW, ctx.contentWidthPx);
  let targetH = targetW * ratio;
  if (targetH > ctx.maxImageHeightPx) {
    targetH = ctx.maxImageHeightPx;
    targetW = targetH / ratio;
  }
  return {
    width: Math.max(16, Math.round(targetW)),
    height: Math.max(16, Math.round(targetH))
  };
}

async function renderImageRun(
  url: string,
  alt: string,
  requestedWidth: unknown,
  ctx: RenderContext
): Promise<ParagraphChild> {
  const img = await ctx.resolveImage(url);
  if (!img) {
    return makeTextRun(alt ? `[Image: ${alt}]` : "[Image]", { italics: true, color: "667085" }, ctx);
  }
  const box = computeImageBox(img, requestedWidth, ctx);
  return new ImageRun({
    type: img.type,
    data: img.data,
    transformation: { width: box.width, height: box.height },
    altText: alt ? { name: alt, title: alt, description: alt } : undefined
  });
}

async function renderInlineNodes(
  nodes: GenericNode[] | undefined,
  style: InlineStyle,
  ctx: RenderContext
): Promise<ParagraphChild[]> {
  const out: ParagraphChild[] = [];
  for (const node of nodes ?? []) {
    out.push(...(await renderInlineNode(node, style, ctx)));
  }
  return out;
}

async function renderInlineNode(
  node: GenericNode,
  style: InlineStyle,
  ctx: RenderContext
): Promise<ParagraphChild[]> {
  switch (node.type) {
    case "text":
      return [makeTextRun(String(node.value ?? ""), style, ctx)];
    case "strong":
      return renderInlineNodes(node.children, { ...style, bold: true }, ctx);
    case "emphasis":
      return renderInlineNodes(node.children, { ...style, italics: true }, ctx);
    case "delete":
    case "strikethrough":
      return renderInlineNodes(node.children, { ...style, strike: true }, ctx);
    case "underline":
      return renderInlineNodes(node.children, { ...style, underline: true }, ctx);
    case "subscript":
      return renderInlineNodes(node.children, { ...style, subScript: true }, ctx);
    case "superscript":
      return renderInlineNodes(node.children, { ...style, superScript: true }, ctx);
    case "inlineCode":
      return [makeTextRun(String(node.value ?? ""), { ...style, code: true }, ctx)];
    case "inlineMath":
      return [
        new TextRun({
          text: String(node.value ?? ""),
          font: MATH_FONT,
          italics: true,
          bold: style.bold,
          color: style.color
        })
      ];
    case "abbreviation":
      return renderInlineNodes(node.children, style, ctx);
    case "crossReference": {
      const label = String(node.label ?? node.identifier ?? "");
      const target = resolveCrossReference(label, ctx.numberingIndex);
      const text = formatReferenceDisplay(target, String(node.kind ?? "ref"));
      return [makeTextRun(text, { ...style, color: "3538CD" }, ctx)];
    }
    case "cite":
      return [makeTextRun(`[${String(node.label ?? node.identifier ?? "")}]`, { ...style, color: "3538CD" }, ctx)];
    case "footnoteReference":
      return [makeTextRun(String(node.identifier ?? node.label ?? ""), { ...style, superScript: true }, ctx)];
    case "break":
      return [new TextRun({ break: 1 })];
    case "link": {
      const url = String(node.url ?? "");
      if (url.startsWith(WIKI_SCHEME)) {
        const wiki = decodeWikiHref(url);
        const label = node.children?.length
          ? await renderInlineNodes(node.children, { ...style, color: "1D4ED8", underline: true }, ctx)
          : [makeTextRun(wiki?.target ?? "", { ...style, color: "1D4ED8", underline: true }, ctx)];
        return label;
      }
      const children = await renderInlineNodes(node.children, { ...style, color: "1D4ED8", underline: true }, ctx);
      if (/^(https?:|mailto:)/i.test(url)) {
        return [new ExternalHyperlink({ link: url, children })];
      }
      return children;
    }
    case "image":
    case "imageReference": {
      const url = imageNodeUrl(node);
      return [await renderImageRun(url, String(node.alt ?? ""), node.width, ctx)];
    }
    case "mystRole": {
      const inner = node.children?.[0];
      if (inner) return renderInlineNode(inner, style, ctx);
      return [makeTextRun(String(node.value ?? ""), style, ctx)];
    }
    case "html": {
      const text = stripHtmlTags(String(node.value ?? "")).trim();
      return text ? [makeTextRun(text, style, ctx)] : [];
    }
    default:
      if (node.children) return renderInlineNodes(node.children, style, ctx);
      if (typeof node.value === "string") return [makeTextRun(node.value, style, ctx)];
      return [];
  }
}

function findImage(node: GenericNode): GenericNode | undefined {
  if (isImageLike(node)) return node;
  for (const child of node.children ?? []) {
    const found = findImage(child);
    if (found) return found;
  }
  return undefined;
}

function findMermaid(node: GenericNode): GenericNode | undefined {
  for (const child of node.children ?? []) {
    if (isMermaidAstNode(child)) return child;
    const nested = child.type === "container" ? findMermaid(child) : undefined;
    if (nested) return nested;
  }
  return undefined;
}

function codeBoxParagraph(source: string, ctx: RenderContext): Table {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const runs: TextRun[] = [];
  lines.forEach((line, idx) => {
    if (idx > 0) runs.push(new TextRun({ break: 1 }));
    runs.push(
      new TextRun({
        text: line,
        font: MONO_FONT,
        size: Math.max(16, Math.round(ctx.bodySizeHalfPt * 0.88)),
        color: "111827"
      })
    );
  });
  const border = { style: BorderStyle.SINGLE, size: 4, color: "E4E7EC" };
  return new Table({
    width: { size: ctx.contentWidthTwips, type: WidthType.DXA },
    columnWidths: [ctx.contentWidthTwips],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: ctx.contentWidthTwips, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, fill: "F2F4F7" },
            borders: { top: border, bottom: border, left: border, right: border },
            margins: { top: 120, bottom: 120, left: 160, right: 160 },
            children: [
              new Paragraph({
                spacing: { before: 0, after: 0, line: 240 },
                children: runs.length ? runs : [new TextRun({ text: "", font: MONO_FONT })]
              })
            ]
          })
        ]
      })
    ]
  });
}

async function renderMermaidBlock(source: string, captionRuns: ParagraphChild[], ctx: RenderContext): Promise<BlockChild[]> {
  const out: BlockChild[] = [];
  const img = await ctx.renderMermaid(source);
  if (img) {
    const box = computeImageBox(img, undefined, ctx);
    out.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 160, after: captionRuns.length ? 60 : 160 },
        children: [
          new ImageRun({
            type: img.type,
            data: img.data,
            transformation: { width: box.width, height: box.height },
            altText: { name: "Mermaid diagram", title: "Mermaid diagram", description: "Mermaid diagram" }
          })
        ]
      })
    );
  } else {
    out.push(codeBoxParagraph(source, ctx));
  }
  if (captionRuns.length) {
    out.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 40, after: 160 },
        children: captionRuns
      })
    );
  }
  return out;
}

async function renderFigureBlock(node: GenericNode, ctx: RenderContext): Promise<BlockChild[]> {
  const diagram = findMermaid(node);
  if (diagram && !findImage(node)) {
    const captionRuns: ParagraphChild[] = [];
    const walk = async (n: GenericNode) => {
      if (n === diagram) return;
      if (n.type === "caption" || n.type === "paragraph") {
        const runs = await renderInlineNodes(n.children, { color: "4B5563" }, ctx);
        if (runs.length) {
          if (captionRuns.length) captionRuns.push(makeTextRun(" ", { color: "4B5563" }, ctx));
          captionRuns.push(...runs);
        }
        return;
      }
      for (const child of n.children ?? []) await walk(child);
    };
    for (const child of node.children ?? []) await walk(child);
    return renderMermaidBlock(mermaidSourceFromNode(diagram), captionRuns, ctx);
  }

  const image = findImage(node) ?? node;
  const options = (node.options ?? {}) as Record<string, unknown>;
  const width = image.width ?? options.width;
  const align = alignmentOf(image.align ?? options.align ?? node.align) ?? AlignmentType.CENTER;
  const url = String(imageNodeUrl(image) || node.args || node.url || "");
  const alt = String(image.alt ?? options.alt ?? "");

  const captionRuns: ParagraphChild[] = [];
  const walkCaption = async (n: GenericNode) => {
    if (isImageLike(n)) return;
    if (n.type === "caption" || n.type === "paragraph") {
      const runs = await renderInlineNodes(n.children, { color: "4B5563" }, ctx);
      if (runs.length) {
        if (captionRuns.length) captionRuns.push(makeTextRun(" ", { color: "4B5563" }, ctx));
        captionRuns.push(...runs);
      }
      return;
    }
    for (const child of n.children ?? []) await walkCaption(child);
  };
  for (const child of node.children ?? []) await walkCaption(child);
  if (typeof node.value === "string" && node.value.trim() && !captionRuns.length) {
    captionRuns.push(makeTextRun(node.value.trim(), { color: "4B5563" }, ctx));
  }

  const out: BlockChild[] = [
    new Paragraph({
      alignment: align,
      spacing: { before: 160, after: captionRuns.length ? 60 : 160 },
      children: [await renderImageRun(url, alt, width, ctx)]
    })
  ];
  if (captionRuns.length) {
    out.push(
      new Paragraph({
        alignment: align,
        spacing: { before: 0, after: 160 },
        children: captionRuns
      })
    );
  }
  return out;
}

function isBlankHeaderRow(row: GenericNode): boolean {
  const cells = row.children ?? [];
  if (!cells.length) return false;
  if (!cells.every((c) => Boolean(c.header))) return false;
  return cells.every((c) => plainTextOf(c).trim() === "");
}

async function renderTableBlock(node: GenericNode, meta: TableMeta, ctx: RenderContext): Promise<BlockChild[]> {
  const rawRows = (node.children ?? []).filter((r) => r.type === "tableRow");
  const rows = rawRows.length > 1 && isBlankHeaderRow(rawRows[0]!) ? rawRows.slice(1) : rawRows;
  if (!rows.length) return [];

  const colCount = Math.max(...rows.map((r) => r.children?.length ?? 0), 1);
  let weights: number[];
  if (Array.isArray(meta.widths) && meta.widths.length === colCount) {
    weights = meta.widths.map((w) => (typeof w === "number" && w > 0 ? w : 1));
  } else {
    weights = Array(colCount).fill(1);
  }
  const weightSum = weights.reduce((a, b) => a + b, 0) || colCount;

  let tableWidthTwips = ctx.contentWidthTwips;
  if (meta.width != null && String(meta.width).trim()) {
    const raw = String(meta.width).trim();
    const pct = /^([0-9]+(?:\.[0-9]+)?)%$/.exec(raw);
    if (pct) {
      tableWidthTwips = Math.round(ctx.contentWidthTwips * (Math.min(100, Math.max(10, Number(pct[1]))) / 100));
    } else if (isLength(raw)) {
      tableWidthTwips = Math.min(ctx.contentWidthTwips, mmToTwips(toMm(raw)));
    }
  }
  const columnWidths = weights.map((w) => Math.max(400, Math.round((w / weightSum) * tableWidthTwips)));
  const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: "CCCCCC" };

  const docxRows: TableRow[] = [];
  for (const row of rows) {
    const cells = row.children ?? [];
    const isHeaderRow = cells.length > 0 && cells.every((c) => Boolean(c.header));
    const docxCells: TableCell[] = [];
    for (let c = 0; c < colCount; c += 1) {
      const cell = cells[c];
      const cellWidth = columnWidths[c] ?? Math.round(tableWidthTwips / colCount);
      const cellAlign = alignmentOf(cell?.align);
      const cellChildren = cell ? await renderCellBlocks(cell, isHeaderRow, cellAlign, ctx) : [new Paragraph({})];
      docxCells.push(
        new TableCell({
          width: { size: cellWidth, type: WidthType.DXA },
          shading: isHeaderRow ? { type: ShadingType.CLEAR, fill: "F8FAFC" } : undefined,
          borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          children: cellChildren.length ? cellChildren : [new Paragraph({})]
        })
      );
    }
    docxRows.push(new TableRow({ tableHeader: isHeaderRow, children: docxCells }));
  }

  const out: BlockChild[] = [];
  if (meta.caption) {
    out.push(
      new Paragraph({
        alignment: alignmentOf(meta.align) ?? AlignmentType.LEFT,
        spacing: { before: 140, after: 60 },
        children: [makeTextRun(meta.caption, { italics: true, color: "475467" }, ctx)]
      })
    );
  }
  out.push(
    new Table({
      alignment: alignmentOf(meta.align),
      width: { size: tableWidthTwips, type: WidthType.DXA },
      columnWidths,
      rows: docxRows
    })
  );
  // Subtle spacing paragraph after table so consecutive tables do not merge in Word.
  out.push(new Paragraph({ spacing: { before: 0, after: 80 } }));
  return out;
}

async function renderCellBlocks(
  cell: GenericNode,
  isHeader: boolean,
  align: (typeof AlignmentType)[keyof typeof AlignmentType] | undefined,
  ctx: RenderContext
): Promise<BlockChild[]> {
  const children = cell.children ?? [];
  if (!children.length) return [new Paragraph({ alignment: align })];
  const hasBlockChild = children.some((c) =>
    ["paragraph", "list", "blockquote", "code", "codeBlock", "heading", "table"].includes(c.type)
  );
  if (!hasBlockChild) {
    const runs = await renderInlineNodes(children, isHeader ? { bold: true } : {}, ctx);
    return [new Paragraph({ alignment: align, spacing: { before: 0, after: 0 }, children: runs })];
  }
  const out: BlockChild[] = [];
  for (const child of children) {
    if (child.type === "paragraph") {
      const runs = await renderInlineNodes(child.children, isHeader ? { bold: true } : {}, ctx);
      out.push(new Paragraph({ alignment: align, spacing: { before: 0, after: 40 }, children: runs }));
    } else {
      out.push(...(await renderBlockNode(child, ctx)));
    }
  }
  return out;
}

async function renderAdmonitionBlock(
  kind: string,
  titleText: string | null,
  children: GenericNode[],
  ctx: RenderContext
): Promise<BlockChild[]> {
  const accentColor = kind === "warning" || kind === "caution" ? "D97706" : "2563EB";
  const inner: BlockChild[] = [];
  if (titleText) {
    inner.push(
      new Paragraph({
        spacing: { before: 0, after: 80 },
        children: [makeTextRun(titleText, { bold: true, color: accentColor }, ctx)]
      })
    );
  }
  for (const child of children) {
    if (child.type === "admonitionTitle") {
      const runs = await renderInlineNodes(child.children, { bold: true, color: accentColor }, ctx);
      inner.push(new Paragraph({ spacing: { before: 0, after: 80 }, children: runs }));
    } else {
      inner.push(...(await renderBlockNode(child, ctx)));
    }
  }
  if (!inner.length) inner.push(new Paragraph({}));
  return [
    new Table({
      width: { size: ctx.contentWidthTwips, type: WidthType.DXA },
      columnWidths: [ctx.contentWidthTwips],
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: ctx.contentWidthTwips, type: WidthType.DXA },
              shading: { type: ShadingType.CLEAR, fill: "F8FAFC" },
              borders: {
                left: { style: BorderStyle.SINGLE, size: 24, color: accentColor },
                top: { style: BorderStyle.NONE, size: 0, color: "auto" },
                right: { style: BorderStyle.NONE, size: 0, color: "auto" },
                bottom: { style: BorderStyle.NONE, size: 0, color: "auto" }
              },
              margins: { top: 100, bottom: 100, left: 180, right: 160 },
              children: inner
            })
          ]
        })
      ]
    }),
    new Paragraph({ spacing: { before: 0, after: 80 } })
  ];
}

async function renderListBlocks(
  node: GenericNode,
  depth: number,
  orderedRef: string | null,
  ctx: RenderContext
): Promise<BlockChild[]> {
  const ordered = Boolean(node.ordered);
  const isTask = (node.children ?? []).some((c) => c.checked !== undefined);
  let ref = orderedRef;
  if (ordered && !isTask && !ref) {
    ctx.orderedListCount += 1;
    ref = `mdword-ordered-${ctx.orderedListCount}`;
    ctx.orderedReferences.push(ref);
  }
  const level = Math.min(8, Math.max(0, depth));
  const out: BlockChild[] = [];

  for (const item of node.children ?? []) {
    if (item.type !== "listItem") {
      out.push(...(await renderBlockNode(item, ctx)));
      continue;
    }
    const itemChildren = item.children ?? [];
    const checked = item.checked;
    let firstParagraphEmitted = false;

    const emitItemParagraph = (runs: ParagraphChild[]) => {
      if (checked !== undefined) {
        const prefix = firstParagraphEmitted ? "" : checked ? "☑ " : "☐ ";
        const prefixedRuns = prefix ? [makeTextRun(prefix, {}, ctx), ...runs] : runs;
        out.push(
          new Paragraph({
            indent: { left: 360 * (level + 1) },
            spacing: { before: 0, after: 60, line: ctx.lineSpacing },
            children: prefixedRuns
          })
        );
      } else if (!firstParagraphEmitted) {
        out.push(
          new Paragraph({
            numbering: { reference: ordered && ref ? ref : BULLET_REF, level },
            spacing: { before: 0, after: 60, line: ctx.lineSpacing },
            children: runs
          })
        );
      } else {
        out.push(
          new Paragraph({
            indent: { left: 720 + level * 360 },
            spacing: { before: 0, after: 60, line: ctx.lineSpacing },
            children: runs
          })
        );
      }
      firstParagraphEmitted = true;
    };

    const inlineBuffer: GenericNode[] = [];
    const flushInline = async () => {
      if (!inlineBuffer.length) return;
      const runs = await renderInlineNodes(inlineBuffer, {}, ctx);
      inlineBuffer.length = 0;
      emitItemParagraph(runs);
    };

    for (const child of itemChildren) {
      if (child.type === "list") {
        await flushInline();
        const nestedOrdered = Boolean(child.ordered);
        out.push(...(await renderListBlocks(child, depth + 1, nestedOrdered && ordered ? ref : null, ctx)));
      } else if (child.type === "paragraph") {
        await flushInline();
        const runs = await renderInlineNodes(child.children, {}, ctx);
        emitItemParagraph(runs);
      } else if (["blockquote", "code", "codeBlock", "table", "admonition", "figure"].includes(child.type)) {
        await flushInline();
        out.push(...(await renderBlockNode(child, ctx)));
      } else {
        inlineBuffer.push(child);
      }
    }
    await flushInline();
    if (!firstParagraphEmitted) emitItemParagraph([]);
  }
  return out;
}

async function renderBlockquoteBlocks(node: GenericNode, ctx: RenderContext): Promise<BlockChild[]> {
  const out: BlockChild[] = [];
  const emitParagraph = (runs: ParagraphChild[]) => {
    out.push(
      new Paragraph({
        indent: { left: 360 },
        border: { left: { style: BorderStyle.SINGLE, size: 18, color: "1D4ED8", space: 10 } },
        spacing: { before: 60, after: 100, line: ctx.lineSpacing },
        children: runs
      })
    );
  };
  for (const child of node.children ?? []) {
    if (child.type === "paragraph") {
      emitParagraph(await renderInlineNodes(child.children, { italics: true, color: "344054" }, ctx));
    } else if (child.type === "blockquote") {
      out.push(...(await renderBlockquoteBlocks(child, ctx)));
    } else {
      out.push(...(await renderBlockNode(child, ctx)));
    }
  }
  return out;
}

async function renderBlockNode(node: GenericNode, ctx: RenderContext): Promise<BlockChild[]> {
  switch (node.type) {
    case "root": {
      const out: BlockChild[] = [];
      for (const child of node.children ?? []) out.push(...(await renderBlockNode(child, ctx)));
      return out;
    }
    case "heading": {
      const depth = Math.min(6, Math.max(1, Number(node.depth ?? 1)));
      const runs = await renderInlineNodes(node.children, {}, ctx);
      let prefix = "";
      if (ctx.numberedHeadings && depth <= 3) {
        for (let i = depth; i < ctx.headingCounters.length; i += 1) ctx.headingCounters[i] = 0;
        ctx.headingCounters[depth - 1] = (ctx.headingCounters[depth - 1] ?? 0) + 1;
        prefix = depth === 1 ? `${ctx.headingCounters[0]}. ` : `${ctx.headingCounters.slice(0, depth).join(".")} `;
      }
      const children = prefix ? [new TextRun({ text: prefix }), ...runs] : runs;
      return [
        new Paragraph({
          heading: headingLevelOf(depth),
          children
        })
      ];
    }
    case "paragraph": {
      const kids = node.children ?? [];
      if (kids.length === 1 && isImageLike(kids[0]!)) {
        const imgNode = kids[0]!;
        const align = alignmentOf(imgNode.align) ?? AlignmentType.CENTER;
        return [
          new Paragraph({
            alignment: align,
            spacing: { before: 120, after: 120 },
            children: [await renderImageRun(imageNodeUrl(imgNode), String(imgNode.alt ?? ""), imgNode.width, ctx)]
          })
        ];
      }
      const runs = await renderInlineNodes(kids, {}, ctx);
      return [
        new Paragraph({
          spacing: { before: 0, after: 120, line: ctx.lineSpacing },
          children: runs
        })
      ];
    }
    case "list":
      return renderListBlocks(node, 0, null, ctx);
    case "blockquote":
      return renderBlockquoteBlocks(node, ctx);
    case "code":
    case "codeBlock":
      if (isMermaidAstNode(node)) {
        return renderMermaidBlock(mermaidSourceFromNode(node), [], ctx);
      }
      return [codeBoxParagraph(String(node.value ?? ""), ctx), new Paragraph({ spacing: { before: 0, after: 80 } })];
    case "mermaid":
      return renderMermaidBlock(mermaidSourceFromNode(node), [], ctx);
    case "thematicBreak":
      return [
        new Paragraph({
          spacing: { before: 120, after: 120 },
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "D0D5DD", space: 4 } }
        })
      ];
    case "table":
      return renderTableBlock(node, getTableMeta(node), ctx);
    case "math": {
      const label = String(node.label ?? node.identifier ?? "");
      const target = label ? resolveCrossReference(label, ctx.numberingIndex) : undefined;
      const num = target?.number ? `   (${target.number})` : "";
      return [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 140, after: 140 },
          children: [
            new TextRun({ text: String(node.value ?? "").trim(), font: MATH_FONT }),
            ...(num ? [new TextRun({ text: num, font: ctx.bodyFont, color: "475467" })] : [])
          ]
        })
      ];
    }
    case "admonition": {
      const kind = String(node.kind ?? node.class ?? "note");
      return renderAdmonitionBlock(kind, null, node.children ?? [], ctx);
    }
    case "figure":
    case "container": {
      if (node.type === "container" && node.kind === "table") {
        const table = node.children?.find((c) => c.type === "table");
        if (table) {
          const caption = node.children?.find((c) => c.type === "caption");
          const captionText = caption ? plainTextOf(caption).trim() : null;
          const meta: TableMeta = {
            ...getTableMeta(table),
            caption: captionText,
            label: String(node.label ?? node.identifier ?? "") || null,
            sourceKind: "table"
          };
          return renderTableBlock(table, meta, ctx);
        }
      }
      if (node.type === "container" && node.kind !== "figure") {
        const out: BlockChild[] = [];
        for (const child of node.children ?? []) out.push(...(await renderBlockNode(child, ctx)));
        return out;
      }
      return renderFigureBlock(node, ctx);
    }
    case "image":
    case "imageReference":
      return [
        new Paragraph({
          alignment: alignmentOf(node.align) ?? AlignmentType.CENTER,
          spacing: { before: 120, after: 120 },
          children: [await renderImageRun(imageNodeUrl(node), String(node.alt ?? ""), node.width, ctx)]
        })
      ];
    case "mystDirective": {
      const name = String(node.name ?? "");
      if (name === "page-break") {
        return [new Paragraph({ children: [new PageBreak()] })];
      }
      if (name === "mermaid") {
        return renderMermaidBlock(mermaidSourceFromNode(node), [], ctx);
      }
      if (isMystCalloutKind(name)) {
        const inner = node.children?.find((c) => c.type === "admonition");
        if (inner) return renderBlockNode(inner, ctx);
        const title = node.args ? String(node.args) : name.charAt(0).toUpperCase() + name.slice(1);
        return renderAdmonitionBlock(name, title, node.children ?? [], ctx);
      }
      if (name === "table" || name === "list-table" || name === "csv-table") {
        const extracted = extractTableFromDirective(node);
        if (extracted.table) {
          return renderTableBlock(extracted.table, extracted.meta, ctx);
        }
      }
      if (name === "math" || name === "equation") {
        const options = (node.options ?? {}) as Record<string, unknown>;
        return renderBlockNode({ type: "math", value: node.value, label: options.label }, ctx);
      }
      if (name === "figure" || name === "image") {
        return renderFigureBlock(node, ctx);
      }
      const raw = String(node.value ?? plainTextOf(node)).trim();
      const head = name ? `${name}\n` : "";
      return [codeBoxParagraph(`${head}${raw}`, ctx), new Paragraph({ spacing: { before: 0, after: 80 } })];
    }
    case "html": {
      const text = stripHtmlTags(String(node.value ?? "")).trim();
      if (!text) return [];
      return [new Paragraph({ spacing: { before: 0, after: 120 }, children: [makeTextRun(text, {}, ctx)] })];
    }
    default: {
      if (node.children?.length) {
        const out: BlockChild[] = [];
        for (const child of node.children) out.push(...(await renderBlockNode(child, ctx)));
        return out;
      }
      if (typeof node.value === "string" && node.value.trim()) {
        return [new Paragraph({ children: [makeTextRun(node.value, {}, ctx)] })];
      }
      return [];
    }
  }
}

function runningSlotRuns(template: string | undefined, vars: Record<string, string>, font: string): TextRun[] {
  if (!template) return [];
  const resolved = resolveRunningForPrint(template, vars);
  if (!resolved.trim()) return [];
  const parts = resolved.split(/(\{\{page\}\}|\{\{pages\}\})/g).filter((p) => p.length > 0);
  return parts.map((part) => {
    if (part === "{{page}}") {
      return new TextRun({ children: [PageNumber.CURRENT], font, size: 18, color: "667085" });
    }
    if (part === "{{pages}}") {
      return new TextRun({ children: [PageNumber.TOTAL_PAGES], font, size: 18, color: "667085" });
    }
    return new TextRun({ text: part, font, size: 18, color: "667085" });
  });
}

function buildRunningParagraph(
  running: { left?: string; center?: string; right?: string } | undefined,
  vars: Record<string, string>,
  contentWidthTwips: number,
  font: string
): Paragraph | null {
  if (!running) return null;
  const left = runningSlotRuns(running.left, vars, font);
  const center = runningSlotRuns(running.center, vars, font);
  const right = runningSlotRuns(running.right, vars, font);
  if (!left.length && !center.length && !right.length) return null;

  const children: TextRun[] = [...left];
  if (center.length || right.length) {
    children.push(new TextRun({ children: ["\t"], font, size: 18 }));
    children.push(...center);
  }
  if (right.length) {
    children.push(new TextRun({ children: ["\t"], font, size: 18 }));
    children.push(...right);
  }

  return new Paragraph({
    tabStops: [
      { type: TabStopType.CENTER, position: Math.round(contentWidthTwips / 2) },
      { type: TabStopType.RIGHT, position: contentWidthTwips }
    ],
    children
  });
}

function bulletLevels(): ILevelsOptions[] {
  const glyphs = ["\u2022", "\u25E6", "\u25AA"];
  return Array.from({ length: 9 }, (_, level) => ({
    level,
    format: LevelFormat.BULLET,
    text: glyphs[level % glyphs.length]!,
    alignment: AlignmentType.LEFT,
    style: {
      paragraph: {
        indent: { left: 720 + level * 360, hanging: 360 }
      }
    }
  }));
}

function orderedLevels(): ILevelsOptions[] {
  const formats = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN];
  return Array.from({ length: 9 }, (_, level) => ({
    level,
    format: formats[level % formats.length]!,
    text: `%${level + 1}.`,
    alignment: AlignmentType.LEFT,
    style: {
      paragraph: {
        indent: { left: 720 + level * 360, hanging: 360 }
      }
    }
  }));
}

function buildMasthead(options: RenderDocxOptions, ctx: RenderContext): BlockChild[] {
  const showTitle = Boolean(options.mdoc.masthead?.title);
  const showDate = Boolean(options.mdoc.masthead?.date);
  const title = showTitle ? (options.title ?? "").trim() : "";
  const subtitle = showTitle ? (options.subtitle ?? "").trim() : "";
  const date = showDate ? (options.date ?? "").trim() : "";
  if (!title && !subtitle && !date) return [];

  const titleSize = lengthToHalfPoints(options.mdoc.typography?.title?.["font-size"], 28);
  const subtitleSize = lengthToHalfPoints(options.mdoc.typography?.subtitle?.["font-size"], 14);
  const out: BlockChild[] = [];
  if (title) {
    out.push(
      new Paragraph({
        spacing: { before: 0, after: subtitle || date ? 80 : 200 },
        children: [new TextRun({ text: title, bold: true, size: titleSize, font: ctx.bodyFont, color: "111827" })]
      })
    );
  }
  if (subtitle) {
    out.push(
      new Paragraph({
        spacing: { before: 0, after: date ? 80 : 200 },
        children: [new TextRun({ text: subtitle, size: subtitleSize, font: ctx.bodyFont, color: "4B5563" })]
      })
    );
  }
  if (date) {
    out.push(
      new Paragraph({
        spacing: { before: 0, after: 200 },
        children: [new TextRun({ text: date, size: 20, font: ctx.bodyFont, color: "667085" })]
      })
    );
  }
  return out;
}

function buildTocBlocks(ast: GenericNode, mdoc: Mdoc, ctx: RenderContext): BlockChild[] {
  if (!mdoc.toc?.enabled) return [];
  const items = collectTocItems(ast, mdoc.toc.depth ?? 3);
  const numbered = Boolean(mdoc.numbering?.headings);
  const out: BlockChild[] = [
    new Paragraph({
      spacing: { before: 0, after: 100 },
      children: [new TextRun({ text: "Contents", bold: true, size: 28, font: ctx.bodyFont, color: "111827" })]
    })
  ];
  if (!items.length) {
    out.push(
      new Paragraph({
        spacing: { before: 0, after: 160 },
        children: [new TextRun({ text: "No headings in this document yet.", italics: true, color: "667085" })]
      })
    );
  } else {
    items.forEach((item, idx) => {
      const label = numbered ? `${item.number} ${item.text}` : item.text;
      const isLast = idx === items.length - 1;
      out.push(
        new Paragraph({
          indent: { left: (item.depth - 1) * 280 },
          spacing: { before: 0, after: isLast ? 180 : 40 },
          border: isLast
            ? { bottom: { style: BorderStyle.SINGLE, size: 4, color: "D0D5DD", space: 8 } }
            : undefined,
          children: [new TextRun({ text: label, font: ctx.bodyFont, color: "1F2937" })]
        })
      );
    });
  }
  return out;
}

export async function renderDocx(options: RenderDocxOptions): Promise<Uint8Array> {
  const prepared = promotePipeParagraphs(resolveImageReferences(options.ast));
  const numberingIndex = buildNumberingIndex(prepared);
  const metrics = pageMetrics(options.mdoc);
  const bodyFont = primaryFontFamily(options.mdoc.typography?.body?.["font-family"]);
  const bodySizeHalfPt = lengthToHalfPoints(options.mdoc.typography?.body?.["font-size"], 11);
  const lineSpacing = parseLineHeight(options.mdoc.typography?.body?.["line-height"]);

  const marginTop = lengthToTwips(options.mdoc.margins?.top, 20);
  const marginRight = lengthToTwips(options.mdoc.margins?.right, 20);
  const marginBottom = lengthToTwips(options.mdoc.margins?.bottom, 20);
  const marginLeft = lengthToTwips(options.mdoc.margins?.left, 25);

  const pageWidthTwips = mmToTwips(metrics.widthMm);
  const pageHeightTwips = mmToTwips(metrics.heightMm);
  const contentWidthTwips = Math.max(2000, pageWidthTwips - marginLeft - marginRight);
  const contentHeightTwips = Math.max(2000, pageHeightTwips - marginTop - marginBottom);
  const contentWidthPx = (contentWidthTwips / TWIPS_PER_INCH) * PX_PER_INCH;
  const maxImageHeightPx = (contentHeightTwips / TWIPS_PER_INCH) * PX_PER_INCH * 0.85;

  const customResolveImage = options.resolveImage;
  const resolveImage = async (url: string): Promise<DocxImageData | null> => {
    if (!url) return null;
    if (customResolveImage) {
      const resolved = await customResolveImage(url).catch(() => null);
      if (resolved) return resolved;
    }
    return decodeRasterDataUrl(url);
  };

  const renderMermaid = async (source: string): Promise<DocxImageData | null> => {
    if (!options.renderMermaid) return null;
    return options.renderMermaid(source).catch(() => null);
  };

  const ctx: RenderContext = {
    mdoc: options.mdoc,
    numberingIndex,
    bodyFont,
    bodySizeHalfPt,
    lineSpacing,
    contentWidthTwips,
    contentWidthPx,
    maxImageHeightPx,
    headingCounters: [0, 0, 0, 0, 0, 0],
    numberedHeadings: Boolean(options.mdoc.numbering?.headings),
    orderedListCount: 0,
    orderedReferences: [],
    resolveImage,
    renderMermaid
  };

  const children: BlockChild[] = [
    ...buildMasthead(options, ctx),
    ...buildTocBlocks(prepared, options.mdoc, ctx),
    ...(await renderBlockNode(prepared, ctx))
  ];
  if (!children.length) children.push(new Paragraph({}));

  const vars = {
    title: options.title ?? "",
    subtitle: options.subtitle ?? "",
    author: options.author ?? "",
    date: options.date ?? "",
    filename: options.filename ?? ""
  };
  const headerPara = buildRunningParagraph(options.mdoc.header, vars, contentWidthTwips, bodyFont);
  const footerPara = buildRunningParagraph(options.mdoc.footer, vars, contentWidthTwips, bodyFont);

  const h1Size = lengthToHalfPoints(options.mdoc.typography?.["heading-1"]?.["font-size"], 20);
  const h2Size = lengthToHalfPoints(options.mdoc.typography?.["heading-2"]?.["font-size"], 16);
  const h3Size = lengthToHalfPoints(options.mdoc.typography?.["heading-3"]?.["font-size"], 14);
  const h4Size = lengthToHalfPoints(options.mdoc.typography?.["heading-4"]?.["font-size"], 12);

  // docx swaps width & height internally when orientation is LANDSCAPE, while
  // pageMetrics() already returned landscape dimensions. Pass portrait dimensions
  // for landscape so OOXML w:pgSz receives the real horizontal width and vertical height.
  const isLandscape = metrics.orientation === "landscape";
  const pageSize = {
    width: isLandscape ? pageHeightTwips : pageWidthTwips,
    height: isLandscape ? pageWidthTwips : pageHeightTwips,
    orientation: isLandscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT
  };

  const doc = new Document({
    title: options.title || undefined,
    creator: options.author || undefined,
    styles: {
      default: {
        document: {
          run: {
            font: bodyFont,
            size: bodySizeHalfPt,
            color: "111827"
          },
          paragraph: {
            spacing: { line: lineSpacing }
          }
        }
      },
      paragraphStyles: [
        {
          id: "Heading1",
          name: "Heading 1",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { font: bodyFont, size: h1Size, bold: true, color: "111827" },
          paragraph: { spacing: { before: 280, after: 120 }, keepNext: true }
        },
        {
          id: "Heading2",
          name: "Heading 2",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { font: bodyFont, size: h2Size, bold: true, color: "111827" },
          paragraph: { spacing: { before: 240, after: 100 }, keepNext: true }
        },
        {
          id: "Heading3",
          name: "Heading 3",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { font: bodyFont, size: h3Size, bold: true, color: "111827" },
          paragraph: { spacing: { before: 200, after: 80 }, keepNext: true }
        },
        {
          id: "Heading4",
          name: "Heading 4",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { font: bodyFont, size: h4Size, bold: true, color: "111827" },
          paragraph: { spacing: { before: 160, after: 60 }, keepNext: true }
        },
        {
          id: "Heading5",
          name: "Heading 5",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { font: bodyFont, size: bodySizeHalfPt, bold: true, color: "111827" },
          paragraph: { spacing: { before: 140, after: 60 }, keepNext: true }
        },
        {
          id: "Heading6",
          name: "Heading 6",
          basedOn: "Normal",
          next: "Normal",
          quickFormat: true,
          run: { font: bodyFont, size: bodySizeHalfPt, bold: true, color: "344054" },
          paragraph: { spacing: { before: 120, after: 40 }, keepNext: true }
        }
      ]
    },
    numbering: {
      config: [
        { reference: BULLET_REF, levels: bulletLevels() },
        ...ctx.orderedReferences.map((reference) => ({ reference, levels: orderedLevels() }))
      ]
    },
    sections: [
      {
        properties: {
          page: {
            size: pageSize,
            margin: {
              top: marginTop,
              right: marginRight,
              bottom: marginBottom,
              left: marginLeft,
              header: mmToTwips(10),
              footer: mmToTwips(10)
            }
          }
        },
        headers: headerPara ? { default: new Header({ children: [headerPara] }) } : undefined,
        footers: footerPara ? { default: new Footer({ children: [footerPara] }) } : undefined,
        children
      }
    ]
  });

  return new Uint8Array(await Packer.toArrayBuffer(doc));
}
