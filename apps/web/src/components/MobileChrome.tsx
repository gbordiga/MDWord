"use client";

import type { Editor } from "@tiptap/react";
import {
  Bold,
  Code,
  FileCheck2,
  FileDiff,
  FilePlus,
  FileText,
  Files,
  FolderOpen,
  FolderTree,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  Link2,
  List,
  ListOrdered,
  ListTree,
  Menu,
  Minus,
  MoreHorizontal,
  PanelRight,
  Plus,
  Quote,
  Save,
  Search,
  SquareCode,
  StickyNote,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Scissors,
  Sparkles,
  Workflow
} from "lucide-react";
import { type ReactNode } from "react";
import { figurePosFromState } from "@mdword/editor";
import { useApp } from "@/lib/store";
import { DocumentTabBar } from "./DocumentTabBar";
import {
  applyBlockStyle,
  currentBlockStyle,
  insertCallout,
  insertMermaid,
  insertPageBreak,
  insertTable
} from "@/lib/editorCommands";
import { useEditorTick } from "@/hooks/useEditorTick";
import { useEditorUi } from "@/lib/editorUi";
import { Spinner } from "./Spinner";
import { ImportImagesControl } from "./ImportImagesControl";
import { LeftSidebar } from "./LeftSidebar";
import { PropertiesPanel } from "./PropertiesPanel";
import { Sheet } from "./Sheet";
import dynamic from "next/dynamic";
import { assistantSupported } from "@/lib/assistant/store";

const AssistantPanel = dynamic(() => import("./assistant/AssistantPanel").then((m) => m.AssistantPanel), { ssr: false });
import { CalloutRibbonTools, ImageRibbonTools } from "./ContextualRibbons";
import { useMarkdownAssociation } from "./MarkdownAssociationControl";

function IconBtn({
  title,
  onClick,
  pressed,
  testId,
  children
}: {
  title: string;
  onClick: () => void;
  pressed?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      data-testid={testId}
      onClick={onClick}
      className={`inline-flex h-11 min-w-11 shrink-0 items-center justify-center rounded-lg px-2 text-[#2b2b2b] touch-manipulation ${
        pressed ? "bg-[#ececec] text-accent" : "hover:bg-[#eeeeee] active:bg-[#ececec]"
      }`}
    >
      {children}
    </button>
  );
}

export function MobileTopBar() {
  const path = useApp((s) => s.path);
  const dirty = useApp((s) => s.dirty);
  const setMobileSheet = useApp((s) => s.setMobileSheet);
  const saveFile = useApp((s) => s.saveFile);
  const saving = useApp((s) => s.busy?.kind === "save");
  const lastSavedAt = useApp((s) => s.lastSavedAt);
  const saveHint = saving ? "Saving…" : dirty ? "Unsaved" : lastSavedAt ? "Saved" : (path ?? "Untitled");

  return (
    <header
      data-testid="mobile-top-bar"
      className="md-ui-scale flex shrink-0 items-center gap-1 border-b border-[#e7e7e7] bg-[#f6f6f6] pl-[max(4px,env(safe-area-inset-left))] pr-[max(4px,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] chrome-desktop:hidden"
    >
      <IconBtn title="Workspace" onClick={() => setMobileSheet("workspace")}>
        <Menu size={22} />
      </IconBtn>
      <div className="min-w-0 flex-1 py-1">
        <DocumentTabBar compact />
        <div className="truncate px-1 text-[11px] text-[#6e6e6e]" data-testid="mobile-save-status">
          {saveHint}
        </div>
      </div>
      <IconBtn title="Save" onClick={() => void saveFile()}>
        {saving ? <Spinner size={18} /> : <Save size={20} />}
      </IconBtn>
      <IconBtn title="More" onClick={() => setMobileSheet("more")}>
        <MoreHorizontal size={22} />
      </IconBtn>
    </header>
  );
}

export function MobileFormatBar({ editor }: { editor: Editor | null }) {
  useEditorTick(editor);
  const view = useApp((s) => s.view);
  const { openLink } = useEditorUi();
  if (view === "source") return null;

  if (editor && figurePosFromState(editor.state) != null) {
    return (
      <div
        data-testid="mobile-image-bar"
        className="md-ui-scale flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#e7e7e7] bg-[#eeeeee] px-2 py-1 [scrollbar-width:none] chrome-desktop:hidden [&::-webkit-scrollbar]:hidden [&_button]:h-11 [&_input]:h-11 [&_input]:text-[16px]"
      >
        <ImageRibbonTools editor={editor} enabled />
      </div>
    );
  }

  if (editor?.isActive("callout")) {
    return (
      <div
        data-testid="mobile-callout-bar"
        className="md-ui-scale flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#e7e7e7] bg-[#eeeeee] px-2 py-1 [scrollbar-width:none] chrome-desktop:hidden [&::-webkit-scrollbar]:hidden [&_select]:h-11 [&_select]:text-[16px]"
      >
        <CalloutRibbonTools editor={editor} enabled />
      </div>
    );
  }

  return (
    <div
      data-testid="mobile-format-bar"
      className="md-ui-scale flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#e7e7e7] bg-[#f5f5f5] px-2 py-1 [scrollbar-width:none] chrome-desktop:hidden [&::-webkit-scrollbar]:hidden"
    >
      <select
        aria-label="Style"
        data-testid="mobile-style"
        className="h-11 min-w-[7.5rem] rounded-lg border border-[#e7e7e7] bg-white px-2 text-[16px]"
        value={currentBlockStyle(editor)}
        onChange={(e) => editor && applyBlockStyle(editor, e.target.value)}
      >
        <option value="p">Body</option>
        <option value="1">Heading 1</option>
        <option value="2">Heading 2</option>
        <option value="3">Heading 3</option>
        <option value="4">Heading 4</option>
      </select>
      <IconBtn
        title="Bold"
        pressed={editor?.isActive("bold")}
        onClick={() => editor?.chain().focus().toggleBold().run()}
      >
        <Bold size={18} />
      </IconBtn>
      <IconBtn
        title="Italic"
        pressed={editor?.isActive("italic")}
        onClick={() => editor?.chain().focus().toggleItalic().run()}
      >
        <Italic size={18} />
      </IconBtn>
      <IconBtn
        title="Underline"
        pressed={editor?.isActive("underline")}
        onClick={() => editor?.chain().focus().toggleUnderline().run()}
      >
        <UnderlineIcon size={18} />
      </IconBtn>
      <IconBtn
        title="Strikethrough"
        pressed={editor?.isActive("strike")}
        onClick={() => editor?.chain().focus().toggleStrike().run()}
      >
        <Strikethrough size={18} />
      </IconBtn>
      <IconBtn
        title="Code"
        pressed={editor?.isActive("code")}
        onClick={() => editor?.chain().focus().toggleCode().run()}
      >
        <Code size={18} />
      </IconBtn>
      <IconBtn
        title="Bullet list"
        testId="fmt-bullet"
        pressed={editor?.isActive("bulletList")}
        onClick={() => editor?.chain().focus().toggleBulletList().run()}
      >
        <List size={18} />
      </IconBtn>
      <IconBtn
        title="Numbered list"
        testId="fmt-ordered"
        pressed={editor?.isActive("orderedList")}
        onClick={() => editor?.chain().focus().toggleOrderedList().run()}
      >
        <ListOrdered size={18} />
      </IconBtn>
      <IconBtn
        title="Quote"
        testId="fmt-quote"
        pressed={editor?.isActive("blockquote")}
        onClick={() => editor?.chain().focus().toggleBlockquote().run()}
      >
        <Quote size={18} />
      </IconBtn>
      <IconBtn title="Link" testId="fmt-link" pressed={editor?.isActive("link")} onClick={openLink}>
        <LinkIcon size={18} />
      </IconBtn>
    </div>
  );
}

function Tab({
  label,
  active,
  onClick,
  children
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 touch-manipulation ${
        active ? "text-accent" : "text-[#6e6e6e]"
      }`}
    >
      {children}
      <span className="text-[11px] font-medium">{label}</span>
    </button>
  );
}

export function MobileTabBar({ keyboardOpen }: { keyboardOpen: boolean }) {
  const sheet = useApp((s) => s.mobileSheet);
  const setMobileSheet = useApp((s) => s.setMobileSheet);
  const view = useApp((s) => s.view);
  const setView = useApp((s) => s.setView);

  if (keyboardOpen) return null;

  return (
    <nav
      data-testid="mobile-tab-bar"
      aria-label="Primary"
      className="md-ui-scale mt-auto flex shrink-0 border-t border-[#e7e7e7] bg-[#f6f6f6] pb-[env(safe-area-inset-bottom)] chrome-desktop:hidden"
    >
      <Tab
        label="Document"
        active={sheet === null && view !== "source"}
        onClick={() => {
          setView("document");
          setMobileSheet(null);
        }}
      >
        <FileText size={20} />
      </Tab>
      <Tab label="Files" active={sheet === "workspace"} onClick={() => setMobileSheet("workspace")}>
        <Files size={20} />
      </Tab>
      <Tab label="Insert" active={sheet === "insert"} onClick={() => setMobileSheet("insert")}>
        <Plus size={20} />
      </Tab>
      <Tab
        label="Properties"
        active={sheet === "properties"}
        onClick={() => setMobileSheet("properties")}
      >
        <PanelRight size={20} />
      </Tab>
      {assistantSupported() ? (
        <Tab label="Assistant" active={sheet === "assistant"} onClick={() => setMobileSheet("assistant")}>
          <Sparkles size={20} />
        </Tab>
      ) : null}
    </nav>
  );
}

function InsertItem({
  label,
  onClick,
  children
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-14 items-center gap-3 rounded-xl px-3 text-left text-[15px] text-[#2b2b2b] hover:bg-[#f2f2f2] active:bg-[#ececec] touch-manipulation"
    >
      <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#f2f2f2] text-[#404040]">
        {children}
      </span>
      {label}
    </button>
  );
}

function MoreItem({ label, onClick, children }: { label: string; onClick: () => void; children?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-[15px] text-[#2b2b2b] hover:bg-[#f2f2f2] touch-manipulation"
    >
      {children}
      {label}
    </button>
  );
}

export function MobileSheets({ editor }: { editor: Editor | null }) {
  const sheet = useApp((s) => s.mobileSheet);
  const setMobileSheet = useApp((s) => s.setMobileSheet);
  const close = () => setMobileSheet(null);
  const actions = useApp();
  const { openImage, openWikilink, confirmIfDirty } = useEditorUi();
  const markdownAssociation = useMarkdownAssociation();

  const run = (fn: () => void) => {
    fn();
    close();
  };

  return (
    <>
      <Sheet open={sheet === "workspace"} onClose={close} side="left" title="Workspace" testId="sheet-workspace">
        <LeftSidebar className="h-full w-full border-r-0" />
      </Sheet>
      <Sheet open={sheet === "properties"} onClose={close} side="bottom" title="Properties" testId="sheet-properties">
        <PropertiesPanel className="h-auto w-full" />
      </Sheet>
      <Sheet open={sheet === "assistant"} onClose={close} side="full" title="Assistant" testId="sheet-assistant">
        <AssistantPanel className="border-l-0" onClose={close} />
      </Sheet>
      <Sheet open={sheet === "insert"} onClose={close} side="bottom" title="Insert" testId="sheet-insert">
        <div className="grid grid-cols-1 gap-1 p-2 pb-4">
          <InsertItem label="Table" onClick={() => editor && run(() => insertTable(editor))}>
            <TableIcon size={18} />
          </InsertItem>
          <InsertItem label="Image" onClick={() => run(openImage)}>
            <ImageIcon size={18} />
          </InsertItem>
          <InsertItem label="Callout" onClick={() => editor && run(() => insertCallout(editor))}>
            <StickyNote size={18} />
          </InsertItem>
          <InsertItem label="Code block" onClick={() => editor && run(() => editor.chain().focus().toggleCodeBlock().run())}>
            <SquareCode size={18} />
          </InsertItem>
          <InsertItem label="Mermaid diagram" onClick={() => editor && run(() => insertMermaid(editor))}>
            <Workflow size={18} />
          </InsertItem>
          <InsertItem label="Page break" onClick={() => editor && run(() => insertPageBreak(editor))}>
            <Scissors size={18} />
          </InsertItem>
          <InsertItem label="Wikilink" onClick={() => run(openWikilink)}>
            <Link2 size={18} />
          </InsertItem>
          <InsertItem
            label="Horizontal rule"
            onClick={() => editor && run(() => editor.chain().focus().setHorizontalRule().run())}
          >
            <Minus size={18} />
          </InsertItem>
          <InsertItem
            label="Table of contents"
            onClick={() =>
              run(() =>
                actions.patchMdoc({
                  ...actions.model.mdoc,
                  toc: {
                    enabled: !actions.model.resolvedMdoc.toc?.enabled,
                    depth: actions.model.resolvedMdoc.toc?.depth ?? 3
                  }
                })
              )
            }
          >
            <ListTree size={18} />
          </InsertItem>
          <ImportImagesControl editor={editor} variant="menu" onStart={close} />
        </div>
      </Sheet>
      <Sheet open={sheet === "more"} onClose={close} side="bottom" title="More" testId="sheet-more">
        <div className="py-1">
          <MoreItem
            label="New document"
            onClick={() => run(() => confirmIfDirty(() => actions.newDocument()))}
          >
            <FilePlus size={18} />
          </MoreItem>
          <MoreItem label="Open" onClick={() => run(() => void actions.openFile())}>
            <FolderOpen size={18} />
          </MoreItem>
          <MoreItem label="Save as" onClick={() => run(() => void actions.saveFileAs())}>
            <Save size={18} />
          </MoreItem>
          <MoreItem label="Open project" onClick={() => run(() => void actions.openFolder())}>
            <FolderTree size={18} />
          </MoreItem>
          <div className="my-1 h-px bg-[#e7e7e7]" />
          <MoreItem label="Document view" onClick={() => run(() => actions.setView("document"))}>
            <FileText size={18} />
          </MoreItem>
          <MoreItem
            label="Source"
            onClick={() =>
              run(() => {
                actions.setView("source");
              })
            }
          >
            <Code size={18} />
          </MoreItem>
          <MoreItem label="Split view" onClick={() => run(() => actions.setView("split"))}>
            <Files size={18} />
          </MoreItem>
          <MoreItem label="Find in document" onClick={() => run(() => actions.setFind(true))}>
            <Search size={18} />
          </MoreItem>
          <MoreItem
            label={actions.showChangeBars ? "Hide changes" : "Show changes"}
            onClick={() => run(() => actions.setShowChangeBars(!actions.showChangeBars))}
          >
            <FileDiff size={18} />
          </MoreItem>
          <div className="my-1 h-px bg-[#e7e7e7]" />
          <div className="flex items-center justify-between px-4 py-2">
            <span className="text-[15px]">Zoom</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#f2f2f2]"
                aria-label="Zoom out"
                onClick={() => actions.setZoom(actions.zoom - 0.1)}
              >
                −
              </button>
              <span className="w-12 text-center text-[13px] text-[#6e6e6e]">
                {Math.round(actions.zoom * 100)}%
              </span>
              <button
                type="button"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-[#f2f2f2]"
                aria-label="Zoom in"
                onClick={() => actions.setZoom(actions.zoom + 0.1)}
              >
                +
              </button>
            </div>
          </div>
          <div className="my-1 h-px bg-[#e7e7e7]" />
          <MoreItem label="Print" onClick={() => run(() => void actions.printDocument())} />
          <MoreItem label="Export PDF" onClick={() => run(() => void actions.exportPdf())} />
          <MoreItem label="Export DOCX" onClick={() => run(() => void actions.exportDocx())} />
          <MoreItem label="Export HTML" onClick={() => run(() => void actions.exportHtml())} />
          {markdownAssociation.status?.supported ? (
            <MoreItem
              label={
                markdownAssociation.status.isDefault
                  ? "MDWord is the default app for Markdown files"
                  : "Set MDWord as the default app for .md files"
              }
              onClick={() => run(() => void markdownAssociation.setAsDefault())}
            >
              <FileCheck2 size={18} />
            </MoreItem>
          ) : null}
          <MoreItem
            label="Command palette"
            onClick={() =>
              run(() => {
                actions.setPalette(true);
              })
            }
          >
            <Search size={18} />
          </MoreItem>
        </div>
      </Sheet>
    </>
  );
}
