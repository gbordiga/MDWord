import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "@mdword/myst-parser";
import { decodeRasterDataUrl, readImageDimensions, renderDocx } from "./docx";

/** Minimal ZIP reader for verifying generated OOXML archives in tests. */
function readZipEntries(bytes: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries: Record<string, Uint8Array> = {};
  // Locate End of Central Directory (0x06054b50)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  expect(eocd).toBeGreaterThanOrEqual(0);
  const total = view.getUint16(eocd + 10, true);
  let ptr = view.getUint32(eocd + 16, true);
  for (let n = 0; n < total; n += 1) {
    expect(view.getUint32(ptr, true)).toBe(0x02014b50);
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = bytes.subarray(dataStart, dataStart + compSize);
    entries[name] = method === 0 ? raw : new Uint8Array(inflateRawSync(raw));
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

const textOf = (entries: Record<string, Uint8Array>, name: string): string =>
  new TextDecoder().decode(entries[name] ?? new Uint8Array());

// Valid 1x1 red PNG
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("DOCX export", () => {
  it("generates a valid OOXML package with headings, formatting, lists, tables, callouts, and page breaks", async () => {
    const md = [
      "# Main Heading",
      "",
      "Paragraph with **bold**, *italic*, `code`, and [link](https://example.com).",
      "",
      "- Bullet one",
      "  - Nested bullet",
      "1. First item",
      "2. Second item",
      "- [x] Done task",
      "- [ ] Open task",
      "",
      "> Quoted text",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "| Name | Value |",
      "| --- | ---: |",
      "| Alpha | 42 |",
      "",
      ":::{note}",
      "Remember this.",
      ":::",
      "",
      ":::{page-break}",
      ":::",
      "",
      "## Second Section"
    ].join("\n");

    const parsed = parseMarkdown(md);
    const bytes = await renderDocx({
      ast: parsed.ast,
      mdoc: {
        version: 1,
        page: { size: "A4", orientation: "portrait" },
        margins: { top: "20mm", right: "20mm", bottom: "20mm", left: "25mm" },
        header: { left: "{{title}}", right: "{{date}}" },
        footer: { right: "Page {{page}} / {{pages}}" },
        numbering: { headings: true },
        toc: { enabled: true, depth: 3 },
        masthead: { title: true, date: true }
      },
      title: "Audit report",
      subtitle: "Q4 summary",
      author: "Giacomo",
      date: "2026-12-04",
      filename: "audit.md"
    });

    // ZIP signature
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const entries = readZipEntries(bytes);
    expect(entries["[Content_Types].xml"]).toBeDefined();
    expect(entries["word/document.xml"]).toBeDefined();

    const docXml = textOf(entries, "word/document.xml");
    expect(docXml).toContain("Audit report");
    expect(docXml).toContain("Q4 summary");
    expect(docXml).toContain("2026-12-04");
    expect(docXml).toContain("Contents");
    expect(docXml).toContain("1. ");
    expect(docXml).toContain("Main Heading");
    expect(docXml).toContain("1.1 ");
    expect(docXml).toContain("Second Section");
    expect(docXml).toContain("bold");
    expect(docXml).toContain("italic");
    expect(docXml).toContain("Bullet one");
    expect(docXml).toContain("Nested bullet");
    expect(docXml).toContain("First item");
    expect(docXml).toContain("☑ ");
    expect(docXml).toContain("☐ ");
    expect(docXml).toContain("Quoted text");
    expect(docXml).toContain("const x = 1;");
    expect(docXml).toContain("Alpha");
    expect(docXml).toContain("42");
    expect(docXml).toContain("Remember this.");
    expect(docXml).toContain('w:type="page"');

    // External hyperlink relationship
    const relsXml = textOf(entries, "word/_rels/document.xml.rels");
    expect(relsXml).toContain("https://example.com");

    // Running header and footer with native PAGE and NUMPAGES fields
    const headerEntry = Object.keys(entries).find((k) => /^word\/header\d+\.xml$/.test(k));
    const footerEntry = Object.keys(entries).find((k) => /^word\/footer\d+\.xml$/.test(k));
    expect(headerEntry).toBeDefined();
    expect(footerEntry).toBeDefined();
    const headerXml = textOf(entries, headerEntry!);
    const footerXml = textOf(entries, footerEntry!);
    expect(headerXml).toContain("Audit report");
    expect(headerXml).toContain("2026-12-04");
    expect(footerXml).toContain("PAGE");
    expect(footerXml).toContain("NUMPAGES");
  });

  it("embeds base64 PNG images with real dimensions and preserves landscape page orientation", async () => {
    const decoded = decodeRasterDataUrl(TINY_PNG_DATA_URL);
    expect(decoded).not.toBeNull();
    expect(decoded?.type).toBe("png");
    expect(readImageDimensions(decoded!.data, "png")).toEqual({ widthPx: 1, heightPx: 1 });

    const md = `![Pixel](${TINY_PNG_DATA_URL})\n`;
    const parsed = parseMarkdown(md);
    const bytes = await renderDocx({
      ast: parsed.ast,
      mdoc: {
        version: 1,
        page: { size: "A4", orientation: "landscape" }
      },
      title: "Landscape"
    });
    const entries = readZipEntries(bytes);
    const mediaKeys = Object.keys(entries).filter((k) => k.startsWith("word/media/"));
    expect(mediaKeys.length).toBe(1);

    const docXml = textOf(entries, "word/document.xml");
    // A4 landscape must have width > height in w:pgSz (297mm = 16838 twips, 210mm = 11906 twips)
    const pgSz = /<w:pgSz\b[^>]*>/.exec(docXml)?.[0] ?? "";
    expect(pgSz).toContain('w:orient="landscape"');
    const w = Number(/w:w="(\d+)"/.exec(pgSz)?.[1] ?? 0);
    const h = Number(/w:h="(\d+)"/.exec(pgSz)?.[1] ?? 0);
    expect(w).toBeGreaterThan(h);
    expect(w).toBeGreaterThan(16_000);
    expect(h).toBeLessThan(12_500);
  });

  it("renders Mermaid via callback when provided and falls back to code box when unavailable", async () => {
    const parsed = parseMarkdown("```mermaid\ngraph TD\n  A --> B\n```\n");
    const png = decodeRasterDataUrl(TINY_PNG_DATA_URL)!;

    const withImage = await renderDocx({
      ast: parsed.ast,
      mdoc: { version: 1 },
      renderMermaid: async () => png
    });
    const entriesWithImage = readZipEntries(withImage);
    expect(Object.keys(entriesWithImage).some((k) => k.startsWith("word/media/"))).toBe(true);

    const fallback = await renderDocx({
      ast: parsed.ast,
      mdoc: { version: 1 }
    });
    const docXml = textOf(readZipEntries(fallback), "word/document.xml");
    expect(docXml).toContain("A --&gt; B");
  });

  it("handles an empty document without producing invalid OOXML", async () => {
    const parsed = parseMarkdown("");
    const bytes = await renderDocx({ ast: parsed.ast, mdoc: { version: 1 } });
    const entries = readZipEntries(bytes);
    expect(entries["word/document.xml"]).toBeDefined();
  });
});
