"use client";

import { create } from "zustand";
import {
  applyVisualDocument,
  composeWithYaml,
  openDocument,
  saveDocument,
  removeFrontmatterKey as deleteFrontmatterKey,
  setFrontmatterValues,
  type DocumentModel
} from "@mdword/document-model";
import {
  displayDocumentTitle,
  documentDate,
  resolveDocumentLanguage,
  forgetRecentFile,
  isMarkdownFileName,
  isNotAllowedError,
  sanitizeRecentFiles,
  suggestedPdfFileName,
  type UpdateStatus,
  type ViewMode
} from "@mdword/shared";
import { pageMetrics, type Mdoc } from "@mdword/layout-engine";
import { parseDocument } from "yaml";
import { getHost } from "./host";
import { untitledDocument } from "./untitled";
import { applyUiScale, readStoredUiScale } from "./uiScale";
import {
  clearAssistantBaseline,
  noteAssistantBaseline,
  readShowChangeBars,
  writeShowChangeBars
} from "./changeBars";
import { readThemePage, writeThemePage } from "./themePage";
import {
  emptyDocumentUndo,
  frontmatterUndoKind,
  mdocUndoKind,
  recordDocumentChange,
  redoDocumentChange,
  undoDocumentChange,
  type DocumentUndoState
} from "./documentUndo";
import { clearCrashDraft, writeCrashDraft } from "./recovery";
import {
  activeDocumentFields,
  commitOpenedWorkspaceTab,
  createTabFromOpen,
  createTabFromRestore,
  createUntitledTab,
  findTabByPath,
  neighborTabId,
  normalizeTabPath,
  pinDocumentTab,
  resolveWorkspaceTabOpen,
  snapshotActiveTab,
  type DocumentTab
} from "./documentTabs";
import {
  applySavedDocument,
  childNamesInFolder,
  isPathOrDescendant,
  isValidWorkspaceEntryName,
  indexWorkspace,
  joinWorkspacePath,
  listWorkspace,
  loadWorkspace,
  normalizeNewFileName,
  resolveWikiTarget,
  rewriteWorkspacePath,
  uniqueChildName,
  upsertWorkspaceFile,
  workspaceEntryName,
  workspaceParentPath,
  type WorkspaceState
} from "@mdword/workspace";
import { rewriteDisplayBlobsInTree, tiptapToAst, visualProjection, type TiptapNode } from "@mdword/editor";
import { hydrateMermaidHtml, renderPrintDocument } from "@mdword/renderer";
import { resolveLeftPanel, type LeftPanel } from "./leftPanel";
import { diskChange } from "./externalChange";
import { prepareDocxBytes } from "./exportDocx";
import { clearTabViewPosition } from "./tabScroll";
import { isMobileChrome } from "./chrome";

export type OpenWorkspaceFileOptions = {
  preview?: boolean;
  /** Open the file in a background tab without switching active tab focus. */
  background?: boolean;
  /** Already-read content, so opening a recent file does not read it twice. */
  preloaded?: { path: string; content: string };
};
export type RibbonTab = "file" | "home" | "insert" | "layout" | "references" | "view" | "image" | "table" | "callout";
export type { LeftPanel } from "./leftPanel";
export { LEFT_PANELS, resolveLeftPanel } from "./leftPanel";
export type RightPanel = "assistant";
export type MobileSheet = "workspace" | "insert" | "properties" | "assistant" | "more" | null;
export type ExternalChangePrompt = { tabId: string; path: string; incoming: string };
export type ExternalConflictChoice = "overwrite" | "reload" | "cancel";
export type BusyKind = "open" | "save" | "folder" | "export" | "workspace";

export interface BusyState {
  kind: BusyKind;
  label: string;
  blocking: boolean;
}

const VISUAL_APPLY_MS = 160;
const SOURCE_APPLY_MS = 220;
const SAVE_FAILED = "Could not save the document. Your changes are still unsaved.";
const NOTICE_MS = 4000;
const OPEN_FAILED = "Could not open that document.";
let pendingTiptap: { doc: TiptapNode; tabId: string } | null = null;
let applyTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSource: { source: string; tabId: string } | null = null;
let sourceTimer: ReturnType<typeof setTimeout> | null = null;
let filePickerOpen = false;
let applyingDocumentUndo = false;
let workspaceEpoch = 0;
let draftWrite: Promise<void> | null = null;
let workspaceOpenSeq = 0;
const pendingWorkspaceOpens = new Map<string, { seq: number; preview: boolean }>();
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

async function withFilePicker<T>(run: () => Promise<T>): Promise<T | undefined> {
  if (filePickerOpen) return undefined;
  filePickerOpen = true;
  try {
    return await run();
  } finally {
    filePickerOpen = false;
  }
}

async function primeWrite(path?: string): Promise<void> {
  const host = getHost();
  if (typeof host.files.prepareWrite === "function") await host.files.prepareWrite(path);
}

function discardPendingVisual(): void {
  pendingTiptap = null;
  if (applyTimer != null) {
    clearTimeout(applyTimer);
    applyTimer = null;
  }
}

function discardPendingSource(): void {
  pendingSource = null;
  if (sourceTimer != null) {
    clearTimeout(sourceTimer);
    sourceTimer = null;
  }
}

function yieldPaint(): Promise<void> {
  if (typeof requestAnimationFrame !== "function") return Promise.resolve();
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

/** Safari/iOS honor @page boxes natively; Chromium (web, Android, Electron) uses Paged.js. */
function webPagedScriptUrl(platform: string): string | undefined {
  if (typeof window === "undefined") return undefined;
  if (platform === "electron") return "mdword://app/paged.polyfill.min.js";
  const ua = navigator.userAgent;
  if (/CriOS|FxiOS|EdgiOS|iPhone|iPad|iPod/i.test(ua)) return undefined;
  if (/Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR|Android/i.test(ua)) return undefined;
  return `${window.location.origin}/paged.polyfill.min.js`;
}

async function preparePrintHtml(state: Pick<AppState, "model" | "path">): Promise<{
  html: string;
  suggestedName: string;
  path: string | null;
  pageWidthMicrons: number;
  pageHeightMicrons: number;
}> {
  const { model, path } = state;
  const host = getHost();
  const metrics = pageMetrics(model.resolvedMdoc);
  const html = await hydrateMermaidHtml(
    renderPrintDocument({
      ast: model.ast,
      mdoc: model.resolvedMdoc,
      title: displayDocumentTitle(model.frontmatter, path),
      subtitle: String(model.frontmatter.subtitle ?? model.frontmatter.sottotitolo ?? ""),
      date: documentDate(model.frontmatter),
      language: await resolveDocumentLanguage(model.frontmatter, model.ast),
      filename: path ?? "document.md",
      runningInBody: false,
      pagedScriptUrl: webPagedScriptUrl(host.platform)
    }),
    {
      fontSize: model.resolvedMdoc.typography?.body?.["font-size"],
      fontFamily: model.resolvedMdoc.typography?.body?.["font-family"]
    }
  );
  return {
    html,
    suggestedName: suggestedPdfFileName(model.frontmatter, path),
    path,
    pageWidthMicrons: Math.round(metrics.widthMm * 1000),
    pageHeightMicrons: Math.round(metrics.heightMm * 1000)
  };
}

export interface AppState {
  tabs: DocumentTab[];
  activeTabId: string;
  model: DocumentModel;
  path: string | null;
  dirty: boolean;
  view: ViewMode;
  zoom: number;
  /** Scale of interface fonts and icons. Document text uses `zoom`. */
  uiScale: number;
  /** Omarchy text-size factor. Layout that counters CSS zoom uses `uiScale * chromeScale`. */
  chromeScale: number;
  ribbon: RibbonTab;
  left: LeftPanel;
  leftOpen: boolean;
  rightOpen: boolean;
  /** What the right sidebar shows when it is open. */
  rightPanel: RightPanel;
  mobileSheet: MobileSheet;
  paletteOpen: boolean;
  findOpen: boolean;
  findQuery: string;
  /** The replace row of the find panel. */
  findReplaceOpen: boolean;
  setFindReplaceOpen: (open: boolean) => void;
  workspace: WorkspaceState | null;
  externalDialog: ExternalChangePrompt | null;
  /** Paths the host itself listed as recent and is allowed to reopen. */
  recentFiles: string[];
  recentProjects: string[];
  /** Latest desktop auto-update state; null until the bridge reports one. */
  updateStatus: UpdateStatus | null;
  /** True when the host implements the desktop update bridge. */
  updatesSupported: boolean;
  connectUpdates: () => () => void;
  checkForUpdates: () => Promise<void>;
  installUpdate: () => Promise<void>;
  /** Answer the "file changed on disk" prompt. Overwrite keeps the local text. */
  resolveExternalConflict: (choice: ExternalConflictChoice) => Promise<void>;
  syncGeneration: number;
  sourceGeneration: number;
  editGeneration: number;
  lastSavedAt: number | null;
  lastDraftAt: number | null;
  lastSavedContent: string;
  /** Margin bars for unsaved edits. Stored locally; the Markdown file is unchanged. */
  showChangeBars: boolean;
  setShowChangeBars: (show: boolean) => void;
  /** Preview the writing page using the active Omarchy theme colors. Print/PDF stay paper. */
  themePage: boolean;
  setThemePage: (enabled: boolean) => void;
  /** Replace the current document in one undo step, used by Revert on a change bar. */
  commitChange: (source: string) => void;
  documentUndo: DocumentUndoState;
  busy: BusyState | null;
  /** Last user-visible failure of a file or export operation, cleared on success. */
  errorMessage: string | null;
  setErrorMessage: (message: string | null) => void;
  /** Transient, non-error confirmation (for example "Diagnostics copied"). */
  noticeMessage: string | null;
  /** Show a transient confirmation; `null` clears it. */
  showNotice: (message: string | null) => void;
  applySource: (source: string) => void;
  applyTiptap: (doc: TiptapNode) => void;
  setView: (view: ViewMode) => void;
  setRibbon: (tab: RibbonTab) => void;
  setLeft: (panel: LeftPanel) => void;
  newDocument: () => void;
  switchTab: (tabId: string) => void;
  pinTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  openFile: () => Promise<void>;
  loadRecentFiles: () => Promise<void>;
  openRecentFile: (path: string) => Promise<void>;
  openRecentProject: (path: string) => Promise<void>;
  removeRecentFile: (path: string) => Promise<void>;
  removeRecentProject: (path: string) => Promise<void>;
  saveFile: () => Promise<void>;
  saveFileAs: () => Promise<void>;
  /** Save one tab. Returns false when the user cancels or the write fails. */
  saveTab: (tabId: string) => Promise<boolean>;
  /** Save every dirty tab. Returns false when any document is still dirty. */
  saveAllDirty: () => Promise<boolean>;
  openFolder: () => Promise<void>;
  openFolderPath: (root: string) => Promise<void>;
  openWorkspaceFile: (filePath: string, options?: OpenWorkspaceFileOptions) => Promise<void>;
  openWorkspaceFileByTitle: (title: string, options?: OpenWorkspaceFileOptions) => Promise<boolean>;
  refreshWorkspace: () => Promise<void>;
  createWorkspaceFile: (parentPath: string, name: string) => Promise<string>;
  createWorkspaceFolder: (parentPath: string, name: string) => Promise<string>;
  renameWorkspaceEntry: (fromPath: string, newName: string) => Promise<string>;
  copyWorkspaceEntry: (fromPath: string, toParentPath: string) => Promise<string>;
  deleteWorkspaceEntry: (targetPath: string) => Promise<void>;
  exportPdf: () => Promise<void>;
  exportDocx: () => Promise<void>;
  printDocument: () => Promise<void>;
  exportHtml: () => Promise<void>;
  patchMdoc: (mdoc: Mdoc) => void;
  patchFrontmatter: (patch: Record<string, unknown>) => void;
  removeFrontmatterKey: (key: string) => void;
  replaceFrontmatterModel: (model: DocumentModel) => void;
  setZoom: (zoom: number) => void;
  setUiScale: (scale: number) => void;
  setChromeScale: (scale: number) => void;
  toggleLeft: () => void;
  /** Show or hide the Properties tab of the sidebar (a sheet on narrow screens). */
  toggleProperties: () => void;
  /** Show a right-sidebar panel; pressing it again while it is showing closes the sidebar. */
  showRightPanel: (panel: RightPanel) => void;
  setMobileSheet: (sheet: MobileSheet) => void;
  setPalette: (open: boolean) => void;
  setFind: (open: boolean, query?: string) => void;
  finishBusy: (kinds?: BusyKind[]) => void;
  flushPendingEdits: () => void;
  saveDraft: () => Promise<void>;
  replaceDocument: (content: string) => Promise<void>;
  applyRecoveredDraft: (content: string, path: string | null) => Promise<void>;
  undoDocument: () => boolean;
  redoDocument: () => boolean;
  /**
   * Apply an assistant edit to a tab as exactly one undo step. The tab becomes
   * active so the user sees the change. Returns false when the tab is gone.
   */
  applyAssistantEdit: (tabId: string, nextSource: string, editId: string) => boolean;
  /** Current text of the tab open for a path or tab id (flushing pending typing), else null. */
  readOpenBuffer: (target: string | { tabId: string }) => { tabId: string; source: string } | null;
}

function modelFrom(source: string, workspaceMdoc?: Mdoc): DocumentModel {
  const model = openDocument(source, { workspaceMdoc });
  rewriteDisplayBlobsInTree(model.ast as { [key: string]: unknown });
  return model;
}

function serializedDocument(model: DocumentModel): string {
  return saveDocument(model);
}

export const useApp = create<AppState>((set, get) => {
  const rememberSavedFile = (path: string, content: string) => {
    const workspace = get().workspace;
    if (!workspace) return;
    set({ workspace: applySavedDocument(workspace, path, content) });
  };

  const reloadWorkspace = async () => {
    const workspace = get().workspace;
    if (!workspace?.root) return;
    const epoch = ++workspaceEpoch;
    try {
      const next = await loadWorkspace(getHost(), workspace.root);
      if (epoch !== workspaceEpoch) return;
      set({ workspace: next });
    } catch {
      /* keep the optimistic list if a re-list fails */
    }
  };

  let busyGeneration = 0;
  const beginBusy = (busy: BusyState): (() => void) => {
    const generation = ++busyGeneration;
    set({ busy });
    return () => {
      if (generation === busyGeneration) set({ busy: null });
    };
  };

  const fail = (message: string) => set({ errorMessage: message });
  const succeed = () => {
    if (get().errorMessage) set({ errorMessage: null });
  };

  const patchActiveTab = (partial: Partial<DocumentTab>) => {
    const state = get();
    const nextPartial = partial.dirty === true ? { ...partial, preview: false } : partial;
    const tabs = state.tabs.map((tab) => (tab.id === state.activeTabId ? { ...tab, ...nextPartial } : tab));
    set({
      tabs,
      ...(partial.model !== undefined ? { model: partial.model } : {}),
      ...(partial.path !== undefined ? { path: partial.path } : {}),
      ...(partial.dirty !== undefined ? { dirty: partial.dirty } : {}),
      ...(partial.lastSavedAt !== undefined ? { lastSavedAt: partial.lastSavedAt } : {}),
      ...(partial.lastSavedContent !== undefined ? { lastSavedContent: partial.lastSavedContent } : {}),
      ...(partial.syncGeneration !== undefined ? { syncGeneration: partial.syncGeneration } : {}),
      ...(partial.sourceGeneration !== undefined ? { sourceGeneration: partial.sourceGeneration } : {}),
      ...(partial.editGeneration !== undefined ? { editGeneration: partial.editGeneration } : {}),
      ...(partial.documentUndo !== undefined ? { documentUndo: partial.documentUndo } : {})
    });
  };

  const persistActiveTab = (): DocumentTab[] => snapshotActiveTab(get());

  const activateTab = (tab: DocumentTab, bumpSync = true) => {
    const nextTab = bumpSync ? { ...tab, syncGeneration: get().syncGeneration + 1 } : tab;
    const tabs = persistActiveTab().map((entry) => (entry.id === nextTab.id ? nextTab : entry));
    set({
      tabs,
      activeTabId: nextTab.id,
      ...activeDocumentFields(nextTab)
    });
  };

  const appendTab = (tab: DocumentTab) => {
    const nextTab = { ...tab, syncGeneration: get().syncGeneration + 1 };
    const tabs = [...persistActiveTab(), nextTab];
    set({
      tabs,
      activeTabId: nextTab.id,
      ...activeDocumentFields(nextTab)
    });
  };

  const commitTiptap = (doc: TiptapNode) => {
    try {
      const ast = tiptapToAst(doc);
      rewriteDisplayBlobsInTree(ast as { [key: string]: unknown });
      const current = get().model;
      const projection = visualProjection(current.ast);
      const next = applyVisualDocument(current, ast, {
        previous: projection.ast,
        origins: projection.origins,
        workspaceMdoc: get().workspace?.workspaceMdoc
      });
      if (next.source === current.source) return;
      const documentUndo = applyingDocumentUndo
        ? get().documentUndo
        : recordDocumentChange(get().documentUndo, current.source, next.source, "text");
      patchActiveTab({
        model: next,
        dirty: next.source !== get().lastSavedContent,
        editGeneration: get().editGeneration + 1,
        documentUndo
      });
    } catch (error) {
      console.error("Could not apply visual edits", error);
    }
  };

  const flushVisualEdits = () => {
    if (applyTimer != null) {
      clearTimeout(applyTimer);
      applyTimer = null;
    }
    const pending = pendingTiptap;
    pendingTiptap = null;
    if (pending && pending.tabId === get().activeTabId) commitTiptap(pending.doc);
  };

  const commitSource = (source: string) => {
    const previous = get().model.source;
    const model = modelFrom(source, get().workspace?.workspaceMdoc);
    if (model.source === previous) return;
    const documentUndo = applyingDocumentUndo
      ? get().documentUndo
      : recordDocumentChange(get().documentUndo, previous, model.source, "text");
    patchActiveTab({
      model,
      dirty: model.source !== get().lastSavedContent,
      sourceGeneration: get().sourceGeneration + 1,
      editGeneration: get().editGeneration + 1,
      documentUndo
    });
  };

  const applyRestoredSource = (source: string, documentUndo: DocumentUndoState) => {
    applyingDocumentUndo = true;
    try {
      const model = modelFrom(source, get().workspace?.workspaceMdoc);
      patchActiveTab({
        model,
        dirty: source !== get().lastSavedContent,
        syncGeneration: get().syncGeneration + 1,
        sourceGeneration: get().sourceGeneration + 1,
        editGeneration: get().editGeneration + 1,
        documentUndo
      });
    } finally {
      applyingDocumentUndo = false;
    }
  };

  const flushSourceEdits = () => {
    if (sourceTimer != null) {
      clearTimeout(sourceTimer);
      sourceTimer = null;
    }
    const pending = pendingSource;
    pendingSource = null;
    if (pending && pending.tabId === get().activeTabId) commitSource(pending.source);
  };

  const readDiskSnapshot = async (path: string): Promise<string | null> => {
    try {
      return await getHost().files.read(path);
    } catch {
      return null;
    }
  };

  /** Replace a tab with the text that is currently on disk (discards local edits). */
  const reloadTabFromDisk = (tabId: string, content: string) => {
    const model = modelFrom(content, get().workspace?.workspaceMdoc);
    const savedAt = Date.now();
    const tabs = persistActiveTab().map((tab) =>
      tab.id === tabId
        ? {
            ...tab,
            model,
            dirty: false,
            lastSavedAt: savedAt,
            lastSavedContent: content,
            syncGeneration: get().syncGeneration + 1,
            sourceGeneration: get().sourceGeneration + 1,
            editGeneration: get().editGeneration + 1,
            documentUndo: emptyDocumentUndo()
          }
        : tab
    );
    clearAssistantBaseline(tabId);
    const active = tabs.find((tab) => tab.id === get().activeTabId);
    set({ tabs, ...(active ? activeDocumentFields(active) : {}) });
  };

  /**
   * Record a completed write against the tab it started from, not whichever tab
   * happens to be active when the disk handshake finishes. Edits typed while the
   * write was in flight stay in the model and keep the tab dirty.
   */
  const markSaved = (tabId: string, path: string, content: string) => {
    const savedAt = Date.now();
    const tabs = persistActiveTab().map((tab) =>
      tab.id === tabId
        ? {
            ...tab,
            path,
            dirty: tab.model.source !== content,
            lastSavedAt: savedAt,
            lastSavedContent: content
          }
        : tab
    );
    if (tabs.find((tab) => tab.id === tabId)?.dirty === false) clearAssistantBaseline(tabId);
    const active = tabs.find((tab) => tab.id === get().activeTabId);
    set({
      tabs,
      ...(active
        ? {
            path: active.path,
            dirty: active.dirty,
            lastSavedAt: active.lastSavedAt,
            lastSavedContent: active.lastSavedContent
          }
        : {})
    });
    rememberSavedFile(path, content);
    void clearCrashDraft();
  };

  /**
   * Write one tab to disk. Saving a background tab must not change the document
   * the user is looking at, so this never activates the tab it saves.
   */
  const writeTabContent = async (
    tabId: string,
    options?: { ignoreExternalChange?: boolean }
  ): Promise<boolean> => {
    flushVisualEdits();
    flushSourceEdits();
    const tab = persistActiveTab().find((entry) => entry.id === tabId);
    if (!tab) return false;
    const host = getHost();
    const content = serializedDocument(tab.model);
    if (!tab.path) {
      const next = await withFilePicker(async () => {
        try {
          return await host.files.saveAs(content, "document.md");
        } catch (error) {
          console.error("Could not save document", error);
          fail(SAVE_FAILED);
          return null;
        }
      });
      if (!next) return false;
      beginBusy({ kind: "save", label: "Saving…", blocking: false });
      try {
        markSaved(tabId, next, content);
        succeed();
      } finally {
        set({ busy: null });
      }
      // A file saved inside the open project shows up in the sidebar.
      void reloadWorkspace();
      return true;
    }
    const path = tab.path;
    if (!options?.ignoreExternalChange) {
      const diskContent = await readDiskSnapshot(path);
      const decision = diskChange({
        diskContent,
        lastSavedContent: tab.lastSavedContent,
        pendingContent: content
      });
      if (decision === "external" && diskContent != null) {
        set({ externalDialog: { tabId, path, incoming: diskContent } });
        return false;
      }
    }
    beginBusy({ kind: "save", label: "Saving…", blocking: false });
    try {
      await primeWrite(path);
      await yieldPaint();
      await host.files.save({ path, content });
      markSaved(tabId, path, content);
      succeed();
      return true;
    } catch (error) {
      if (isNotAllowedError(error)) {
        const next = await withFilePicker(async () => {
          try {
            return await host.files.saveAs(content, path);
          } catch (fallback) {
            console.error("Could not save document", fallback);
            fail(SAVE_FAILED);
            return null;
          }
        });
        if (!next) return false;
        markSaved(tabId, next, content);
        succeed();
        return true;
      }
      console.error("Could not save document", error);
      fail(SAVE_FAILED);
      return false;
    } finally {
      set({ busy: null });
    }
  };

  /** One `untitledDocument()` call so the model and its saved baseline agree. */
  const freshUntitledTab = () => {
    const source = untitledDocument();
    return createUntitledTab(modelFrom(source), source);
  };

  const initialTab = freshUntitledTab();

  return {
  tabs: [initialTab],
  activeTabId: initialTab.id,
  model: initialTab.model,
  path: initialTab.path,
  dirty: initialTab.dirty,
  view: "document",
  zoom: 1,
  uiScale: typeof window === "undefined" ? 1 : readStoredUiScale(),
  chromeScale:
    typeof document === "undefined"
      ? 1
      : Number(document.documentElement.dataset.omarchyChromeScale ?? "1") || 1,
  ribbon: "home",
  left: "properties",
  leftOpen: true,
  rightOpen: true,
  rightPanel: "assistant",
  mobileSheet: null,
  paletteOpen: false,
  findOpen: false,
  findQuery: "",
  findReplaceOpen: false,
  setFindReplaceOpen: (findReplaceOpen) => set({ findReplaceOpen }),
  workspace: null,
  externalDialog: null,
  recentFiles: [],
  recentProjects: [],
  updateStatus: null,
  updatesSupported: false,
  connectUpdates: () => {
    const updates = getHost().app.updates;
    if (!updates) return () => undefined;
    let active = true;
    void updates
      .status()
      .then((status) => {
        // Development builds report "unsupported": keep the File tab clean there.
        if (active) set({ updateStatus: status, updatesSupported: status.state !== "unsupported" });
      })
      .catch(() => undefined);
    const stop = updates.onStatus((status) => set({ updateStatus: status }));
    return () => {
      active = false;
      stop();
    };
  },
  checkForUpdates: async () => {
    const updates = getHost().app.updates;
    if (!updates) return;
    set({ updateStatus: { state: "checking" } });
    try {
      set({ updateStatus: await updates.check() });
    } catch (error) {
      console.error("Could not check for updates", error);
      set({ updateStatus: { state: "error", message: "Could not check for updates." } });
    }
  },
  installUpdate: async () => {
    const updates = getHost().app.updates;
    if (!updates || get().updateStatus?.state !== "downloaded") return;
    flushVisualEdits();
    flushSourceEdits();
    if (!(await get().saveAllDirty())) return;
    await updates.install();
  },
  loadRecentFiles: async () => {
    const host = getHost();
    if (!host.files.openRecent) {
      if (get().recentFiles.length || get().recentProjects.length) set({ recentFiles: [], recentProjects: [] });
      return;
    }
    try {
      const prefs = await host.app.getPreferences();
      set({
        recentFiles: sanitizeRecentFiles(prefs?.recentFiles),
        recentProjects: sanitizeRecentFiles(prefs?.recentProjects)
      });
    } catch (error) {
      console.error("Could not read recent files", error);
    }
  },
  openRecentFile: async (filePath) => {
    const host = getHost();
    if (!host.files.openRecent) return;
    beginBusy({ kind: "open", label: "Opening document…", blocking: true });
    try {
      const preloaded = await host.files.openRecent(filePath);
      await get().openWorkspaceFile(preloaded.path, { preview: false, preloaded });
      await get().loadRecentFiles();
    } catch (error) {
      console.error("Could not open a recent file", error);
      fail(OPEN_FAILED);
    } finally {
      set({ busy: null });
    }
  },
  openRecentProject: async (folderPath) => {
    const host = getHost();
    if (!host.files.openRecentFolder) return;
    try {
      const root = await host.files.openRecentFolder(folderPath);
      await get().openFolderPath(root);
      await get().loadRecentFiles();
    } catch (error) {
      console.error("Could not open a recent project", error);
      fail("Could not open that project.");
    }
  },
  removeRecentFile: async (filePath) => {
    set((s) => ({ recentFiles: forgetRecentFile(s.recentFiles, filePath) }));
    const host = getHost();
    if (!host.files.removeRecent) return;
    try {
      await host.files.removeRecent(filePath);
    } catch (error) {
      console.error("Could not remove recent file", error);
      await get().loadRecentFiles();
    }
  },
  removeRecentProject: async (folderPath) => {
    set((s) => ({ recentProjects: forgetRecentFile(s.recentProjects, folderPath) }));
    const host = getHost();
    if (!host.files.removeRecentFolder) return;
    try {
      await host.files.removeRecentFolder(folderPath);
    } catch (error) {
      console.error("Could not remove recent project", error);
      await get().loadRecentFiles();
    }
  },
  resolveExternalConflict: async (choice) => {
    const prompt = get().externalDialog;
    if (!prompt) return;
    set({ externalDialog: null });
    if (choice === "cancel") return;
    if (choice === "overwrite") {
      await writeTabContent(prompt.tabId, { ignoreExternalChange: true });
      return;
    }
    reloadTabFromDisk(prompt.tabId, prompt.incoming);
  },
  syncGeneration: 0,
  sourceGeneration: 0,
  editGeneration: 0,
  lastSavedAt: initialTab.lastSavedAt,
  lastDraftAt: null,
  lastSavedContent: initialTab.lastSavedContent,
  showChangeBars: typeof window === "undefined" ? true : readShowChangeBars(),
  setShowChangeBars: (show) => {
    writeShowChangeBars(show);
    set({ showChangeBars: show });
  },
  themePage: typeof window === "undefined" ? false : readThemePage(),
  setThemePage: (enabled) => {
    writeThemePage(enabled);
    set({ themePage: enabled });
  },
  commitChange: (source) => {
    flushVisualEdits();
    flushSourceEdits();
    const previous = get().model.source;
    const model = modelFrom(source, get().workspace?.workspaceMdoc);
    if (model.source === previous) return;
    patchActiveTab({
      model,
      dirty: model.source !== get().lastSavedContent,
      syncGeneration: get().syncGeneration + 1,
      sourceGeneration: get().sourceGeneration + 1,
      editGeneration: get().editGeneration + 1,
      documentUndo: recordDocumentChange(get().documentUndo, previous, model.source, "change-bar")
    });
  },
  documentUndo: initialTab.documentUndo,
  busy: null,
  errorMessage: null,
  setErrorMessage: (errorMessage) => set({ errorMessage }),
  noticeMessage: null,
  showNotice: (message) => {
    if (noticeTimer != null) clearTimeout(noticeTimer);
    if (!message) {
      noticeTimer = null;
      set({ noticeMessage: null });
      return;
    }
    set({ noticeMessage: message });
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      set({ noticeMessage: null });
    }, NOTICE_MS);
  },
  flushPendingEdits: () => {
    flushVisualEdits();
    flushSourceEdits();
  },
  finishBusy: (kinds) => {
    const busy = get().busy;
    if (!busy) return;
    if (!kinds || kinds.includes(busy.kind)) set({ busy: null });
  },
  applySource: (source) => {
    pendingSource = { source, tabId: get().activeTabId };
    if (sourceTimer != null) return;
    sourceTimer = setTimeout(() => {
      sourceTimer = null;
      flushSourceEdits();
    }, SOURCE_APPLY_MS);
  },
  applyTiptap: (doc) => {
    pendingTiptap = { doc, tabId: get().activeTabId };
    if (applyTimer != null) return;
    applyTimer = setTimeout(() => {
      applyTimer = null;
      flushVisualEdits();
    }, VISUAL_APPLY_MS);
  },
  setView: (view) => {
    flushVisualEdits();
    flushSourceEdits();
    set({ view: view === "source" ? "source" : "document" });
  },
  setRibbon: (ribbon) => set({ ribbon }),
  setLeft: (left) => {
    const panel = resolveLeftPanel(left);
    const compact = isMobileChrome();
    set(compact ? { left: panel, mobileSheet: "workspace" } : { left: panel, leftOpen: true });
  },
  newDocument: () => {
    discardPendingVisual();
    discardPendingSource();
    void clearCrashDraft();
    appendTab(freshUntitledTab());
  },
  switchTab: (tabId) => {
    if (tabId === get().activeTabId) return;
    flushVisualEdits();
    flushSourceEdits();
    discardPendingVisual();
    discardPendingSource();
    const tab = persistActiveTab().find((entry) => entry.id === tabId);
    if (!tab) return;
    activateTab(tab);
    discardPendingVisual();
    discardPendingSource();
  },
  pinTab: (tabId) => {
    const tabs = persistActiveTab();
    const current = tabs.find((tab) => tab.id === tabId);
    if (!current?.preview) return;
    set({ tabs: pinDocumentTab(tabs, tabId) });
  },
  closeTab: (tabId) => {
    flushVisualEdits();
    flushSourceEdits();
    discardPendingVisual();
    discardPendingSource();
    let tabs = persistActiveTab();
    const closing = tabs.find((tab) => tab.id === tabId);
    if (!closing) return;
    clearTabViewPosition(tabId);
    const nextId = tabId === get().activeTabId ? neighborTabId(tabs, tabId) : null;
    tabs = tabs.filter((tab) => tab.id !== tabId);
    if (!tabs.length) {
      void clearCrashDraft();
      const fresh = freshUntitledTab();
      set({
        tabs: [fresh],
        activeTabId: fresh.id,
        ...activeDocumentFields(fresh)
      });
      return;
    }
    if (tabId === get().activeTabId) {
      const nextTab = tabs.find((tab) => tab.id === nextId) ?? tabs[0];
      if (!nextTab) return;
      set({ tabs });
      activateTab(nextTab);
      return;
    }
    set({ tabs });
  },
  openFile: async () => {
    const result = await withFilePicker(async () => {
      try {
        return await getHost().files.open();
      } catch (error) {
        console.error("Could not open document", error);
        fail(OPEN_FAILED);
        return null;
      }
    });
    if (!result) return;
    discardPendingVisual();
    discardPendingSource();
    const existing = findTabByPath(get().tabs, result.path);
    if (existing) {
      get().switchTab(existing.id);
      return;
    }
    beginBusy({ kind: "open", label: "Opening document…", blocking: true });
    await yieldPaint();
    try {
      const model = modelFrom(result.content, get().workspace?.workspaceMdoc);
      void clearCrashDraft();
      const revealed = {
        ...createTabFromOpen(result.path, result.content, model),
        syncGeneration: get().syncGeneration + 1
      };
      set({
        tabs: commitOpenedWorkspaceTab(persistActiveTab(), revealed, null),
        activeTabId: revealed.id,
        ...activeDocumentFields(revealed),
        busy: null
      });
      await yieldPaint();
      succeed();
      await get().loadRecentFiles();
    } catch (error) {
      console.error("Could not open document", error);
      fail(OPEN_FAILED);
      set({ busy: null });
    }
  },
  saveFile: async () => {
    await writeTabContent(get().activeTabId);
  },
  saveFileAs: async () => {
    flushVisualEdits();
    flushSourceEdits();
    const tabId = get().activeTabId;
    const content = serializedDocument(get().model);
    const next = await withFilePicker(async () => {
      try {
        return await getHost().files.saveAs(content, get().path ?? "document.md");
      } catch (error) {
        console.error("Could not save document", error);
        fail(SAVE_FAILED);
        return null;
      }
    });
    if (!next) return;
    beginBusy({ kind: "save", label: "Saving…", blocking: false });
    try {
      markSaved(tabId, next, content);
      succeed();
    } finally {
      set({ busy: null });
    }
    // A file saved inside the open project shows up in the sidebar.
    void reloadWorkspace();
    await get().loadRecentFiles();
  },
  saveTab: async (tabId) => {
    flushVisualEdits();
    flushSourceEdits();
    const tab = persistActiveTab().find((entry) => entry.id === tabId);
    if (!tab?.dirty) return true;
    const saved = await writeTabContent(tabId);
    return saved && !persistActiveTab().some((entry) => entry.id === tabId && entry.dirty);
  },
  saveAllDirty: async () => {
    flushVisualEdits();
    flushSourceEdits();
    const dirty = persistActiveTab().filter((tab) => tab.dirty);
    const ordered = [...dirty.filter((tab) => tab.path), ...dirty.filter((tab) => !tab.path)];
    for (const tab of ordered) {
      const saved = await get().saveTab(tab.id);
      if (!saved) return false;
    }
    return true;
  },
  openFolder: async () => {
    const root = await withFilePicker(async () => {
      try {
        return await getHost().files.openFolder();
      } catch (error) {
        console.error("Could not open project", error);
        fail("Could not open that project.");
        return null;
      }
    });
    if (!root) return;
    await get().openFolderPath(root);
    await get().loadRecentFiles();
  },
  openFolderPath: async (root) => {
    const epoch = ++workspaceEpoch;
    beginBusy({ kind: "folder", label: "Opening project…", blocking: true });
    await yieldPaint();
    try {
      const listed = await listWorkspace(getHost(), root);
      if (epoch !== workspaceEpoch) return;
      set({
        workspace: listed,
        busy: { kind: "folder", label: "Indexing project…", blocking: false }
      });
      await yieldPaint();
      const workspace = await indexWorkspace(getHost(), listed);
      if (epoch !== workspaceEpoch) return;
      set({ workspace, busy: null });
      succeed();
    } catch (error) {
      console.error("Could not open project", error);
      if (epoch === workspaceEpoch) {
        fail("Could not open that project.");
        set({ busy: null });
      }
    }
  },
  openWorkspaceFile: async (filePath, options) => {
    flushVisualEdits();
    flushSourceEdits();
    const background = options?.background === true;
    if (!background) {
      discardPendingVisual();
      discardPendingSource();
    }
    const previewRequested = options?.preview === true;
    const mode = previewRequested ? "preview" : "pinned";
    const early = resolveWorkspaceTabOpen(persistActiveTab(), filePath, mode);
    if (early.existingId) {
      if (background) {
        set({ tabs: early.tabs });
        return;
      }
      set({ tabs: early.tabs, mobileSheet: null });
      get().switchTab(early.existingId);
      return;
    }
    const normalized = normalizeTabPath(filePath);
    const seq = ++workspaceOpenSeq;
    const prev = pendingWorkspaceOpens.get(normalized);
    const preview = prev?.preview === false ? false : previewRequested;
    pendingWorkspaceOpens.set(normalized, { seq, preview });
    const host = getHost();
    if (!background) {
      beginBusy({ kind: "workspace", label: "Opening document…", blocking: true });
      await yieldPaint();
    }
    try {
      const result = options?.preloaded ?? (await host.files.openPath(filePath));
      const pending = pendingWorkspaceOpens.get(normalized);
      if (!pending || pending.seq !== seq) return;
      pendingWorkspaceOpens.delete(normalized);
      const plan = resolveWorkspaceTabOpen(
        persistActiveTab(),
        result.path,
        pending.preview ? "preview" : "pinned"
      );
      if (!background) void clearCrashDraft();
      if (plan.existingId) {
        if (background) {
          set({ tabs: plan.tabs });
          return;
        }
        set({ tabs: plan.tabs, mobileSheet: null, busy: null });
        get().switchTab(plan.existingId);
        succeed();
        await yieldPaint();
        return;
      }
      const nextTab = createTabFromOpen(
        result.path,
        result.content,
        modelFrom(result.content, get().workspace?.workspaceMdoc),
        pending.preview
      );
      if (background) {
        const replaceId = plan.replaceId === get().activeTabId ? null : plan.replaceId;
        set({
          tabs: commitOpenedWorkspaceTab(persistActiveTab(), nextTab, replaceId, {
            background: true
          })
        });
        return;
      }
      const revealed = { ...nextTab, syncGeneration: get().syncGeneration + 1 };
      set({
        tabs: commitOpenedWorkspaceTab(persistActiveTab(), revealed, plan.replaceId),
        activeTabId: revealed.id,
        mobileSheet: null,
        busy: null,
        ...activeDocumentFields(revealed)
      });
      discardPendingVisual();
      discardPendingSource();
      succeed();
      await yieldPaint();
    } catch (error) {
      console.error("Could not open document", error);
      if (pendingWorkspaceOpens.get(normalized)?.seq === seq) {
        pendingWorkspaceOpens.delete(normalized);
        fail(OPEN_FAILED);
        if (!background) set({ busy: null });
      }
    }
  },
  openWorkspaceFileByTitle: async (title, options) => {
    const { workspace, path } = get();
    if (!workspace) return false;
    const resolved = resolveWikiTarget(workspace.index, path ?? "", title);
    if (!resolved) return false;
    await get().openWorkspaceFile(resolved, options);
    return true;
  },
  refreshWorkspace: () => reloadWorkspace(),
  createWorkspaceFile: async (parentPath, name) => {
    flushVisualEdits();
    flushSourceEdits();
    const workspace = get().workspace;
    if (!workspace?.root) throw new Error("Open a project first");
    const fileName = normalizeNewFileName(name);
    if (!isValidWorkspaceEntryName(fileName)) throw new Error("Enter a valid file name");
    const unique = uniqueChildName(childNamesInFolder(workspace.files, parentPath, workspace.root), fileName);
    const dest = joinWorkspacePath(parentPath, unique);
    const host = getHost();
    const content = isMarkdownFileName(unique) ? untitledDocument() : "";
    await primeWrite(dest);
    await host.files.write(dest, content);
    set({
      workspace: {
        ...workspace,
        files: upsertWorkspaceFile(workspace.files, { path: dest, name: unique, isDirectory: false })
      }
    });
    await reloadWorkspace();
    return dest;
  },
  createWorkspaceFolder: async (parentPath, name) => {
    flushVisualEdits();
    flushSourceEdits();
    const workspace = get().workspace;
    if (!workspace?.root) throw new Error("Open a project first");
    const folderName = name.trim();
    if (!isValidWorkspaceEntryName(folderName)) throw new Error("Enter a valid folder name");
    const unique = uniqueChildName(childNamesInFolder(workspace.files, parentPath, workspace.root), folderName);
    const dest = joinWorkspacePath(parentPath, unique);
    await primeWrite(dest);
    await getHost().files.mkdir(dest);
    set({
      workspace: {
        ...workspace,
        files: upsertWorkspaceFile(workspace.files, { path: dest, name: unique, isDirectory: true })
      }
    });
    await reloadWorkspace();
    return dest;
  },
  renameWorkspaceEntry: async (fromPath, newName) => {
    flushVisualEdits();
    flushSourceEdits();
    const workspace = get().workspace;
    if (!workspace?.root) throw new Error("Open a project first");
    const nextName = newName.trim();
    if (!isValidWorkspaceEntryName(nextName)) throw new Error("Enter a valid name");
    const parent = workspaceParentPath(fromPath, workspace.root);
    const dest = joinWorkspacePath(parent, nextName);
    const destNorm = dest.replace(/\\/g, "/");
    const fromNorm = fromPath.replace(/\\/g, "/");
    if (destNorm === fromNorm) return fromPath;
    const currentName = workspaceEntryName(fromPath);
    const taken = childNamesInFolder(workspace.files, parent, workspace.root);
    if (taken.some((n) => n.toLowerCase() === nextName.toLowerCase() && n !== currentName)) {
      throw new Error("A file or folder with that name already exists");
    }
    await primeWrite(fromPath);
    await getHost().files.rename(fromPath, dest);
    const tabs = persistActiveTab().map((tab) => {
      if (!tab.path) return tab;
      const nextPath = rewriteWorkspacePath(tab.path, fromPath, dest);
      if (nextPath === tab.path) return tab;
      return { ...tab, path: nextPath };
    });
    const active = tabs.find((tab) => tab.id === get().activeTabId);
    set({
      tabs,
      ...(active ? { path: active.path } : {})
    });
    await reloadWorkspace();
    return dest;
  },
  copyWorkspaceEntry: async (fromPath, toParentPath) => {
    flushVisualEdits();
    flushSourceEdits();
    const workspace = get().workspace;
    if (!workspace?.root) throw new Error("Open a project first");
    const name = fromPath.split(/[/\\]/).pop() || fromPath;
    const unique = uniqueChildName(childNamesInFolder(workspace.files, toParentPath, workspace.root), name);
    const dest = joinWorkspacePath(toParentPath, unique);
    await primeWrite(fromPath);
    await getHost().files.copy(fromPath, dest);
    await reloadWorkspace();
    return dest;
  },
  deleteWorkspaceEntry: async (targetPath) => {
    flushVisualEdits();
    flushSourceEdits();
    const workspace = get().workspace;
    if (!workspace?.root) throw new Error("Open a project first");
    if (targetPath === workspace.root) throw new Error("Cannot delete the open project");
    await primeWrite(targetPath);
    await getHost().files.remove(targetPath);
    let tabs = persistActiveTab();
    const closingIds = tabs
      .filter((tab) => tab.path && isPathOrDescendant(tab.path, targetPath))
      .map((tab) => tab.id);
    for (const tabId of closingIds) {
      tabs = tabs.filter((tab) => tab.id !== tabId);
    }
    if (!tabs.length) {
      const fresh = freshUntitledTab();
      set({ tabs: [fresh], activeTabId: fresh.id, ...activeDocumentFields(fresh) });
    } else if (!tabs.some((tab) => tab.id === get().activeTabId)) {
      const nextTab = tabs[0];
      if (nextTab) {
        set({ tabs });
        activateTab(nextTab);
      }
    } else {
      set({ tabs });
    }
    await reloadWorkspace();
  },
  exportPdf: async () => {
    flushVisualEdits();
    flushSourceEdits();
    const endBusy = beginBusy({ kind: "export", label: "Preparing PDF…", blocking: true });
    await yieldPaint();
    try {
      const prepared = await preparePrintHtml(get());
      await getHost().export.pdf(prepared.html, {
        suggestedName: prepared.suggestedName,
        sourcePath: prepared.path
      });
      succeed();
    } catch (error) {
      console.error("Could not export PDF", error);
      fail("Could not export the PDF.");
    } finally {
      endBusy();
    }
  },
  exportDocx: async () => {
    flushVisualEdits();
    flushSourceEdits();
    const endBusy = beginBusy({ kind: "export", label: "Preparing DOCX…", blocking: true });
    await yieldPaint();
    try {
      const state = get();
      const prepared = await prepareDocxBytes({
        model: state.model,
        path: state.path,
        workspaceRoot: state.workspace?.root ?? null
      });
      endBusy();
      const saved = await getHost().export.docx(prepared.bytes, {
        suggestedName: prepared.suggestedName,
        sourcePath: state.path
      });
      if (saved) succeed();
    } catch (error) {
      console.error("Could not export DOCX", error);
      fail("Could not export the DOCX.");
      endBusy();
    }
  },
  printDocument: async () => {
    if (get().busy?.blocking) return;
    const endBusy = beginBusy({
      kind: "export",
      label: getHost().platform === "electron" && /Linux/i.test(navigator.userAgent) ? "Print preview…" : "Preparing print…",
      blocking: true
    });
    flushVisualEdits();
    flushSourceEdits();
    await yieldPaint();
    try {
      const prepared = await preparePrintHtml(get());
      await getHost().export.print(prepared.html, {
        suggestedName: prepared.suggestedName,
        pageWidthMicrons: prepared.pageWidthMicrons,
        pageHeightMicrons: prepared.pageHeightMicrons
      });
      succeed();
    } catch (error) {
      console.error("Could not print document", error);
      fail("Could not print the document.");
    } finally {
      endBusy();
    }
  },
  exportHtml: async () => {
    flushVisualEdits();
    flushSourceEdits();
    const endBusy = beginBusy({ kind: "export", label: "Preparing HTML…", blocking: true });
    await yieldPaint();
    try {
      const prepared = await preparePrintHtml(get());
      endBusy();
      const saved = await getHost().files.saveAs(
        prepared.html,
        (prepared.path ?? "document").replace(/\.md$/, "") + ".html"
      );
      if (saved) succeed();
    } catch (error) {
      console.error("Could not export HTML", error);
      fail("Could not export the HTML.");
      endBusy();
    }
  },
  patchMdoc: (mdoc) => {
    // A debounced visual edit may still be pending: without flushing it the
    // patch is applied to the stale model and the editor is reset from it,
    // silently dropping the last few edits.
    flushVisualEdits();
    flushSourceEdits();
    const current = get().model;
    let yaml = current.yamlCst;
    if (yaml) yaml.set("mdoc", mdoc);
    else {
      yaml = parseDocument(`mdoc: {}\n`);
      yaml.set("mdoc", mdoc);
    }
    const next = openDocument(composeWithYaml(yaml, current.body, Boolean(current.head)), {
      workspaceMdoc: get().workspace?.workspaceMdoc
    });
    if (next.source === current.source) return;
    patchActiveTab({
      model: next,
      dirty: next.source !== get().lastSavedContent,
      syncGeneration: get().syncGeneration + 1,
      editGeneration: get().editGeneration + 1,
      documentUndo: recordDocumentChange(
        get().documentUndo,
        current.source,
        next.source,
        mdocUndoKind(current.mdoc, mdoc)
      )
    });
  },
  patchFrontmatter: (patch) => {
    flushVisualEdits();
    flushSourceEdits();
    const current = get().model;
    const next = setFrontmatterValues(current, patch, get().workspace?.workspaceMdoc);
    if (next.source === current.source) return;
    patchActiveTab({
      model: next,
      dirty: next.source !== get().lastSavedContent,
      editGeneration: get().editGeneration + 1,
      documentUndo: recordDocumentChange(
        get().documentUndo,
        current.source,
        next.source,
        frontmatterUndoKind(patch)
      )
    });
  },
  removeFrontmatterKey: (key) => {
    flushVisualEdits();
    flushSourceEdits();
    const current = get().model;
    const next = deleteFrontmatterKey(current, key, get().workspace?.workspaceMdoc);
    if (next.source === current.source) return;
    patchActiveTab({
      model: next,
      dirty: next.source !== get().lastSavedContent,
      editGeneration: get().editGeneration + 1,
      documentUndo: recordDocumentChange(get().documentUndo, current.source, next.source, "frontmatter")
    });
  },
  replaceFrontmatterModel: (model) => {
    flushVisualEdits();
    flushSourceEdits();
    const current = get().model;
    if (model.source === current.source) return;
    patchActiveTab({
      model,
      dirty: (model.source ?? "") !== get().lastSavedContent,
      editGeneration: get().editGeneration + 1,
      documentUndo: recordDocumentChange(get().documentUndo, current.source, model.source ?? "", "frontmatter")
    });
  },
  setZoom: (zoom) => set({ zoom: Math.min(2, Math.max(0.5, Math.round(zoom * 100) / 100)) }),
  setUiScale: (scale) => set({ uiScale: applyUiScale(scale) }),
  setChromeScale: (scale) => set({ chromeScale: Number.isFinite(scale) && scale > 0 ? scale : 1 }),
  toggleLeft: () => set({ leftOpen: !get().leftOpen }),
  toggleProperties: () => {
    if (isMobileChrome()) {
      set({ mobileSheet: get().mobileSheet === "properties" ? null : "properties" });
      return;
    }
    const { leftOpen, left } = get();
    if (leftOpen && left === "properties") set({ leftOpen: false });
    else set({ leftOpen: true, left: "properties" });
  },
  showRightPanel: (panel) => {
    // Narrow screens have no sidebar: the assistant opens as a full-height sheet.
    if (panel === "assistant" && isMobileChrome()) {
      set({ mobileSheet: get().mobileSheet === "assistant" ? null : "assistant" });
      return;
    }
    const { rightOpen, rightPanel } = get();
    if (rightOpen && rightPanel === panel) set({ rightOpen: false });
    else set({ rightOpen: true, rightPanel: panel });
  },
  setMobileSheet: (mobileSheet) => set({ mobileSheet }),
  setPalette: (paletteOpen) => set({ paletteOpen }),
  setFind: (findOpen, query) => set({ findOpen, findQuery: query ?? get().findQuery }),
  saveDraft: async () => {
    if (draftWrite) return;
    const state = get();
    if (!state.dirty || state.busy?.kind === "save") return;
    flushVisualEdits();
    flushSourceEdits();
    const next = get();
    if (!next.dirty || next.busy?.kind === "save") return;
    draftWrite = (async () => {
      try {
        const content = serializedDocument(next.model);
        await writeCrashDraft(content, {
          path: next.path,
          title: displayDocumentTitle(next.model.frontmatter, next.path)
        });
        set({ lastDraftAt: Date.now() });
      } catch (error) {
        console.error("Crash draft failed", error);
      }
    })().finally(() => {
      draftWrite = null;
    });
    await draftWrite;
  },
  applyAssistantEdit: (tabId, nextSource, editId) => {
    flushVisualEdits();
    flushSourceEdits();
    const tabs = persistActiveTab();
    const tab = tabs.find((entry) => entry.id === tabId);
    if (!tab) return false;
    const model = modelFrom(nextSource, get().workspace?.workspaceMdoc);
    if (tab.id !== get().activeTabId) {
      const previous = tab.model.source;
      if (model.source === previous) return true;
      noteAssistantBaseline(tabId, previous);
      set({
        tabs: tabs.map((entry) =>
          entry.id === tabId
            ? {
                ...entry,
                model,
                dirty: model.source !== entry.lastSavedContent,
                syncGeneration: entry.syncGeneration + 1,
                sourceGeneration: entry.sourceGeneration + 1,
                editGeneration: entry.editGeneration + 1,
                documentUndo: recordDocumentChange(
                  entry.documentUndo,
                  previous,
                  model.source,
                  `assistant:${editId}`
                )
              }
            : entry
        )
      });
      return true;
    }
    const previous = get().model.source;
    if (model.source === previous) return true;
    noteAssistantBaseline(tabId, previous);
    patchActiveTab({
      model,
      dirty: model.source !== get().lastSavedContent,
      syncGeneration: get().syncGeneration + 1,
      sourceGeneration: get().sourceGeneration + 1,
      editGeneration: get().editGeneration + 1,
      // A kind unique to this edit never coalesces with typing or another edit.
      documentUndo: recordDocumentChange(get().documentUndo, previous, model.source, `assistant:${editId}`)
    });
    return true;
  },
  readOpenBuffer: (target) => {
    flushVisualEdits();
    flushSourceEdits();
    const tabs = persistActiveTab();
    const tab =
      typeof target === "string"
        ? tabs.find((entry) => entry.path != null && normalizeTabPath(entry.path) === normalizeTabPath(target))
        : tabs.find((entry) => entry.id === target.tabId);
    return tab ? { tabId: tab.id, source: tab.model.source } : null;
  },
  undoDocument: () => {
    flushVisualEdits();
    flushSourceEdits();
    const current = get().model.source;
    const next = undoDocumentChange(get().documentUndo, current);
    if (!next) return false;
    applyRestoredSource(next.source, next.state);
    return true;
  },
  redoDocument: () => {
    flushVisualEdits();
    flushSourceEdits();
    const current = get().model.source;
    const next = redoDocumentChange(get().documentUndo, current);
    if (!next) return false;
    applyRestoredSource(next.source, next.state);
    return true;
  },
  replaceDocument: async (content) => {
    discardPendingVisual();
    discardPendingSource();
    beginBusy({ kind: "open", label: "Opening document…", blocking: true });
    await yieldPaint();
    try {
      const model = modelFrom(content, get().workspace?.workspaceMdoc);
      patchActiveTab({
        model,
        dirty: content !== get().lastSavedContent,
        syncGeneration: get().syncGeneration + 1,
        editGeneration: get().editGeneration + 1,
        documentUndo: emptyDocumentUndo()
      });
    } finally {
      set({ busy: null });
    }
  },
  applyRecoveredDraft: async (content, path) => {
    discardPendingVisual();
    discardPendingSource();
    beginBusy({ kind: "open", label: "Restoring…", blocking: true });
    await yieldPaint();
    let lastSavedContent = get().lastSavedContent;
    if (path) {
      try {
        lastSavedContent = await getHost().files.read(path);
      } catch {
        /* keep the session baseline if the original file is unavailable */
      }
    }
    try {
      const model = modelFrom(content, get().workspace?.workspaceMdoc);
      appendTab(
        createTabFromRestore(model, path, lastSavedContent, content !== lastSavedContent)
      );
      set({ lastDraftAt: Date.now() });
    } finally {
      set({ busy: null });
    }
    }
  };
});

if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  (window as Window & { __MDWORD_APP__?: typeof useApp }).__MDWORD_APP__ = useApp;
}
