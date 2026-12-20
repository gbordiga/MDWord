/** Chrome font, source font, and text size read from an Omarchy session. */
export interface OmarchyChromeStyle {
  /** Proportional interface family for the window chrome. */
  fontFamily: string;
  /** Monospace family for Source. Null when fontconfig has no match. */
  sourceFontFamily: string | null;
  baseSize: number;
}

export const OMARCHY_CHROME_FALLBACK_FONT = "Adwaita Sans";

export const OMARCHY_CHROME_BASE_SIZE = 12;
export const OMARCHY_CHROME_MIN_SIZE = 9;
export const OMARCHY_CHROME_MAX_SIZE = 20;

const FONT_FAMILY = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,79}$/;

export function isOmarchyChromeFontFamily(value: unknown): value is string {
  return typeof value === "string" && FONT_FAMILY.test(value);
}

export function parseOmarchyChromeStyle(value: unknown): OmarchyChromeStyle | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { fontFamily?: unknown; sourceFontFamily?: unknown; baseSize?: unknown };
  if (!isOmarchyChromeFontFamily(record.fontFamily)) return null;
  let sourceFontFamily: string | null = null;
  if (record.sourceFontFamily != null) {
    if (!isOmarchyChromeFontFamily(record.sourceFontFamily)) return null;
    sourceFontFamily = record.sourceFontFamily;
  }
  const baseSize = typeof record.baseSize === "number" ? record.baseSize : Number(record.baseSize);
  if (!Number.isInteger(baseSize) || baseSize < OMARCHY_CHROME_MIN_SIZE || baseSize > OMARCHY_CHROME_MAX_SIZE) {
    return null;
  }
  return { fontFamily: record.fontFamily, sourceFontFamily, baseSize };
}

const GTK_FONT_STYLE = new Set([
  "normal",
  "regular",
  "oblique",
  "italic",
  "bold",
  "ultralight",
  "light",
  "medium",
  "semibold",
  "demibold",
  "extrabold",
  "ultrabold",
  "black",
  "thin",
  "heavy",
  "condensed",
  "expanded"
]);

/** Family name from a GTK `font-name` value such as `'Adwaita Sans 11'`. */
export function parseGtkFontFamily(value: string): string | null {
  let text = value.trim();
  if (text.length >= 2) {
    const quote = text[0];
    if ((quote === "'" || quote === '"') && text.endsWith(quote)) text = text.slice(1, -1).trim();
  }
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  if (/^\d+(?:\.\d+)?$/.test(parts[parts.length - 1]!)) parts.pop();
  while (parts.length > 1 && GTK_FONT_STYLE.has(parts[parts.length - 1]!.toLowerCase())) parts.pop();
  const family = parts.join(" ");
  return isOmarchyChromeFontFamily(family) ? family : null;
}

/** `omarchy display text size` uses 12px as the desktop default. */
export function omarchyChromeScale(baseSize: number): number {
  return Math.round((baseSize / OMARCHY_CHROME_BASE_SIZE) * 1000) / 1000;
}

function stripTomlComment(line: string): string {
  const hash = line.indexOf("#");
  return (hash === -1 ? line : line.slice(0, hash)).trim();
}

/** Read `[font] base-size` from an Omarchy `shell.toml`. */
export function parseOmarchyShellBaseSize(source: string): number | null {
  let inFont = false;
  for (const raw of source.split(/\r?\n/)) {
    const line = stripTomlComment(raw);
    if (!line) continue;
    if (line.startsWith("[")) {
      inFont = line === "[font]";
      continue;
    }
    if (!inFont) continue;
    const match = /^base-size\s*=\s*(\d+)\s*$/.exec(line);
    if (!match) continue;
    const size = Number(match[1]);
    if (size >= OMARCHY_CHROME_MIN_SIZE && size <= OMARCHY_CHROME_MAX_SIZE) return size;
    return null;
  }
  return null;
}
