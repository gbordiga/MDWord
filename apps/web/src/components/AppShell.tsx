"use client";

import { isShortcutHelpKey, matchShortcut, type ShortcutId } from "@/lib/shortcuts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Ribbon } from "./Ribbon";
import { WorkspaceSplit } from "./WorkspaceSplit";
import { VisualEditor } from "./VisualEditor";
import { SourcePane } from "./SourcePane";
import { CommandPalette } from "./CommandPalette";
import { DesktopTopBar } from "./DesktopTopBar";
import { MobileFormatBar, MobileSheets, MobileTabBar, MobileTopBar } from "./MobileChrome";
import { FindBar } from "./FindBar";
import { ExternalChangeDialog } from "./ExternalChangeDialog";
import { ToastHost } from "./ToastHost";
import { LinkBubble } from "./LinkBubble";
import { EditorContextMenu } from "./EditorContextMenu";
import { LinkDialog } from "./LinkDialog";
import { ImageDialog } from "./ImageDialog";
import { WikilinkDialog } from "./WikilinkDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { BusyOverlay } from "./BusyOverlay";
import { Spinner } from "./Spinner";
import { useApp } from "@/lib/store";
import { getHost } from "@/lib/host";
import { displayDocumentTitle } from "@mdword/shared";
import { configureNativeChrome, hideNativeSplash } from "@/lib/native";
import { useVisualViewport } from "@/hooks/useVisualViewport";
import { useCtrlWheelZoom } from "@/hooks/useCtrlWheelZoom";
import { useUiScaleShortcuts } from "@/hooks/useUiScaleShortcuts";
import { recoveredDraftDiffers, useCrashDraft, useDesktopCloseGuard, usePeriodicCrashDraft, useUnsavedCloseGuard } from "@/hooks/useCrashDraft";
import { insertTable, selectionText, toggleSubscript, toggleSuperscript } from "@/lib/editorCommands";
import { EditorUiProvider, useEditorUi } from "@/lib/editorUi";
import { RecoveryDialog } from "./RecoveryDialog";
import { ShortcutSheet } from "./ShortcutSheet";
import { clearCrashDraft, readCrashDraft } from "@/lib/recovery";
import { saveStatusText } from "@/lib/saveStatus";
import { APP_VERSION } from "@/lib/appVersion";
import "@/lib/imagePreview";
import { installErrorCapture } from "@/lib/errorReporting";
import { useAssistantBootstrap } from "@/hooks/useAssistantBootstrap";
import { assistantSupported } from "@/lib/assistant/store";
import { applyChromeMode, isMobileChrome } from "@/lib/chrome";
import { applyUiScale } from "@/lib/uiScale";
import { applyThemePage } from "@/lib/themePage";
import { startOmarchyWindowTheme } from "@/lib/omarchyTheme";
import { startOmarchyChromeStyle } from "@/lib/omarchyChrome";
import { startHyprlandRounding } from "@/lib/omarchyRounding";
import { startOmarchyTitlebar } from "@/lib/omarchyTitlebar";

export function AppShell() {
  const editorRef = useRef<Editor | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);

  return (
    <EditorUiProvider editor={editor}>
      <AppShellInner editorRef={editorRef} editor={editor} setEditor={setEditor} />
    </EditorUiProvider>
  );
}

function AppShellInner({
  editorRef,
  editor,
  setEditor
}: {
  editorRef: { current: Editor | null };
  editor: Editor | null;
  setEditor: (editor: Editor | null) => void;
}) {
  const view = useApp((s) => s.view);
  const leftOpen = useApp((s) => s.leftOpen);
  const rightOpen = useApp((s) => s.rightOpen);
  const workspaceRoot = useApp((s) => s.workspace?.root ?? null);
  const dirty = useApp((s) => s.dirty);
  const path = useApp((s) => s.path);
  const documentLabel = useApp((s) => s.path ?? displayDocumentTitle(s.model.frontmatter, s.path));
  const diagnostics = useApp((s) => s.model.diagnostics);
  const busy = useApp((s) => s.busy);
  const { keyboardOpen } = useVisualViewport();
  const { openLink, openImage, openWikilink, dialog, closeDialog, confirm, confirmIfDirty, openConfirm, closeConfirm } =
    useEditorUi();
  const [recovery, setRecovery] = useState<{ content: string; title?: string; path: string | null } | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  useCtrlWheelZoom();
  useUiScaleShortcuts();

  useLayoutEffect(() => {
    applyUiScale(useApp.getState().uiScale);
    applyThemePage(useApp.getState().themePage);
  }, []);
  useEffect(() => startOmarchyWindowTheme(), []);
  useEffect(() => startOmarchyChromeStyle(), []);
  useEffect(() => startHyprlandRounding(), []);
  useEffect(() => startOmarchyTitlebar(), []);
  useCrashDraft();
  usePeriodicCrashDraft();
  useUnsavedCloseGuard();
  useDesktopCloseGuard(openConfirm);
  useAssistantBootstrap(editorRef);

  useEffect(() => {
    let wasNarrowDesktop = false;
    const collapseChrome = () => {
      applyChromeMode();
      if (!isMobileChrome()) {
        if (useApp.getState().mobileSheet) useApp.setState({ mobileSheet: null });
        const narrow = window.innerWidth < 1024;
        // Yield sidebar space when a desktop window first becomes narrow; the chrome stays desktop.
        if (narrow && !wasNarrowDesktop) {
          const state = useApp.getState();
          if (state.leftOpen || state.rightOpen) {
            useApp.setState({ leftOpen: false, rightOpen: false });
          }
        }
        wasNarrowDesktop = narrow;
        return;
      }
      wasNarrowDesktop = false;
      const state = useApp.getState();
      if (state.leftOpen || state.rightOpen) {
        useApp.setState({ leftOpen: false, rightOpen: false });
      }
    };
    collapseChrome();
    window.addEventListener("resize", collapseChrome);
    return () => window.removeEventListener("resize", collapseChrome);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isShortcutHelpKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        setShortcutsOpen(true);
        return;
      }
      const meta = e.metaKey || e.ctrlKey;
      if (meta && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        useApp.getState().setPalette(true);
      }
      if (meta && !e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        e.stopPropagation();
        void useApp.getState().printDocument();
      }
      if (meta && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) void useApp.getState().saveFileAs();
        else void useApp.getState().saveFile();
        return;
      }
      if (meta && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) useApp.getState().redoDocument();
        else useApp.getState().undoDocument();
        return;
      }
      if (meta && e.key.toLowerCase() === "y") {
        e.preventDefault();
        e.stopPropagation();
        useApp.getState().redoDocument();
        return;
      }
      if (meta && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        const selected = editorRef.current ? selectionText(editorRef.current).trim() : "";
        useApp.getState().setFind(true, selected && selected.length <= 80 ? selected : undefined);
        window.setTimeout(() => {
          const input = document.querySelector<HTMLInputElement>('[data-testid="find-input"]');
          input?.focus();
          input?.select();
        }, 0);
      }
      if (meta && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        e.stopPropagation();
        const selected = editorRef.current ? selectionText(editorRef.current).trim() : "";
        const app = useApp.getState();
        app.setFind(true, selected && selected.length <= 80 ? selected : undefined);
        app.setFindReplaceOpen(true);
        return;
      }
      if (meta && e.key.toLowerCase() === "n") {
        e.preventDefault();
        confirmIfDirty(() => useApp.getState().newDocument());
      }
      if (meta && e.shiftKey && !e.altKey && e.code === "KeyO") {
        e.preventDefault();
        e.stopPropagation();
        void useApp.getState().openFolder();
        return;
      }
      if (meta && e.key.toLowerCase() === "o") {
        e.preventDefault();
        void useApp.getState().openFile();
      }
      const format = matchShortcut(e);
      const editor = editorRef.current;
      const target = e.target as HTMLElement | null;
      // Text fields outside the editor (find, assistant, properties) keep their own keys.
      const inField = Boolean(target?.closest("input, textarea, select")) && !target?.closest(".ProseMirror");
      if (format && editor && !inField) {
        const chain = () => editor.chain().focus();
        const run: Partial<Record<ShortcutId, () => void>> = {
          bold: () => chain().toggleBold().run(),
          italic: () => chain().toggleItalic().run(),
          underline: () => chain().toggleUnderline().run(),
          strike: () => chain().toggleStrike().run(),
          code: () => chain().toggleCode().run(),
          subscript: () => toggleSubscript(editor),
          superscript: () => toggleSuperscript(editor),
          bulletList: () => chain().toggleBulletList().run(),
          orderedList: () => chain().toggleOrderedList().run(),
          quote: () => chain().toggleBlockquote().run(),
          codeBlock: () => chain().toggleCodeBlock().run(),
          heading1: () => chain().toggleHeading({ level: 1 }).run(),
          heading2: () => chain().toggleHeading({ level: 2 }).run(),
          heading3: () => chain().toggleHeading({ level: 3 }).run(),
          heading4: () => chain().toggleHeading({ level: 4 }).run(),
          paragraph: () => chain().setParagraph().run()
        };
        const action = run[format];
        if (action) {
          // The editor has its own bindings for some of these: handle once, here.
          e.preventDefault();
          e.stopPropagation();
          action();
          return;
        }
      }
      if (meta && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j" && assistantSupported()) {
        e.preventDefault();
        e.stopPropagation();
        useApp.getState().showRightPanel("assistant");
      }
      if (meta && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openLink();
      }
      if (meta && !e.altKey && !e.shiftKey && e.key === "1") editorRef.current?.chain().focus().toggleHeading({ level: 1 }).run();
      if (meta && !e.altKey && !e.shiftKey && e.key === "2") editorRef.current?.chain().focus().toggleHeading({ level: 2 }).run();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [confirmIfDirty, openLink]);

  useEffect(() => {
    void useApp.getState().loadRecentFiles();
  }, []);

  useEffect(() => useApp.getState().connectUpdates(), []);

  useEffect(() => {
    if (!workspaceRoot) return;
    const refresh = () => {
      void useApp.getState().refreshWorkspace();
    };
    const stopWatch = getHost().files.watchWorkspace?.(workspaceRoot, refresh);
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopWatch?.();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [workspaceRoot]);

  useEffect(
    () =>
      installErrorCapture(() => {
        const state = useApp.getState();
        // Details stay in the console and in Copy diagnostics, not in the banner.
        state.setErrorMessage(
          "Something unexpected went wrong. Copy diagnostics from the command palette if it keeps happening."
        );
      }),
    []
  );

  useEffect(() => {
    let cancelled = false;
    void readCrashDraft()
      .then((draft) => {
        if (cancelled || !draft || !recoveredDraftDiffers(draft.content)) return;
        setRecovery({ content: draft.content, title: draft.meta.title, path: draft.meta.path ?? null });
      })
      .catch((error) => {
        console.error("Could not read the crash draft", error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useLayoutEffect(() => {
    document.documentElement.classList.add("mdword-ready");
  }, []);

  useEffect(() => {
    document.documentElement.classList.add("mdword-ready");
    void configureNativeChrome().then(() => hideNativeSplash());
  }, []);

  useEffect(() => {
    const host = getHost();
    const openFromOs = (filePath: string) => {
      void useApp.getState().openWorkspaceFile(filePath);
    };
    const stopOpen = host.app.onOpenDocument(openFromOs);
    const stopPrint = host.app.onPrintDocument?.(() => {
      void useApp.getState().printDocument();
    });
    void host.app.takeLaunchFile().then((filePath) => {
      if (filePath) openFromOs(filePath);
    });
    return () => {
      stopOpen();
      stopPrint?.();
    };
  }, []);

  useEffect(() => {
    if (!busy) return;
    const timeout = window.setTimeout(() => useApp.getState().finishBusy(), 30000);
    return () => window.clearTimeout(timeout);
  }, [busy]);

  const insert = (kind: string) => {
    const ed = editorRef.current;
    if (kind === "table" && ed) insertTable(ed);
    if (kind === "figure") openImage();
    if (kind === "wikilink") openWikilink();
    if (kind === "link") openLink();
  };

  return (
    <div
      className="mdword-app relative flex h-dvh min-h-0 w-full flex-col overflow-hidden"
      data-mdword-root
      aria-busy={Boolean(busy)}
    >
      <MobileTopBar />
      <DesktopTopBar />
      <Ribbon editor={editor} />
      <MobileFormatBar editor={editor} />
      <ToastHost />
      <div className="relative flex min-h-0 min-w-0 flex-1">
        <WorkspaceSplit leftOpen={leftOpen} rightOpen={rightOpen}>
          <div className="relative flex h-full min-h-0 min-w-0">
            <FindBar />
            {view !== "source" && <VisualEditor editorRef={editorRef} onEditor={setEditor} />}
            {view !== "document" && (
              <div className="min-h-0 min-w-0 flex-1">
                <SourcePane />
              </div>
            )}
          </div>
        </WorkspaceSplit>
        {busy?.blocking ? <BusyOverlay label={busy.label} /> : null}
      </div>
      <footer className="md-ui-scale hidden h-7 shrink-0 items-center justify-between border-t border-[#e7e7e7] bg-[#f6f6f6] px-3 text-[11px] text-[#6e6e6e] chrome-desktop:flex">
        <span className="inline-flex min-w-0 items-center gap-2">
          <span className="truncate" data-testid="status-document">
            {documentLabel} {dirty ? "•" : ""}
          </span>
          <DesktopSaveStatus />
        </span>
        <span className="inline-flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            {busy && busy.kind !== "save" ? (
              <>
                <Spinner size={12} />
                <span data-testid="app-busy-label">{busy.label}</span>
              </>
            ) : (
              <>
                {view} · {diagnostics.length ? `${diagnostics.length} diagnostics` : "Ready"}
              </>
            )}
          </span>
          <span data-testid="app-version" className="tabular-nums text-[#9a9a9a]">
            v{APP_VERSION}
          </span>
        </span>
      </footer>
      <MobileTabBar keyboardOpen={keyboardOpen} />
      <MobileSheets editor={editor} />
      <CommandPalette onInsert={insert} onShortcuts={() => setShortcutsOpen(true)} />
      <ShortcutSheet open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <LinkBubble />
      <EditorContextMenu />
      <LinkDialog open={dialog === "link"} editor={editor} onClose={closeDialog} />
      <ImageDialog open={dialog === "image"} editor={editor} onClose={closeDialog} />
      <WikilinkDialog open={dialog === "wikilink"} editor={editor} onClose={closeDialog} />
      <ExternalChangeDialog />
      <ConfirmDialog
        confirm={confirm}
        onDismiss={closeConfirm}
        onClose={() => {
          confirm?.onCancel?.();
          closeConfirm();
        }}
      />
      {recovery ? (
        <RecoveryDialog
          title={recovery.title}
          onRestore={() => {
            void useApp.getState().applyRecoveredDraft(recovery.content, recovery.path);
            setRecovery(null);
          }}
          onDiscard={() => {
            void clearCrashDraft();
            setRecovery(null);
          }}
        />
      ) : null}
    </div>
  );
}

function DesktopSaveStatus() {
  const busy = useApp((s) => s.busy);
  const dirty = useApp((s) => s.dirty);
  const lastSavedAt = useApp((s) => s.lastSavedAt);
  const { text, state } = saveStatusText({ busyKind: busy?.kind, dirty, lastSavedAt });
  if (!text) return null;

  return (
    <span data-testid="save-status" data-save-state={state} className="inline-flex items-center gap-1.5" aria-live="polite">
      {busy?.kind === "save" ? <Spinner size={12} /> : null}
      {text}
    </span>
  );
}
