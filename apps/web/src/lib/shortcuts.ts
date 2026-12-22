/** Keyboard shortcuts of the app. One table drives the key handler, the toolbar tooltips, and the shortcut sheet. */
export type ShortcutId =
  | "bold" | "italic" | "underline" | "strike" | "code" | "subscript" | "superscript"
  | "bulletList" | "orderedList" | "quote" | "codeBlock" | "link"
  | "paragraph" | "heading1" | "heading2" | "heading3" | "heading4"
  | "undo" | "redo" | "save" | "saveAs" | "new" | "open" | "openProject" | "print" | "find" | "palette" | "assistant";

export type ShortcutGroup = "File" | "Edit" | "Format" | "View" | "Help";

/** Extra sheet rows that are not in SHORTCUTS, such as Ctrl+Y redo and help keys. */
export type ShortcutSheetExtraId =
  | "redoY"
  | "replace"
  | "heading1Mod"
  | "heading2Mod"
  | "uiLarger"
  | "uiSmaller"
  | "uiReset"
  | "helpF1"
  | "helpSlash";

export type ShortcutSheetId = ShortcutId | ShortcutSheetExtraId;

export interface ShortcutSheetRow {
  id: ShortcutSheetId;
  group: ShortcutGroup;
  label: string;
  keys: string[];
}

interface Shortcut {
  /** KeyboardEvent.code, so Alt and non-US layouts do not change the match. */
  code: string;
  shift?: boolean;
  alt?: boolean;
  /** Text shown in the tooltip for the key. */
  key: string;
}

export const SHORTCUTS: Record<ShortcutId, Shortcut> = {
  bold: { code: "KeyB", key: "B" },
  italic: { code: "KeyI", key: "I" },
  underline: { code: "KeyU", key: "U" },
  strike: { code: "KeyX", shift: true, key: "X" },
  code: { code: "KeyE", key: "E" },
  subscript: { code: "Comma", key: "," },
  superscript: { code: "Period", key: "." },
  bulletList: { code: "Digit8", shift: true, key: "8" },
  orderedList: { code: "Digit7", shift: true, key: "7" },
  quote: { code: "KeyB", shift: true, key: "B" },
  codeBlock: { code: "KeyC", alt: true, key: "C" },
  link: { code: "KeyK", key: "K" },
  paragraph: { code: "Digit0", alt: true, key: "0" },
  heading1: { code: "Digit1", alt: true, key: "1" },
  heading2: { code: "Digit2", alt: true, key: "2" },
  heading3: { code: "Digit3", alt: true, key: "3" },
  heading4: { code: "Digit4", alt: true, key: "4" },
  undo: { code: "KeyZ", key: "Z" },
  redo: { code: "KeyZ", shift: true, key: "Z" },
  save: { code: "KeyS", key: "S" },
  saveAs: { code: "KeyS", shift: true, key: "S" },
  new: { code: "KeyN", key: "N" },
  openProject: { code: "KeyO", shift: true, key: "O" },
  open: { code: "KeyO", key: "O" },
  print: { code: "KeyP", key: "P" },
  find: { code: "KeyF", key: "F" },
  palette: { code: "KeyP", shift: true, key: "P" },
  assistant: { code: "KeyJ", key: "J" }
};

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

const SHORTCUT_LABELS: Record<ShortcutId, { group: ShortcutGroup; label: string }> = {
  new: { group: "File", label: "New" },
  open: { group: "File", label: "Open" },
  openProject: { group: "File", label: "Open folder" },
  save: { group: "File", label: "Save" },
  saveAs: { group: "File", label: "Save as" },
  print: { group: "File", label: "Print" },
  undo: { group: "Edit", label: "Undo" },
  redo: { group: "Edit", label: "Redo" },
  find: { group: "Edit", label: "Find" },
  link: { group: "Edit", label: "Insert link" },
  palette: { group: "View", label: "Command palette" },
  assistant: { group: "View", label: "Assistant" },
  bold: { group: "Format", label: "Bold" },
  italic: { group: "Format", label: "Italic" },
  underline: { group: "Format", label: "Underline" },
  strike: { group: "Format", label: "Strikethrough" },
  code: { group: "Format", label: "Inline code" },
  subscript: { group: "Format", label: "Subscript" },
  superscript: { group: "Format", label: "Superscript" },
  bulletList: { group: "Format", label: "Bullet list" },
  orderedList: { group: "Format", label: "Numbered list" },
  quote: { group: "Format", label: "Quote" },
  codeBlock: { group: "Format", label: "Code block" },
  paragraph: { group: "Format", label: "Body" },
  heading1: { group: "Format", label: "Heading 1" },
  heading2: { group: "Format", label: "Heading 2" },
  heading3: { group: "Format", label: "Heading 3" },
  heading4: { group: "Format", label: "Heading 4" }
};

const SHEET_ORDER: ShortcutId[] = [
  "new", "open", "openProject", "save", "saveAs", "print",
  "undo", "redo", "find", "link",
  "bold", "italic", "underline", "strike", "code", "subscript", "superscript",
  "bulletList", "orderedList", "quote", "codeBlock",
  "paragraph", "heading1", "heading2", "heading3", "heading4",
  "palette", "assistant"
];

function modKeys(mac: boolean, parts: string[]): string[] {
  return mac ? parts.map((part) => (part === "Ctrl" ? "⌘" : part === "Shift" ? "⇧" : part === "Alt" ? "⌥" : part)) : parts;
}

/** Key chips for a tooltip, for example ["Ctrl", "Shift", "X"] or ["⌘", "⇧", "X"]. */
export function shortcutKeys(id: ShortcutId): string[] {
  const s = SHORTCUTS[id];
  if (isMac()) return [...(s.alt ? ["⌥"] : []), ...(s.shift ? ["⇧"] : []), "⌘", s.key];
  return ["Ctrl", ...(s.alt ? ["Alt"] : []), ...(s.shift ? ["Shift"] : []), s.key];
}

/** Rows for the shortcut sheet and the README table. */
export function shortcutSheet(mac = isMac()): ShortcutSheetRow[] {
  const rows: ShortcutSheetRow[] = SHEET_ORDER.map((id) => ({
    id,
    group: SHORTCUT_LABELS[id].group,
    label: SHORTCUT_LABELS[id].label,
    keys: mac
      ? [...(SHORTCUTS[id].alt ? ["⌥"] : []), ...(SHORTCUTS[id].shift ? ["⇧"] : []), "⌘", SHORTCUTS[id].key]
      : ["Ctrl", ...(SHORTCUTS[id].alt ? ["Alt"] : []), ...(SHORTCUTS[id].shift ? ["Shift"] : []), SHORTCUTS[id].key]
  }));
  rows.push(
    { id: "redoY", group: "Edit", label: "Redo", keys: modKeys(mac, ["Ctrl", "Y"]) },
    { id: "replace", group: "Edit", label: "Replace", keys: modKeys(mac, ["Ctrl", "H"]) },
    { id: "heading1Mod", group: "Format", label: "Heading 1", keys: modKeys(mac, ["Ctrl", "1"]) },
    { id: "heading2Mod", group: "Format", label: "Heading 2", keys: modKeys(mac, ["Ctrl", "2"]) },
    { id: "uiLarger", group: "View", label: "Larger interface", keys: modKeys(mac, ["Ctrl", "+"]) },
    { id: "uiSmaller", group: "View", label: "Smaller interface", keys: modKeys(mac, ["Ctrl", "-"]) },
    { id: "uiReset", group: "View", label: "Reset interface size", keys: modKeys(mac, ["Ctrl", "0"]) },
    { id: "helpF1", group: "Help", label: "Keyboard shortcuts", keys: ["F1"] },
    { id: "helpSlash", group: "Help", label: "Keyboard shortcuts", keys: modKeys(mac, ["Ctrl", "?"]) }
  );
  return rows;
}

export function formatShortcut(keys: string[]): string {
  return keys.join("+");
}

/** F1, or Ctrl/Cmd with ? or /. Match the typed character: Slash is "-" on Italian and German layouts. */
export function isShortcutHelpKey(event: {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): boolean {
  if (event.key === "F1" && !event.ctrlKey && !event.metaKey && !event.altKey) return true;
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  if (event.key === "?") return true;
  // Ctrl+Shift+7 types "/" on Italian, and that combo is numbered list.
  return event.key === "/" && event.code !== "Digit7";
}

export function matchShortcut(e: KeyboardEvent): ShortcutId | null {
  if (!(e.metaKey || e.ctrlKey)) return null;
  for (const id of Object.keys(SHORTCUTS) as ShortcutId[]) {
    const s = SHORTCUTS[id];
    if (e.code === s.code && e.shiftKey === Boolean(s.shift) && e.altKey === Boolean(s.alt)) return id;
  }
  return null;
}
