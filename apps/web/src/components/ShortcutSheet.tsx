"use client";

import {
  Bold,
  Code,
  Command,
  FilePlus,
  FolderOpen,
  FolderTree,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Italic,
  Keyboard,
  Link as LinkIcon,
  List,
  ListOrdered,
  Printer,
  Quote,
  Redo2,
  Replace,
  RotateCcw,
  Save,
  SaveAll,
  Search,
  Sparkles,
  SquareCode,
  Strikethrough,
  Subscript,
  Superscript,
  Type,
  Underline as UnderlineIcon,
  Undo2,
  ZoomIn,
  ZoomOut,
  type LucideIcon
} from "lucide-react";
import { Dialog } from "./Dialog";
import { formatShortcut, shortcutSheet, type ShortcutSheetId } from "@/lib/shortcuts";

/** Same lucide icons as the ribbon, menus, and top bar. */
const SHORTCUT_ICONS: Record<ShortcutSheetId, LucideIcon> = {
  new: FilePlus,
  open: FolderOpen,
  openProject: FolderTree,
  save: Save,
  saveAs: SaveAll,
  print: Printer,
  undo: Undo2,
  redo: Redo2,
  redoY: Redo2,
  find: Search,
  replace: Replace,
  link: LinkIcon,
  bold: Bold,
  italic: Italic,
  underline: UnderlineIcon,
  strike: Strikethrough,
  code: Code,
  subscript: Subscript,
  superscript: Superscript,
  bulletList: List,
  orderedList: ListOrdered,
  quote: Quote,
  codeBlock: SquareCode,
  paragraph: Type,
  heading1: Heading1,
  heading2: Heading2,
  heading3: Heading3,
  heading4: Heading4,
  heading1Mod: Heading1,
  heading2Mod: Heading2,
  palette: Command,
  assistant: Sparkles,
  uiLarger: ZoomIn,
  uiSmaller: ZoomOut,
  uiReset: RotateCcw,
  helpF1: Keyboard,
  helpSlash: Keyboard
};

export function ShortcutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows = shortcutSheet();
  const groups = [...new Set(rows.map((row) => row.group))];
  return (
    <Dialog open={open} title="Keyboard shortcuts" onClose={onClose} testId="shortcut-sheet">
      <div className="flex flex-col gap-4">
        {groups.map((group) => (
          <section key={group}>
            <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-[#6e6e6e]">{group}</h3>
            <dl className="divide-y divide-[#f0f0f0]">
              {rows
                .filter((row) => row.group === group)
                .map((row) => {
                  const Icon = SHORTCUT_ICONS[row.id];
                  return (
                    <div key={row.id} className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                      <dt className="flex min-w-0 items-center gap-2 text-[#2b2b2b]">
                        <Icon size={16} aria-hidden className="shrink-0 text-[#6e6e6e]" />
                        <span className="truncate">{row.label}</span>
                      </dt>
                      <dd className="shrink-0 font-medium text-[#404040]">{formatShortcut(row.keys)}</dd>
                    </div>
                  );
                })}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
