"use client";

import { FilePlus, PanelLeft, Redo2, Save, Search, Sparkles, Undo2 } from "lucide-react";
import { useApp } from "@/lib/store";
import { assistantSupported } from "@/lib/assistant/store";
import { useEditorUi } from "@/lib/editorUi";
import { DocumentTabBar } from "./DocumentTabBar";
import { OpenFileMenu } from "./OpenFileMenu";
import { OpenProjectMenu } from "./OpenProjectMenu";
import { Spinner } from "./Spinner";
import { Tooltip } from "./Tooltip";
import type { ShortcutId } from "@/lib/shortcuts";

function QuickBtn({
  title,
  shortcut,
  testId,
  pressed,
  disabled,
  busy,
  onClick,
  children
}: {
  title: string;
  shortcut?: ShortcutId;
  testId: string;
  pressed?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip label={title} shortcut={shortcut}>
    <button
      type="button"
      aria-label={title}
      aria-pressed={pressed}
      data-testid={testId}
      disabled={disabled || busy}
      className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-[12px] font-medium text-[#404040] hover:bg-[#f2f2f2] disabled:cursor-not-allowed disabled:opacity-40 ${
        pressed ? "bg-[#ececec] text-[#2b2b2b]" : ""
      }`}
      onClick={onClick}
    >
      {busy ? <Spinner size={14} /> : children}
    </button>
    </Tooltip>
  );
}

export function DesktopTopBar() {
  const leftOpen = useApp((s) => s.leftOpen);
  const rightOpen = useApp((s) => s.rightOpen);
  const canUndo = useApp((s) => s.documentUndo.past.length > 0);
  const canRedo = useApp((s) => s.documentUndo.future.length > 0);
  const busy = useApp((s) => s.busy);
  const fileBusy = Boolean(busy?.blocking);
  const saving = busy?.kind === "save";
  const openingFile = busy?.kind === "open";
  const openingFolder = busy?.kind === "folder";
  const { confirmIfDirty } = useEditorUi();

  return (
    <header
      data-testid="desktop-top-bar"
      className="md-titlebar md-ui-scale hidden w-full shrink-0 border-b border-[#e7e7e7] bg-[#f6f6f6] chrome-desktop:flex"
    >
      <div className="md-titlebar-drag">
        <span className="shrink-0 text-[13px] font-semibold tracking-tight text-[#2b2b2b]">MDWord</span>
        <span className="h-4 w-px shrink-0 bg-[#e7e7e7]" aria-hidden />
        <div className="flex shrink-0 items-center gap-0.5" data-testid="topbar-quick">
          <QuickBtn title="New" shortcut="new" testId="topbar-new" disabled={fileBusy} onClick={() => confirmIfDirty(() => useApp.getState().newDocument())}>
            <FilePlus size={14} />
          </QuickBtn>
          <OpenFileMenu compact disabled={fileBusy && !openingFile} busy={openingFile} />
          <OpenProjectMenu compact disabled={fileBusy && !openingFolder} busy={openingFolder} />
          <QuickBtn
            title="Save" shortcut="save"
            testId="topbar-save"
            busy={saving}
            disabled={fileBusy && !saving}
            onClick={() => void useApp.getState().saveFile()}
          >
            <Save size={14} />
          </QuickBtn>
          <span className="mx-0.5 h-4 w-px shrink-0 bg-[#e7e7e7]" aria-hidden />
          <QuickBtn title="Undo" shortcut="undo" testId="topbar-undo" disabled={!canUndo} onClick={() => useApp.getState().undoDocument()}>
            <Undo2 size={14} />
          </QuickBtn>
          <QuickBtn title="Redo" shortcut="redo" testId="topbar-redo" disabled={!canRedo} onClick={() => useApp.getState().redoDocument()}>
            <Redo2 size={14} />
          </QuickBtn>
          <span className="mx-0.5 h-4 w-px shrink-0 bg-[#e7e7e7]" aria-hidden />
          <QuickBtn title="Find" shortcut="find" testId="topbar-find" onClick={() => useApp.getState().setFind(true)}>
            <Search size={14} />
          </QuickBtn>
        </div>
        <DocumentTabBar />
        <Tooltip label="Toggle sidebar">
        <button
          type="button"
          data-testid="topbar-sidebar"
          aria-label="Toggle sidebar"
          aria-pressed={leftOpen}
          className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium ${
            leftOpen ? "bg-[#ececec] text-[#2b2b2b]" : "text-[#404040] hover:bg-[#eeeeee]"
          }`}
          onClick={() => useApp.getState().toggleLeft()}
        >
          <PanelLeft size={14} />
          Sidebar
        </button>
        </Tooltip>
        {assistantSupported() ? (
          <Tooltip label="Toggle assistant" shortcut="assistant">
          <button
            type="button"
            data-testid="topbar-assistant"
            aria-label="Toggle assistant"
            aria-pressed={rightOpen}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium ${
              rightOpen ? "bg-[#ececec] text-[#2b2b2b]" : "text-[#404040] hover:bg-[#eeeeee]"
            }`}
            onClick={() => useApp.getState().showRightPanel("assistant")}
          >
            <Sparkles size={14} />
            Assistant
          </button>
          </Tooltip>
        ) : null}
      </div>
      <div className="md-titlebar-caption" aria-hidden />
    </header>
  );
}
