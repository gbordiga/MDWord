export type OmarchyThemeMode = "light" | "dark";

/** Validated window palette derived from Omarchy's `colors.toml`. */
export interface OmarchyWindowTheme {
  mode: OmarchyThemeMode;
  background: string;
  darkBackground: string;
  darkerBackground: string;
  lighterBackground: string;
  foreground: string;
  darkForeground: string;
  muted: string;
  accent: string;
  selection: string;
  red: string;
  green: string;
  yellow: string;
  orange: string;
  onAccent: string;
}

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function isOmarchyHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value);
}

function expandHex(value: string): string {
  const hex = value.slice(1);
  if (hex.length === 3) {
    return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`.toLowerCase();
  }
  return `#${hex.toLowerCase()}`;
}

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
}

function luminance(hex: string): number {
  const linear = [0, 1, 2].map((index) => {
    const value = channel(hex, index);
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrastRatio(left: string, right: string): number {
  const lighter = Math.max(luminance(left), luminance(right));
  const darker = Math.min(luminance(left), luminance(right));
  return (lighter + 0.05) / (darker + 0.05);
}

function contrastInk(background: string, light: string, dark: string): string {
  return contrastRatio(background, dark) >= contrastRatio(background, light) ? dark : light;
}

function mixHex(from: string, to: string, amount: number): string {
  const mixed = [0, 1, 2].map((index) => {
    const start = Number.parseInt(from.slice(1 + index * 2, 3 + index * 2), 16);
    const end = Number.parseInt(to.slice(1 + index * 2, 3 + index * 2), 16);
    return Math.round(start + (end - start) * amount)
      .toString(16)
      .padStart(2, "0");
  });
  return `#${mixed.join("")}`;
}

/** Secondary labels need more contrast than a theme's comment color. */
function readableMuted(foreground: string, surfaces: string[], candidate: string): string {
  const readable = (color: string) => surfaces.every((surface) => contrastRatio(color, surface) >= 4.5);
  if (readable(candidate)) return candidate;
  for (const amount of [0.28, 0.42, 0.56, 0.7, 0.84]) {
    const mixed = mixHex(candidate, foreground, amount);
    if (readable(mixed)) return mixed;
  }
  return foreground;
}

function readColor(colors: Record<string, string>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = colors[key];
    if (isOmarchyHexColor(value)) return expandHex(value);
  }
  return undefined;
}

/** Parse the flat `key = "value"` form Omarchy writes in `colors.toml`. */
export function parseOmarchyColorsToml(source: string): Record<string, string> {
  const colors: Record<string, string> = {};
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/#(?![0-9a-fA-F]{3,8}\b).*$/, "").trim();
    if (!line || line.startsWith("[")) continue;
    const match = /^([A-Za-z0-9_]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s#]+))\s*$/.exec(line);
    if (!match) continue;
    const key = match[1]!;
    const value = (match[2] ?? match[3] ?? match[4] ?? "").trim();
    if (value) colors[key] = value;
  }
  return colors;
}

export function omarchyWindowThemeFromColors(colors: Record<string, string>): OmarchyWindowTheme | null {
  const background = readColor(colors, "background", "bg", "color0");
  const foreground = readColor(colors, "foreground", "fg", "color7");
  const accent = readColor(colors, "accent", "color4", "blue");
  if (!background || !foreground || !accent) return null;

  const darkBackground = readColor(colors, "dark_background", "dark_bg") ?? background;
  const darkerBackground = readColor(colors, "darker_background", "darker_bg") ?? darkBackground;
  const lighterBackground = readColor(colors, "lighter_background", "lighter_bg") ?? background;
  const darkForeground = readableMuted(
    foreground,
    [background, lighterBackground],
    readColor(colors, "dark_foreground", "dark_fg", "light_foreground", "light_fg") ?? foreground
  );
  const muted = readColor(colors, "muted", "color8") ?? darkForeground;
  const selection = readColor(colors, "selection") ?? lighterBackground;
  const red = readColor(colors, "red", "color1") ?? "#b42318";
  const green = readColor(colors, "green", "color2") ?? "#1f7a46";
  const yellow = readColor(colors, "yellow", "color3") ?? "#b54708";
  const orange = readColor(colors, "orange") ?? yellow;
  const modeValue = colors.mode?.trim().toLowerCase();
  const mode: OmarchyThemeMode =
    modeValue === "light" || modeValue === "dark" ? modeValue : luminance(background) < 0.45 ? "dark" : "light";

  return {
    mode,
    background,
    darkBackground,
    darkerBackground,
    lighterBackground,
    foreground,
    darkForeground,
    muted,
    accent,
    selection,
    red,
    green,
    yellow,
    orange,
    onAccent: contrastInk(accent, "#ffffff", "#111111")
  };
}

export function parseOmarchyWindowTheme(value: unknown): OmarchyWindowTheme | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const mode = input.mode === "light" || input.mode === "dark" ? input.mode : null;
  if (!mode) return null;
  const keys = [
    "background",
    "darkBackground",
    "darkerBackground",
    "lighterBackground",
    "foreground",
    "darkForeground",
    "muted",
    "accent",
    "selection",
    "red",
    "green",
    "yellow",
    "orange",
    "onAccent"
  ] as const;
  const theme = { mode } as OmarchyWindowTheme;
  for (const key of keys) {
    const color = input[key];
    if (!isOmarchyHexColor(color)) return null;
    theme[key] = expandHex(color);
  }
  return theme;
}

/** CSS variables for the window chrome. The document page keeps its own paper colors. */
export function omarchyThemeCssVars(theme: OmarchyWindowTheme): Record<string, string> {
  return {
    "--md-bg": theme.darkerBackground,
    "--md-surface": theme.lighterBackground,
    "--md-chrome": theme.background,
    "--md-ink": theme.foreground,
    "--md-muted": theme.darkForeground,
    "--md-line": theme.muted,
    "--md-accent": theme.accent,
    "--md-selection": theme.selection,
    "--md-danger": theme.red,
    "--md-success": theme.green,
    "--md-warning": theme.yellow,
    "--md-orange": theme.orange,
    "--md-on-accent": theme.onAccent,
    "--md-soft": theme.selection
  };
}
