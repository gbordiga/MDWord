"use client";

import { Command } from "cmdk";
import {
  Code,
  Copy,
  FileCheck2,
  FileDiff,
  Palette,
  FileDown,
  FilePlus,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Keyboard,
  Link as LinkIcon,
  Link2,
  Printer,
  Save,
  Search,
  Sparkles,
  Table as TableIcon,
  type LucideIcon
} from "lucide-react";
import { useApp } from "@/lib/store";
import { assistantSupported } from "@/lib/assistant/store";
import { shortcutKeys, type ShortcutId } from "@/lib/shortcuts";
import { useMarkdownAssociation } from "./MarkdownAssociationControl";
import { useEditorUi } from "@/lib/editorUi";
import { copyDiagnostics } from "@/lib/diagnostics";

const ITEM_CLASS =
  "flex items-center gap-2 rounded-lg px-3 py-3 text-[15px] data-[selected=true]:bg-[#ececec] chrome-desktop:py-2 chrome-desktop:text-[13px]";

function PaletteItem({
  icon: Icon,
  label,
  shortcut,
  keys,
  onSelect
}: {
  icon: LucideIcon;
  label: string;
  shortcut?: ShortcutId;
  keys?: string[];
  onSelect: () => void;
}) {
  const chips = keys ?? (shortcut ? shortcutKeys(shortcut) : []);
  return (
    <Command.Item value={label} onSelect={onSelect} className={ITEM_CLASS}>
      <Icon size={16} aria-hidden className="shrink-0 text-[#6e6e6e]" />
      <span className="min-w-0 flex-1">{label}</span>
      {chips.length ? (
        <span className="flex shrink-0 items-center gap-0.5" aria-label={chips.join("+")}>
          {chips.map((k, i) => (
            <kbd
              key={i}
              className="rounded border border-[#e7e7e7] bg-[#f5f5f5] px-1 font-sans text-[11px] font-medium text-[#6e6e6e]"
            >
              {k}
            </kbd>
          ))}
        </span>
      ) : null}
    </Command.Item>
  );
}

export function CommandPalette({
  onInsert,
  onShortcuts
}: {
  onInsert: (kind: string) => void;
  onShortcuts: () => void;
}) {
  const open = useApp((s) => s.paletteOpen);
  const setPalette = useApp((s) => s.setPalette);
  const actions = useApp();
  const { confirmIfDirty } = useEditorUi();
  const markdownAssociation = useMarkdownAssociation();
  if (!open) return null;

  const close = () => setPalette(false);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/20 pt-[env(safe-area-inset-top)]"
      onClick={() => setPalette(false)}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      data-testid="command-palette"
    >
      <Command
        className="md-ui-scale mx-auto mt-0 flex w-full flex-col overflow-hidden bg-white shadow-page chrome-mobile:h-[var(--app-height,100dvh)] chrome-mobile:rounded-none chrome-desktop:mt-[18vh] chrome-desktop:w-[min(560px,92vw)] chrome-desktop:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <Command.Input
          autoFocus
          placeholder="Type a command…"
          className="w-full border-b border-[#e7e7e7] px-4 py-3 text-[16px] outline-hidden chrome-desktop:text-[15px]"
        />
        <Command.List className="min-h-0 flex-1 overflow-auto p-2 chrome-desktop:max-h-[min(24rem,calc(var(--app-height,100dvh)-5rem))] chrome-desktop:flex-none">
          <PaletteItem
            icon={FilePlus}
            label="New"
            shortcut="new"
            onSelect={() => {
              close();
              confirmIfDirty(() => actions.newDocument());
            }}
          />
          <PaletteItem
            icon={FolderOpen}
            label="Open"
            shortcut="open"
            onSelect={() => {
              close();
              void actions.openFile();
            }}
          />
          <PaletteItem
            icon={Save}
            label="Save"
            shortcut="save"
            onSelect={() => {
              void actions.saveFile();
              close();
            }}
          />
          <PaletteItem
            icon={Code}
            label="Toggle source"
            onSelect={() => {
              actions.setView("source");
              close();
            }}
          />
          <PaletteItem
            icon={FileDiff}
            label="Toggle change bars"
            onSelect={() => {
              actions.setShowChangeBars(!actions.showChangeBars);
              close();
            }}
          />
          <PaletteItem
            icon={Palette}
            label="Toggle theme page"
            onSelect={() => {
              actions.setThemePage(!actions.themePage);
              close();
            }}
          />
          {assistantSupported() ? (
            <PaletteItem
              icon={Sparkles}
              label="Toggle assistant"
              shortcut="assistant"
              onSelect={() => {
                actions.showRightPanel("assistant");
                close();
              }}
            />
          ) : null}
          <PaletteItem
            icon={Search}
            label="Find in document"
            shortcut="find"
            onSelect={() => {
              actions.setFind(true);
              close();
            }}
          />
          <PaletteItem
            icon={Keyboard}
            label="Keyboard shortcuts"
            keys={["F1"]}
            onSelect={() => {
              close();
              onShortcuts();
            }}
          />
          <PaletteItem
            icon={LinkIcon}
            label="Insert link"
            shortcut="link"
            onSelect={() => {
              onInsert("link");
              close();
            }}
          />
          <PaletteItem
            icon={TableIcon}
            label="Insert table"
            onSelect={() => {
              onInsert("table");
              close();
            }}
          />
          <PaletteItem
            icon={ImageIcon}
            label="Insert figure"
            onSelect={() => {
              onInsert("figure");
              close();
            }}
          />
          <PaletteItem
            icon={Link2}
            label="Add wikilink"
            onSelect={() => {
              onInsert("wikilink");
              close();
            }}
          />
          <PaletteItem
            icon={Printer}
            label="Print"
            shortcut="print"
            onSelect={() => {
              void actions.printDocument();
              close();
            }}
          />
          <PaletteItem
            icon={FileDown}
            label="Export PDF"
            onSelect={() => {
              void actions.exportPdf();
              close();
            }}
          />
          <PaletteItem
            icon={FileText}
            label="Export DOCX"
            onSelect={() => {
              void actions.exportDocx();
              close();
            }}
          />
          <PaletteItem
            icon={Copy}
            label="Copy diagnostics"
            onSelect={() => {
              close();
              void copyDiagnostics().then((copied) => {
                const state = useApp.getState();
                if (copied) state.showNotice("Diagnostics copied to the clipboard.");
                else state.setErrorMessage("Could not copy diagnostics.");
              });
            }}
          />
          {markdownAssociation.status?.supported ? (
            <PaletteItem
              icon={FileCheck2}
              label={
                markdownAssociation.status.isDefault
                  ? "MDWord is the default app for Markdown files"
                  : "Set MDWord as the default app for .md files"
              }
              onSelect={() => {
                void markdownAssociation.setAsDefault();
                close();
              }}
            />
          ) : null}
        </Command.List>
        <div className="hidden items-center justify-between gap-2 border-t border-[#e7e7e7] px-3 py-2 text-[11px] text-[#6e6e6e] sm:flex">
          <span>Type to filter</span>
          <span className="inline-flex items-center gap-2">
            <kbd className="rounded border border-[#e7e7e7] bg-[#f5f5f5] px-1">↑</kbd>
            <kbd className="rounded border border-[#e7e7e7] bg-[#f5f5f5] px-1">↓</kbd>
            move
            <kbd className="rounded border border-[#e7e7e7] bg-[#f5f5f5] px-1">↵</kbd>
            run
            <kbd className="rounded border border-[#e7e7e7] bg-[#f5f5f5] px-1">esc</kbd>
            close
          </span>
        </div>
      </Command>
    </div>
  );
}
