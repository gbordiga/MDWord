import { isLength, toPx } from "@mdword/shared";

type MermaidApi = {
  initialize: (config: Record<string, unknown>) => void;
  render: (id: string, text: string) => Promise<{ svg: string }>;
};

export interface MermaidRenderOptions {
  /** Document body font size as a CSS length (e.g. "11pt", "16px") or pixel number. */
  fontSize?: string | number;
  /** Document body font family. */
  fontFamily?: string;
}

export const DEFAULT_MERMAID_FONT_SIZE = "11pt";
export const DEFAULT_MERMAID_FONT_FAMILY = "Aptos, Calibri, Carlito, Segoe UI, system-ui, sans-serif";

const PX_RE = /^([0-9]+(?:\.[0-9]+)?)px$/i;
const NUM_RE = /^[0-9]+(?:\.[0-9]+)?$/;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Convert a document font-size setting (pt/mm/cm/in/px/number) into CSS pixels for Mermaid. */
export function resolveMermaidFontSizePx(fontSize?: string | number): number {
  if (typeof fontSize === "number") {
    if (Number.isFinite(fontSize) && fontSize > 0) return round2(fontSize);
  } else if (typeof fontSize === "string") {
    const trimmed = fontSize.trim();
    if (isLength(trimmed)) {
      const px = toPx(trimmed);
      if (Number.isFinite(px) && px > 0) return round2(px);
    }
    const pxMatch = PX_RE.exec(trimmed);
    if (pxMatch) {
      const px = Number(pxMatch[1]);
      if (Number.isFinite(px) && px > 0) return round2(px);
    }
    if (NUM_RE.test(trimmed)) {
      const px = Number(trimmed);
      if (Number.isFinite(px) && px > 0) return round2(px);
    }
  }
  return round2(toPx(DEFAULT_MERMAID_FONT_SIZE));
}

let mermaidApi: MermaidApi | null = null;
let mermaidLoading: Promise<MermaidApi> | null = null;
let renderSerial = 0;
let renderQueue: Promise<void> = Promise.resolve();

async function loadMermaid(): Promise<MermaidApi> {
  if (mermaidApi) return mermaidApi;
  if (!mermaidLoading) {
    mermaidLoading = import("mermaid")
      .then((mod) => {
        const mermaid = (mod as { default?: MermaidApi }).default ?? (mod as unknown as MermaidApi);
        mermaidApi = mermaid;
        return mermaid;
      })
      .catch((error) => {
        mermaidLoading = null;
        throw error;
      });
  }
  return mermaidLoading;
}

export async function renderMermaidSvg(
  source: string,
  options?: MermaidRenderOptions
): Promise<string> {
  const text = source.trim();
  if (!text) throw new Error("Empty Mermaid diagram");
  const run = async (): Promise<string> => {
    const mermaid = await loadMermaid();
    const fontSizePx = resolveMermaidFontSizePx(options?.fontSize);
    const fontFamily = options?.fontFamily?.trim() || DEFAULT_MERMAID_FONT_FAMILY;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "neutral",
      fontFamily,
      fontSize: fontSizePx,
      themeVariables: {
        fontFamily,
        fontSize: `${fontSizePx}px`
      }
    });
    renderSerial += 1;
    const id = `mdword-mermaid-${renderSerial}`;
    const { svg } = await mermaid.render(id, text);
    return svg;
  };
  const task = renderQueue.then(run, run);
  renderQueue = task.then(
    () => undefined,
    () => undefined
  );
  return task;
}

export async function hydrateMermaidHtml(
  html: string,
  options?: MermaidRenderOptions
): Promise<string> {
  if (typeof DOMParser === "undefined") return html;
  if (!html.includes("md-mermaid")) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const blocks = [...doc.querySelectorAll("figure.md-mermaid")];
  if (!blocks.length) return html;
  for (const block of blocks) {
    const pre = block.querySelector("pre");
    const source = pre?.textContent ?? "";
    if (!source.trim()) continue;
    try {
      block.innerHTML = await renderMermaidSvg(source, options);
      block.classList.add("md-mermaid-ready");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid Mermaid diagram";
      const err = doc.createElement("p");
      err.className = "md-mermaid-error";
      err.textContent = message;
      block.prepend(err);
    }
  }
  const doctype = /<!doctype/i.test(html) ? "<!DOCTYPE html>\n" : "";
  return `${doctype}${doc.documentElement.outerHTML}`;
}

export function mermaidFigureHtml(source: string, captionHtml = ""): string {
  const escaped = source
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<figure class="md-mermaid"><pre class="mermaid">${escaped}</pre>${captionHtml ? `<figcaption>${captionHtml}</figcaption>` : ""}</figure>`;
}
