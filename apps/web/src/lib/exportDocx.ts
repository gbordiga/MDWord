import type { DocumentModel } from "@mdword/document-model";
import { renderMermaidSvg } from "@mdword/renderer";
import type { DocxImageData } from "@mdword/renderer/docx";
import {
  displayDocumentTitle,
  documentDate,
  resolveDocumentLanguage,
  resolveExternalImagePath,
  suggestedDocxFileName
} from "@mdword/shared";
import { getHost } from "./host";

function svgNaturalSize(svg: string): { width: number; height: number } {
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i.exec(svg);
  if (vb) {
    const w = Number(vb[1]);
    const h = Number(vb[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return { width: w, height: h };
  }
  const wm = /\bwidth\s*=\s*["']\s*([\d.]+)/i.exec(svg);
  const hm = /\bheight\s*=\s*["']\s*([\d.]+)/i.exec(svg);
  const w = wm ? Number(wm[1]) : 640;
  const h = hm ? Number(hm[1]) : 360;
  return {
    width: Number.isFinite(w) && w > 0 ? w : 640,
    height: Number.isFinite(h) && h > 0 ? h : 360
  };
}

async function rasterizeDataOrBlobUrl(
  src: string,
  fallbackSize?: { width: number; height: number }
): Promise<DocxImageData | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
  const img = new Image();
  const loaded = await new Promise<boolean>((resolve) => {
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = src;
  });
  if (!loaded) return null;
  const widthPx = Math.max(1, Math.round(img.naturalWidth || fallbackSize?.width || 480));
  const heightPx = Math.max(1, Math.round(img.naturalHeight || fallbackSize?.height || 320));
  const scale = fallbackSize ? 2 : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(2400, widthPx * scale);
  canvas.height = Math.min(2400, heightPx * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return null;
  return {
    data: new Uint8Array(await blob.arrayBuffer()),
    type: "png",
    widthPx,
    heightPx
  };
}

async function svgToPng(svg: string): Promise<DocxImageData | null> {
  if (typeof URL === "undefined" || typeof Blob === "undefined") return null;
  const size = svgNaturalSize(svg);
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    return await rasterizeDataOrBlobUrl(url, size);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareDocxBytes(options: {
  model: DocumentModel;
  path: string | null;
  workspaceRoot: string | null;
}): Promise<{ bytes: Uint8Array; suggestedName: string }> {
  const { model, path, workspaceRoot } = options;
  const host = getHost();
  const { decodeRasterDataUrl, renderDocx } = await import("@mdword/renderer/docx");

  const decodeDataUrl = async (dataUrl: string): Promise<DocxImageData | null> => {
    const direct = decodeRasterDataUrl(dataUrl);
    if (direct) return direct;
    if (/^data:image\//i.test(dataUrl)) {
      return rasterizeDataOrBlobUrl(dataUrl);
    }
    return null;
  };

  const resolveImage = async (url: string): Promise<DocxImageData | null> => {
    const trimmed = url.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith("data:")) return decodeDataUrl(trimmed);
    const resolved = resolveExternalImagePath(trimmed, path, workspaceRoot);
    if (!resolved || !host.files.readDataUrl) return null;
    try {
      const dataUrl = await host.files.readDataUrl(resolved);
      return await decodeDataUrl(dataUrl);
    } catch {
      return null;
    }
  };

  const renderMermaid = async (source: string): Promise<DocxImageData | null> => {
    try {
      const svg = await renderMermaidSvg(source, {
        fontSize: model.resolvedMdoc.typography?.body?.["font-size"],
        fontFamily: model.resolvedMdoc.typography?.body?.["font-family"]
      });
      return await svgToPng(svg);
    } catch {
      return null;
    }
  };

  const authorRaw = model.frontmatter.author ?? model.frontmatter.autore;
  const author = Array.isArray(authorRaw)
    ? authorRaw.map((v) => String(v)).join(", ")
    : authorRaw != null
      ? String(authorRaw)
      : "";

  const bytes = await renderDocx({
    ast: model.ast,
    mdoc: model.resolvedMdoc,
    title: displayDocumentTitle(model.frontmatter, path),
    subtitle: String(model.frontmatter.subtitle ?? model.frontmatter.sottotitolo ?? ""),
    author,
    date: documentDate(model.frontmatter),
    language: await resolveDocumentLanguage(model.frontmatter, model.ast),
    filename: path ?? "document.md",
    resolveImage,
    renderMermaid
  });

  return {
    bytes,
    suggestedName: suggestedDocxFileName(model.frontmatter, path)
  };
}
