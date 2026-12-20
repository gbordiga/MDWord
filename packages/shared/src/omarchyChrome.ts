/** Chrome font and text size read from an Omarchy session. */
export interface OmarchyChromeStyle {
  fontFamily: string;
  baseSize: number;
}

export const OMARCHY_CHROME_BASE_SIZE = 12;
export const OMARCHY_CHROME_MIN_SIZE = 9;
export const OMARCHY_CHROME_MAX_SIZE = 20;

const FONT_FAMILY = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,79}$/;

export function isOmarchyChromeFontFamily(value: unknown): value is string {
  return typeof value === "string" && FONT_FAMILY.test(value);
}

export function parseOmarchyChromeStyle(value: unknown): OmarchyChromeStyle | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { fontFamily?: unknown; baseSize?: unknown };
  if (!isOmarchyChromeFontFamily(record.fontFamily)) return null;
  const baseSize = typeof record.baseSize === "number" ? record.baseSize : Number(record.baseSize);
  if (!Number.isInteger(baseSize) || baseSize < OMARCHY_CHROME_MIN_SIZE || baseSize > OMARCHY_CHROME_MAX_SIZE) {
    return null;
  }
  return { fontFamily: record.fontFamily, baseSize };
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
