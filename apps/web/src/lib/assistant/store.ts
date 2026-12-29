"use client";

import { create } from "zustand";
import {
  checkSuggested,
  createPkce,
  buildAuthUrl,
  exchangeCode,
  DEFAULT_IMAGE_MODEL_ID,
  DEFAULT_MODEL_ID,
  imageGenerationRequest,
  imageModels,
  imageModelsListUrl,
  isImageOnly,
  parseGeneratedImage,
  modelsListUrl,
  parseModelList,
  parseReasoningEffort,
  SUGGESTED_MODELS,
  t,
  checkCommand,
  invokedContext,
  isAgentConfigPath,
  resolveSlash,
  type CommandOutcome,
  type CommandRequest,
  type DeleteDecision,
  type EditDecision,
  type EditProposal,
  type ModelInfo,
  type ModelMessage,
  type ReasoningEffort,
  type SuggestedModel,
  type TurnEvent
} from "@mdword/agent";
import {
  ACP_PRESETS,
  ALL_AGENT_IDS,
  looksLikeKey,
  redactKeys,
  type AcpAgentInfo,
  type AcpAgentPreferences,
  type AcpAgentPreset,
  type AcpAuthMethod,
  type AcpConfigOption,
  type AcpHostEvent,
  type AcpInstallError,
  type AcpInstallResult,
  type AcpModesState,
  type AcpPermissionResponse,
  type AgentId,
  type AssistantKeyStatus,
  type AssistantProvider,
  type ShellAvailability,
  type ShellMode
} from "@mdword/shared";
import { acpAgentPrefKey, buildAcpTurnPrompt, buildAcpWriteProposal, evaluateAcpExecutePermission, sliceAcpLines } from "./acpBridge";
import { relativeWorkspacePath } from "@mdword/workspace";
import { getHost } from "../host";
import { attachedFilesContext, buildTurnContext, mentionFiles } from "./context";
import { mentionedPaths } from "./mentions";
import { embedImageSrc } from "@mdword/editor";
import { imageReference } from "@mdword/shared";
import {
  activeOpenFileInfo,
  applyProposal,
  createAssistantEnv,
  deleteConfirmedFile,
  inspectDelete,
  loadCapabilities,
  loadInstructionFiles,
  readCapabilityBody,
  scopePaths
} from "./env";
import {
  conversationKey,
  indexKey,
  MAX_CONVERSATIONS,
  parseIndex,
  serializeIndex,
  titleFromThread,
  type ConversationMeta
} from "./conversations";
import { historyFromThread, parseThread, serializeThread, toolLabel, type ThreadItem } from "./thread";
import { useApp } from "../store";

const SETTINGS_KEY = "mdword.assistant.settings";
export const VERIFIER_KEY = "mdword.assistant.pkceVerifier";
const DEFAULT_CAP_USD = 3;

export interface AssistantSettings {
  modelId: string;
  /** How much the model reasons. `default` leaves it to the model. */
  reasoningEffort: ReasoningEffort;
  /** OpenRouter model used only for generated pictures. */
  imageModelId: string;
  /** `null` turns the session cap off. */
  spendCapUsd: number | null;
  privacyOnly: boolean;
  /** Only route to zero-data-retention endpoints; the model list is filtered to match. */
  zdrOnly: boolean;
  /** The model may search the web (OpenRouter server tool). On until the user turns it off. */
  webSearch: boolean;
  /** `manual` waits for Apply. `auto` writes the edit as soon as the model proposes it. */
  editApproval: "manual" | "auto";
  noticeAccepted: boolean;
  /** Active backend provider. ACP is used only when the desktop host exposes `assistant.acp`. */
  provider: AssistantProvider;
  /** Selected ACP agent preset (used when `provider === "acp"`). */
  acpPreset: AcpAgentPreset;
  /** Agents explicitly added by the user in the Agents panel. */
  addedAgents: AgentId[];
  /** Remembered ACP config values (model, thought_level, mode, etc.) per agent key. */
  acpAgentPrefs: Record<string, AcpAgentPreferences>;
  /** Command mode per workspace. Missing means off. User level: a project cannot turn it on. */
  shell: Record<string, ShellMode>;
}

const SHELL_MODES: readonly ShellMode[] = ["off", "manual", "ai", "always"];

const defaultSettings: AssistantSettings = {
  modelId: DEFAULT_MODEL_ID,
  reasoningEffort: "default",
  imageModelId: DEFAULT_IMAGE_MODEL_ID,
  spendCapUsd: DEFAULT_CAP_USD,
  privacyOnly: false,
  zdrOnly: false,
  webSearch: true,
  editApproval: "manual",
  noticeAccepted: false,
  provider: "openrouter",
  acpPreset: "agy",
  addedAgents: [],
  acpAgentPrefs: {},
  shell: {}
};

function parseAddedAgents(value: unknown): AgentId[] {
  if (!Array.isArray(value)) return [];
  const out: AgentId[] = [];
  for (const item of value) {
    if (ALL_AGENT_IDS.includes(item as AgentId) && !out.includes(item as AgentId)) {
      out.push(item as AgentId);
    }
  }
  return out;
}

export function activeAgentIdOf(state: Pick<AssistantState, "settings">): AgentId {
  return activeProviderOf(state) === "acp" ? state.settings.acpPreset : "openrouter";
}

export function activeProviderOf(state: Pick<AssistantState, "settings">): AssistantProvider {
  return state.settings.provider === "acp" && Boolean(getHost().assistant?.acp) ? "acp" : "openrouter";
}

export function isAcpReady(state: Pick<AssistantState, "settings">): boolean {
  return activeProviderOf(state) === "acp";
}

function parseShellModes(value: unknown): Record<string, ShellMode> {
  const out: Record<string, ShellMode> = {};
  if (!value || typeof value !== "object") return out;
  for (const [key, mode] of Object.entries(value as Record<string, unknown>)) {
    if (SHELL_MODES.includes(mode as ShellMode) && mode !== "off") out[key] = mode as ShellMode;
  }
  return out;
}

/** The command mode of the open workspace. Always `off` where the host cannot run commands. */
export function shellModeOf(state: Pick<AssistantState, "settings" | "workspaceKey">): ShellMode {
  if (!getHost().assistant?.shell || !state.workspaceKey) return "off";
  return state.settings.shell[state.workspaceKey] ?? "off";
}

function loadSettings(): AssistantSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaultSettings;
    const parsed = JSON.parse(raw) as Partial<AssistantSettings>;
    const provider: AssistantProvider = parsed.provider === "acp" ? "acp" : "openrouter";
    const acpPreset: AcpAgentPreset = ACP_PRESETS.includes(parsed.acpPreset as AcpAgentPreset)
      ? (parsed.acpPreset as AcpAgentPreset)
      : defaultSettings.acpPreset;
    const addedAgents = parseAddedAgents(parsed.addedAgents);
    if (provider === "acp" && !addedAgents.includes(acpPreset)) {
      addedAgents.push(acpPreset);
    }
    return {
      modelId: typeof parsed.modelId === "string" && parsed.modelId ? parsed.modelId : defaultSettings.modelId,
      reasoningEffort: parseReasoningEffort(parsed.reasoningEffort),
      imageModelId:
        typeof parsed.imageModelId === "string" && parsed.imageModelId ? parsed.imageModelId : defaultSettings.imageModelId,
      spendCapUsd:
        parsed.spendCapUsd === null
          ? null
          : typeof parsed.spendCapUsd === "number" && parsed.spendCapUsd > 0
            ? parsed.spendCapUsd
            : defaultSettings.spendCapUsd,
      privacyOnly: parsed.privacyOnly === true,
      zdrOnly: parsed.zdrOnly === true,
      webSearch: parsed.webSearch !== false,
      editApproval: parsed.editApproval === "auto" ? "auto" : "manual",
      noticeAccepted: parsed.noticeAccepted === true,
      provider,
      acpPreset,
      addedAgents,
      acpAgentPrefs:
        parsed.acpAgentPrefs && typeof parsed.acpAgentPrefs === "object"
          ? (parsed.acpAgentPrefs as Record<string, AcpAgentPreferences>)
          : {},
      shell: parseShellModes(parsed.shell)
    };
  } catch {
    return defaultSettings;
  }
}

export type SaveKeyResult = "ok" | "invalid" | "storage";
export type SignInState = "idle" | "waiting" | "failed" | "cancelled";

export interface AssistantState {
  settings: AssistantSettings;
  key: AssistantKeyStatus | null;
  view: "chat" | "settings" | "history";
  conversations: ConversationMeta[];
  activeId: string | null;
  thread: ThreadItem[];
  /** Text in the composer; kept here so suggestions can fill it. */
  composerText: string;
  setComposerText: (text: string) => void;
  running: boolean;
  /** Messages typed while a turn runs; they go out one by one when it ends. */
  queue: { id: string; text: string }[];
  sessionCostUsd: number;
  costUnknown: boolean;
  models: ModelInfo[] | null;
  modelsFailed: boolean;
  /** Models that generate pictures; loaded when the settings open. */
  imageModels: ModelInfo[] | null;
  imageModelsFailed: boolean;
  usableSuggested: SuggestedModel[];
  signIn: SignInState;
  workspaceKey: string | null;
  init: () => Promise<void>;
  setView: (view: "chat" | "settings" | "history") => void;
  openConversation: (id: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<AssistantSettings>) => void;
  refreshKey: () => Promise<void>;
  saveKey: (key: string) => Promise<SaveKeyResult>;
  clearKey: () => Promise<void>;
  startSignIn: () => Promise<void>;
  cancelSignIn: () => Promise<void>;
  completeWebSignIn: (code: string) => Promise<void>;
  loadModels: () => Promise<void>;
  loadImageModels: () => Promise<void>;
  loadWorkspaceHistory: (workspaceKey: string) => Promise<void>;
  newChat: () => void;
  clearHistory: () => Promise<void>;
  send: (text: string) => Promise<void>;
  stop: () => void;
  enqueue: (text: string) => void;
  unqueue: (id: string) => void;
  /** Interrupt the running turn and send this queued message next. */
  steer: (id: string) => void;
  resolveEdit: (id: string, choice: "apply" | "discard") => Promise<void>;
  resolveDelete: (id: string, choice: "delete" | "keep") => Promise<void>;
  resolveImage: (id: string, choice: "insert" | "discard") => void;
  setShellMode: (mode: ShellMode) => void;
  shellAvailability: ShellAvailability | null;
  refreshShell: () => Promise<void>;
  resolveCommand: (id: string, choice: "run" | "deny") => void;
  acpAgents: AcpAgentInfo[] | null;
  acpScanning: boolean;
  acpOpenAddForm: boolean;
  acpConfigOptions: AcpConfigOption[];
  acpModes: AcpModesState | null;
  acpConfigLoadedFor: string | null;
  acpLoadingConfig: boolean;
  acpConfigError: string | null;
  acpAuthRequiredFor: AcpAgentPreset | null;
  acpAuthRequiredByPreset: Partial<Record<AcpAgentPreset, AcpAuthMethod[]>>;
  acpAuthMethods: AcpAuthMethod[];
  acpAuthenticating: boolean;
  acpAuthError: string | null;
  acpInstallingPreset: AcpAgentPreset | null;
  acpInstallErrors: Partial<Record<AcpAgentPreset, string>>;
  setAcpOpenAddForm: (open: boolean) => void;
  refreshAcpAgents: () => Promise<void>;
  resetAcpSession: () => Promise<void>;
  prepareAcpSession: () => Promise<void>;
  authenticateAcp: (preset: AcpAgentPreset, methodId: string) => Promise<boolean>;
  submitAcpAuthCode: (code: string) => Promise<boolean>;
  cancelAcpAuth: () => Promise<void>;
  setAcpConfigOption: (configId: string, value: string | boolean) => Promise<void>;
  setAcpMode: (modeId: string) => Promise<void>;
  installAcpAdapter: (preset: AcpAgentPreset) => Promise<AcpInstallResult | AcpInstallError>;
  uninstallAcpAdapter: (preset: AcpAgentPreset) => Promise<void>;
  addAgent: (id: AgentId) => void;
  removeAgent: (id: AgentId) => void;
  selectAgent: (id: AgentId) => void;
  selectAcpAgent: (preset: AcpAgentPreset) => void;
  resolvePermission: (requestId: string, response: AcpPermissionResponse) => void;
}

let history: ModelMessage[] = [];
let abort: AbortController | null = null;
let steerNext: string | null = null;
let seq = 0;
/** Bumped whenever the active conversation changes, so late events of an old turn are dropped. */
let convGen = 0;
/** Conversations deleted by the user; a save that was already running must not bring them back. */
const deletedIds = new Set<string>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const pending = new Map<string, { proposal: EditProposal; resolve: (d: EditDecision) => void }>();
const pendingDeletes = new Map<string, { path: string; resolve: (d: DeleteDecision) => void }>();
const pendingImages = new Map<string, { refId: string; image: string; definition: string; resolve: (ok: boolean) => void }>();
const pendingCommands = new Map<string, (run: boolean) => void>();
const pendingPermissions = new Map<string, (response: AcpPermissionResponse) => void>();
let activeAcpTurnId: string | null = null;
let unsubscribeAcp: (() => void) | null = null;

const ACP_ERRORS = {
  "agent-unavailable": "error.acp.unavailable",
  "bad-root": "error.acp.badRoot",
  busy: "error.acp.busy",
  "spawn-failed": "error.acp.spawn"
} as const;

const SHELL_ERRORS = {
  "no-shell": "error.shell.noShell",
  busy: "error.shell.busy",
  "bad-folder": "error.shell.badFolder",
  "bad-root": "error.shell.badRoot",
  "spawn-failed": "error.shell.spawn"
} as const;

function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

function assistantHost() {
  return getHost().assistant ?? null;
}

export function assistantSupported(): boolean {
  return assistantHost() != null;
}

export const useAssistant = create<AssistantState>((set, get) => {
  const mutateThread = (fn: (thread: ThreadItem[]) => ThreadItem[]) => {
    set({ thread: fn(get().thread) });
    scheduleSave();
  };

  const patchItem = (id: string, patch: Partial<ThreadItem>) =>
    mutateThread((thread) => thread.map((i) => (i.id === id ? ({ ...i, ...patch } as ThreadItem) : i)));

  const saveIndex = async (conversations: ConversationMeta[], activeId: string | null) => {
    const key = get().workspaceKey;
    const host = assistantHost();
    if (!key || !host) return;
    await host.history.save(indexKey(key), serializeIndex({ conversations, activeId }));
  };

  /** Writes the active conversation and its index entry. Reads state synchronously. */
  const saveNow = async () => {
    const key = get().workspaceKey;
    const host = assistantHost();
    const { activeId, thread, conversations } = get();
    if (!key || !host || !activeId || thread.length === 0 || deletedIds.has(activeId)) return;
    const previous = conversations.find((c) => c.id === activeId);
    const meta: ConversationMeta = {
      id: activeId,
      title: titleFromThread(thread) || previous?.title || "",
      updatedAt: Date.now()
    };
    const all = [meta, ...conversations.filter((c) => c.id !== activeId)];
    const next = all.slice(0, MAX_CONVERSATIONS);
    set({ conversations: next });
    await host.history.save(conversationKey(key, activeId), serializeThread(thread));
    if (deletedIds.has(activeId)) {
      await host.history.clear(conversationKey(key, activeId));
      return;
    }
    await host.history.save(indexKey(key), serializeIndex({ conversations: next, activeId }));
    // Conversations pushed out of the index would be unreachable: remove their files.
    for (const dropped of all.slice(MAX_CONVERSATIONS)) await host.history.clear(conversationKey(key, dropped.id));
  };

  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void saveNow().catch(() => undefined);
    }, 400);
  };

  const flushSave = async () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    await saveNow().catch(() => undefined);
  };

  const resetChat = (activeId: string | null, thread: ThreadItem[]) => {
    convGen += 1;
    steerNext = null;
    history = historyFromThread(thread);
    // A superseded turn no longer owns the run lock: it unwinds on its own.
    abort = null;
    set({ thread, activeId, running: false, queue: [], sessionCostUsd: 0, costUnknown: false });
  };

  const propose = (proposal: EditProposal, signal: AbortSignal | undefined) => {
    const id = proposal.id;
    const item = {
      kind: "edit" as const,
      id,
      path: proposal.path,
      edits: proposal.edits.map((e) => ({ line: e.line, oldText: e.oldText, newText: e.newText })),
      ...(proposal.create ? { create: true as const } : {}),
      status: "pending" as const
    };
    // Skills, rules, and AGENTS.md steer every later turn, so the user always reads changes to them.
    // A change the card clips (4,000 characters) or that embeds a picture is not applied unseen.
    const shownInFull = proposal.edits.every(
      (edit) => edit.oldText.length <= 4000 && edit.newText.length <= 4000 && !edit.newText.includes("data:image/")
    );
    if (get().settings.editApproval === "auto" && !isAgentConfigPath(proposal.path) && shownInFull) {
      return (async (): Promise<EditDecision> => {
        if (signal?.aborted) return { status: "rejected" };
        mutateThread((thread) => [...thread, item]);
        const decision = await applyProposal(proposal);
        patchItem(id, { status: decision.status === "applied" ? "applied" : "stale" });
        return decision;
      })();
    }
    return new Promise<EditDecision>((resolve) => {
      mutateThread((thread) => [...thread, item]);
      pending.set(id, { proposal, resolve });
      signal?.addEventListener(
        "abort",
        () => {
          if (!pending.delete(id)) return;
          patchItem(id, { status: "discarded" });
          resolve({ status: "rejected" });
        },
        { once: true }
      );
    });
  };

  const proposeDelete = async (path: string, signal: AbortSignal | undefined): Promise<DeleteDecision> => {
    const check = await inspectDelete(path);
    if (!check.ok) return { status: "failed", reason: check.reason };
    if (signal?.aborted) return { status: "rejected" };
    const id = nextId("d");
    mutateThread((thread) => [...thread, { kind: "delete", id, path, status: "pending" }]);
    return new Promise<DeleteDecision>((resolve) => {
      pendingDeletes.set(id, { path, resolve });
      signal?.addEventListener(
        "abort",
        () => {
          if (!pendingDeletes.delete(id)) return;
          patchItem(id, { status: "kept" });
          resolve({ status: "rejected" });
        },
        { once: true }
      );
    });
  };

  const generateImage = async (prompt: string, alt: string, signal: AbortSignal | undefined) => {
    const host = assistantHost();
    const targetTabId = useApp.getState().activeTabId;
    if (!host) return { status: "failed" as const, reason: "Image generation is not available here." };
    if (!targetTabId || !useApp.getState().readOpenBuffer({ tabId: targetTabId })) {
      return { status: "failed" as const, reason: t("image.noDocument") };
    }
    const settings = get().settings;
    if (settings.spendCapUsd != null && get().sessionCostUsd >= settings.spendCapUsd) {
      return { status: "failed" as const, reason: t("stop.spendCap") };
    }
    const imageModelId = settings.imageModelId || DEFAULT_IMAGE_MODEL_ID;
    // A picture-only model must not be asked for text, so the list is needed even when settings were never opened.
    if (!get().imageModels) await get().loadImageModels();
    const catalogModel = get().imageModels?.find((m) => m.id === imageModelId);
    const request = imageGenerationRequest({
      model: imageModelId,
      prompt,
      privacyOnly: settings.privacyOnly,
      zdrOnly: settings.zdrOnly,
      // Only the picture is used, so a model missing from the catalog is asked for pictures alone.
      imageOnly: catalogModel ? isImageOnly(catalogModel) : true
    });
    let dataUrl = "";
    let refId = "";
    let image = "";
    let definition = "";
    try {
      const response = await host.fetch(request.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request.body),
        signal
      });
      const json: unknown = await response.json();
      const parsed = parseGeneratedImage(json);
      if (!response.ok || "error" in parsed) {
        const reason = "error" in parsed ? parsed.error : `Image request failed (${response.status}).`;
        return { status: "failed" as const, reason };
      }
      if (parsed.costUsd != null) set({ sessionCostUsd: get().sessionCostUsd + parsed.costUsd });
      dataUrl = await embedImageSrc(parsed.dataUrl);
      const ref = imageReference(alt, dataUrl);
      refId = ref.id;
      image = ref.image;
      definition = ref.definition;
    } catch (error) {
      if (signal?.aborted) return { status: "rejected" as const };
      return { status: "failed" as const, reason: error instanceof Error ? error.message : "The image request failed." };
    }
    if (signal?.aborted) return { status: "rejected" as const };
    const id = nextId("img");
    mutateThread((thread) => [...thread, { kind: "image", id, alt, prompt, preview: dataUrl, refId, status: "pending" }]);
    const accepted = await new Promise<boolean>((resolve) => {
      pendingImages.set(id, { refId, image, definition, resolve });
      signal?.addEventListener(
        "abort",
        () => {
          if (!pendingImages.delete(id)) return;
          patchItem(id, { status: "discarded", preview: undefined });
          resolve(false);
        },
        { once: true }
      );
    });
    if (!accepted) return { status: "rejected" as const };
    const open = targetTabId ? useApp.getState().readOpenBuffer({ tabId: targetTabId }) : null;
    if (!open) {
      const reason = t("image.noDocument");
      patchItem(id, { status: "failed", preview: undefined, error: reason });
      return { status: "failed" as const, reason };
    }
    const next = `${open.source.replace(/\s*$/, "")}\n\n${image}\n\n${definition}\n`;
    if (!useApp.getState().applyAssistantEdit(open.tabId, next, id)) {
      const reason = t("image.notUpdated");
      patchItem(id, { status: "failed", preview: undefined, error: reason });
      return { status: "failed" as const, reason };
    }
    const tab = useApp.getState().tabs.find((entry) => entry.id === open.tabId);
    const root = useApp.getState().workspace?.root;
    const path = tab?.path && root ? (relativeWorkspacePath(tab.path, root) ?? tab.path) : (tab?.path ?? "the open document");
    patchItem(id, { status: "inserted", preview: undefined, path, refId });
    return { status: "inserted" as const, path, id: refId };
  };

  const onEvent = (event: TurnEvent) => {
    switch (event.type) {
      case "reasoning": {
        mutateThread((thread) => {
          const last = thread[thread.length - 1];
          if (last?.kind === "thought" && last.streaming) {
            return [...thread.slice(0, -1), { ...last, text: last.text + event.text }];
          }
          return [...thread, { kind: "thought", id: nextId("th"), text: event.text, streaming: true }];
        });
        break;
      }
      case "text": {
        mutateThread((thread) => {
          const settled = thread.map((item) =>
            item.kind === "thought" && item.streaming ? { ...item, streaming: false } : item
          );
          const last = settled[settled.length - 1];
          if (last?.kind === "assistant") {
            return [...settled.slice(0, -1), { ...last, text: last.text + event.text }];
          }
          return [...settled, { kind: "assistant", id: nextId("a"), text: event.text }];
        });
        break;
      }
      case "tool-start":
        mutateThread((thread) => [
          ...thread.map((item) => (item.kind === "thought" && item.streaming ? { ...item, streaming: false } : item)),
          {
            kind: "tool",
            id: event.id,
            name: event.name,
            label: toolLabel(event.name, event.input),
            status: "running"
          }
        ]);
        break;
      case "tool-end":
        patchItem(event.id, { status: event.ok ? "ok" : "error", detail: event.detail });
        break;
      case "sources": {
        const sites = [
          ...new Set(
            event.sources.map((s) => {
              try {
                return new URL(s.url).hostname.replace(/^www\./, "");
              } catch {
                return "";
              }
            })
          )
        ].filter(Boolean);
        if (sites.length === 0) break;
        const shown = sites.slice(0, 4).join(", ") + (sites.length > 4 ? ` +${sites.length - 4}` : "");
        mutateThread((thread) => [
          ...thread,
          { kind: "tool", id: nextId("w"), name: "webSearch", label: t("tool.webSearch", { sites: shown }), status: "ok" }
        ]);
        break;
      }
      case "usage":
        if (event.costUsd == null) set({ costUnknown: true });
        else set({ sessionCostUsd: get().sessionCostUsd + event.costUsd });
        break;
      case "stop":
        if (event.message) {
          mutateThread((thread) => [...thread, { kind: "notice", id: nextId("n"), text: event.message! }]);
        }
        break;
    }
  };

  return {
    settings: defaultSettings,
    key: null,
    view: "chat",
    conversations: [],
    activeId: null,
    thread: [],
    composerText: "",
    setComposerText: (composerText) => set({ composerText }),
    running: false,
    queue: [],
    sessionCostUsd: 0,
    costUnknown: false,
    models: null,
    modelsFailed: false,
    imageModels: null,
    imageModelsFailed: false,
    usableSuggested: SUGGESTED_MODELS,
    signIn: "idle",
    workspaceKey: null,
    shellAvailability: null,
    acpAgents: null,
    acpScanning: false,
    acpOpenAddForm: false,
    acpConfigOptions: [],
    acpModes: null,
    acpConfigLoadedFor: null,
    acpLoadingConfig: false,
    acpConfigError: null,
    acpAuthRequiredFor: null,
    acpAuthRequiredByPreset: {},
    acpAuthMethods: [],
    acpAuthenticating: false,
    acpAuthError: null,
    acpInstallingPreset: null,
    acpInstallErrors: {},
    setAcpOpenAddForm: (acpOpenAddForm) => set({ acpOpenAddForm }),

    init: async () => {
      set({ settings: loadSettings() });
      await get().refreshKey();
      if (assistantHost()?.acp) void get().refreshAcpAgents();
    },
    setView: (view) => set({ view }),
    updateSettings: (patch) => {
      const previous = get().settings;
      const settings = { ...previous, ...patch };
      const privacyChanged = patch.zdrOnly !== undefined && patch.zdrOnly !== previous.zdrOnly;
      set({
        settings,
        ...(privacyChanged ? { models: null, modelsFailed: false, imageModels: null, imageModelsFailed: false } : {})
      });
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      } catch {
        /* settings are best effort */
      }
    },
    refreshKey: async () => {
      const host = assistantHost();
      if (!host) return set({ key: { hasKey: false, masked: null } });
      try {
        set({ key: await host.keyStatus() });
      } catch {
        set({ key: { hasKey: false, masked: null } });
      }
    },
    saveKey: async (value) => {
      const host = assistantHost();
      const key = value.trim();
      if (!host || !looksLikeKey(key)) return "invalid";
      try {
        await host.saveKey(key);
      } catch (error) {
        return /secure-storage-unavailable/.test(String((error as Error)?.message)) ? "storage" : "invalid";
      }
      await get().refreshKey();
      void get().loadModels();
      return "ok";
    },
    clearKey: async () => {
      await assistantHost()?.clearKey();
      await get().refreshKey();
    },
    startSignIn: async () => {
      const host = assistantHost();
      if (!host) return;
      set({ signIn: "waiting" });
      try {
        if (host.signIn) {
          const result = await host.signIn();
          set({ signIn: result.ok ? "idle" : result.cancelled ? "cancelled" : "failed" });
          if (result.ok) {
            await get().refreshKey();
            void get().loadModels();
          }
          return;
        }
        const { verifier, challenge } = await createPkce();
        sessionStorage.setItem(VERIFIER_KEY, verifier);
        const callback = `${window.location.origin}${window.location.pathname}`;
        window.location.assign(buildAuthUrl(challenge, callback));
      } catch {
        set({ signIn: "failed" });
      }
    },
    cancelSignIn: async () => {
      await assistantHost()?.cancelSignIn?.();
      set({ signIn: "idle" });
    },
    completeWebSignIn: async (code) => {
      const host = assistantHost();
      const verifier = sessionStorage.getItem(VERIFIER_KEY);
      if (!host || !verifier) return;
      sessionStorage.removeItem(VERIFIER_KEY);
      set({ signIn: "waiting" });
      try {
        const key = await exchangeCode(code, verifier);
        await host.saveKey(key);
        set({ signIn: "idle" });
        await get().refreshKey();
        void get().loadModels();
      } catch {
        set({ signIn: "failed" });
      }
    },
    loadModels: async () => {
      const host = assistantHost();
      if (!host) return;
      const zdrOnly = get().settings.zdrOnly;
      try {
        const response = await host.fetch(modelsListUrl(zdrOnly));
        if (!response.ok) throw new Error(String(response.status));
        const models = parseModelList(await response.json());
        if (get().settings.zdrOnly !== zdrOnly) return;
        if (models.length === 0) throw new Error("empty");
        set({
          models,
          modelsFailed: false,
          usableSuggested: checkSuggested(SUGGESTED_MODELS, models).usable
        });
      } catch {
        if (get().settings.zdrOnly !== zdrOnly) return;
        set({ modelsFailed: true, usableSuggested: SUGGESTED_MODELS });
      }
    },
    loadImageModels: async () => {
      const host = assistantHost();
      if (!host) return;
      const zdrOnly = get().settings.zdrOnly;
      try {
        const response = await host.fetch(imageModelsListUrl(zdrOnly));
        if (!response.ok) throw new Error(String(response.status));
        const found = imageModels(parseModelList(await response.json()));
        if (get().settings.zdrOnly !== zdrOnly) return;
        if (found.length === 0) throw new Error("empty");
        set({ imageModels: found, imageModelsFailed: false });
      } catch {
        if (get().settings.zdrOnly !== zdrOnly) return;
        set({ imageModelsFailed: true });
      }
    },
    loadWorkspaceHistory: async (workspaceKey) => {
      const host = assistantHost();
      if (get().workspaceKey === workspaceKey) return;
      get().stop();
      await flushSave();
      set({ workspaceKey, conversations: [] });
      resetChat(null, []);
      if (!host) return;
      try {
        let index = parseIndex(await host.history.load(indexKey(workspaceKey)));
        if (!index) {
          // Chats saved before conversations existed: one thread per workspace.
          const legacy = parseThread(await host.history.load(workspaceKey));
          index = { conversations: [], activeId: null };
          if (legacy.length > 0) {
            const id = nextId("c");
            await host.history.save(conversationKey(workspaceKey, id), serializeThread(legacy));
            index = {
              conversations: [{ id, title: titleFromThread(legacy), updatedAt: Date.now() }],
              activeId: id
            };
            await host.history.save(indexKey(workspaceKey), serializeIndex(index));
            await host.history.clear(workspaceKey);
          }
        }
        const thread = index.activeId
          ? parseThread(await host.history.load(conversationKey(workspaceKey, index.activeId)))
          : [];
        if (get().workspaceKey !== workspaceKey) return;
        set({ conversations: index.conversations });
        resetChat(thread.length > 0 ? index.activeId : null, thread);
      } catch {
        /* start empty */
      }
    },
    openConversation: async (id) => {
      const host = assistantHost();
      const key = get().workspaceKey;
      if (!host || !key) return;
      if (id === get().activeId) return set({ view: "chat" });
      get().stop();
      await flushSave();
      try {
        const thread = parseThread(await host.history.load(conversationKey(key, id)));
        if (get().workspaceKey !== key) return;
        resetChat(id, thread);
        set({ view: "chat" });
        await saveIndex(get().conversations, id);
      } catch {
        /* keep the current chat */
      }
    },
    deleteConversation: async (id) => {
      const host = assistantHost();
      const key = get().workspaceKey;
      if (!host || !key) return;
      if (id === get().activeId) {
        get().stop();
        if (saveTimer) {
          clearTimeout(saveTimer);
          saveTimer = null;
        }
        resetChat(null, []);
      }
      deletedIds.add(id);
      const conversations = get().conversations.filter((c) => c.id !== id);
      set({ conversations });
      try {
        await host.history.clear(conversationKey(key, id));
        await saveIndex(conversations, get().activeId);
      } catch {
        /* best effort */
      }
    },
    newChat: () => {
      get().stop();
      void flushSave().then(() => saveIndex(get().conversations, null)).catch(() => undefined);
      resetChat(null, []);
      set({ view: "chat" });
    },
    clearHistory: async () => {
      get().stop();
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      const key = get().workspaceKey;
      const host = assistantHost();
      const ids = get().conversations.map((c) => c.id);
      for (const id of ids) deletedIds.add(id);
      resetChat(null, []);
      set({ conversations: [] });
      if (!key || !host) return;
      for (const id of ids) await host.history.clear(conversationKey(key, id));
      await host.history.clear(indexKey(key));
      await host.history.clear(key);
    },
    stop: () => {
      abort?.abort();
      if (activeAcpTurnId) {
        void assistantHost()?.acp?.cancelTurn(activeAcpTurnId).catch(() => undefined);
      }
    },
    enqueue: (text) => {
      const trimmed = redactKeys(text.trim());
      if (!trimmed) return;
      set((s) => ({ queue: [...s.queue, { id: nextId("q"), text: trimmed }] }));
    },
    unqueue: (id) => set((s) => ({ queue: s.queue.filter((q) => q.id !== id) })),
    steer: (id) => {
      const item = get().queue.find((q) => q.id === id);
      if (!item) return;
      // The steered message jumps the line and goes out as soon as the turn unwinds.
      steerNext = item.text;
      set((s) => ({ queue: s.queue.filter((q) => q.id !== id) }));
      if (abort) abort.abort();
      else {
        steerNext = null;
        void get().send(item.text);
      }
    },
    setShellMode: (mode) => {
      const key = get().workspaceKey;
      if (!key || !getHost().assistant?.shell) return;
      const shell = { ...get().settings.shell };
      if (mode === "off") delete shell[key];
      else shell[key] = mode;
      get().updateSettings({ shell });
    },
    refreshShell: async () => {
      const api = assistantHost()?.shell;
      if (!api) return set({ shellAvailability: null });
      try {
        set({ shellAvailability: await api.available() });
      } catch {
        set({ shellAvailability: { bash: false, powershell: false } });
      }
    },
    resolveCommand: (id, choice) => {
      const resolve = pendingCommands.get(id);
      if (!resolve) return;
      pendingCommands.delete(id);
      resolve(choice === "run");
    },
    refreshAcpAgents: async () => {
      const api = assistantHost()?.acp;
      if (!api) return set({ acpAgents: null, acpScanning: false });
      set({ acpScanning: true });
      try {
        set({ acpAgents: await api.listAgents(), acpScanning: false });
      } catch {
        set({ acpAgents: [], acpScanning: false });
      }
    },
    resetAcpSession: async () => {
      const api = assistantHost()?.acp;
      const sessionKey = get().workspaceKey ?? "default";
      const preset = get().settings.acpPreset;
      set((s) => {
        const nextByPreset = { ...s.acpAuthRequiredByPreset };
        delete nextByPreset[preset];
        return {
          acpConfigOptions: [],
          acpModes: null,
          acpConfigLoadedFor: null,
          acpConfigError: null,
          acpAuthRequiredFor: null,
          acpAuthRequiredByPreset: nextByPreset,
          acpAuthMethods: [],
          acpAuthError: null
        };
      });
      if (!api) return;
      await api.resetSession(sessionKey).catch(() => undefined);
    },
    submitAcpAuthCode: async (code) => {
      const api = assistantHost()?.acp;
      if (!api?.submitAuthCode || !code.trim()) return false;
      return api.submitAuthCode(code.trim()).catch(() => false);
    },
    cancelAcpAuth: async () => {
      const api = assistantHost()?.acp;
      set({ acpAuthenticating: false, acpAuthError: null });
      await api?.cancelAuthenticate?.().catch(() => undefined);
    },
    authenticateAcp: async (preset, methodId) => {
      const api = assistantHost()?.acp;
      if (!api?.authenticate) return false;
      const state = get();
      const root = useApp.getState().workspace?.root ?? null;
      const sessionKey = state.workspaceKey ?? "default";
      set({ acpAuthenticating: true, acpAuthError: null });
      try {
        const res = await api.authenticate({ preset, methodId, root, sessionKey });
        if (!res.ok) {
          set({ acpAuthenticating: false, acpAuthError: res.error });
          return false;
        }
        set((s) => {
          const nextByPreset = { ...s.acpAuthRequiredByPreset };
          delete nextByPreset[preset];
          return {
            acpAuthenticating: false,
            acpAuthError: null,
            acpAuthRequiredFor: s.acpAuthRequiredFor === preset ? null : s.acpAuthRequiredFor,
            acpAuthRequiredByPreset: nextByPreset,
            acpAuthMethods: s.acpAuthRequiredFor === preset ? [] : s.acpAuthMethods,
            acpConfigError: null
          };
        });
        if (get().settings.acpPreset === preset) {
          void get().prepareAcpSession();
        }
        return true;
      } catch (error) {
        set({
          acpAuthenticating: false,
          acpAuthError: error instanceof Error ? error.message : "Authentication failed."
        });
        return false;
      }
    },
    prepareAcpSession: async () => {
      const api = assistantHost()?.acp;
      if (!api?.prepareSession) return;
      const state = get();
      const preset = state.settings.acpPreset;
      const prefKey = acpAgentPrefKey(preset);
      const prefs = state.settings.acpAgentPrefs[prefKey];
      const sessionKey = state.workspaceKey ?? "default";
      const root = useApp.getState().workspace?.root ?? null;
      set({ acpLoadingConfig: true, acpConfigError: null });
      try {
        const res = await api.prepareSession({
          sessionKey,
          preset,
          root,
          ...(prefs?.config ? { configValues: prefs.config } : {}),
          ...(prefs?.modeId ? { modeId: prefs.modeId } : {})
        });
        if (!res.ok) {
          set((s) => {
            if (!res.authRequired) return { acpLoadingConfig: false, acpConfigError: res.error };
            const methods = res.authMethods ?? [];
            return {
              acpLoadingConfig: false,
              acpConfigError: res.error,
              acpAuthRequiredFor: preset,
              acpAuthRequiredByPreset: { ...s.acpAuthRequiredByPreset, [preset]: methods },
              acpAuthMethods: methods,
              acpAuthError: null
            };
          });
          return;
        }
        set((s) => {
          const nextByPreset = { ...s.acpAuthRequiredByPreset };
          delete nextByPreset[preset];
          return {
            acpLoadingConfig: false,
            acpConfigError: null,
            acpAuthRequiredFor: s.acpAuthRequiredFor === preset ? null : s.acpAuthRequiredFor,
            acpAuthRequiredByPreset: nextByPreset,
            acpAuthMethods: s.acpAuthRequiredFor === preset ? [] : s.acpAuthMethods,
            acpAuthError: null,
            acpConfigOptions: res.snapshot.configOptions,
            acpModes: res.snapshot.modes,
            acpConfigLoadedFor: prefKey
          };
        });
      } catch {
        set({ acpLoadingConfig: false, acpConfigError: "spawn-failed" });
      }
    },
    setAcpConfigOption: async (configId, value) => {
      const state = get();
      const prefKey = acpAgentPrefKey(state.settings.acpPreset);
      const prevPref = state.settings.acpAgentPrefs[prefKey] ?? {};
      const nextPrefs = {
        ...state.settings.acpAgentPrefs,
        [prefKey]: {
          ...prevPref,
          config: { ...(prevPref.config ?? {}), [configId]: value }
        }
      };
      get().updateSettings({ acpAgentPrefs: nextPrefs });
      set({
        acpConfigOptions: state.acpConfigOptions.map((opt) =>
          opt.id === configId ? { ...opt, currentValue: value } : opt
        )
      });
      const api = assistantHost()?.acp;
      if (!api?.setConfigOption) return;
      const sessionKey = state.workspaceKey ?? "default";
      try {
        const res = await api.setConfigOption({ sessionKey, configId, value });
        if (res.ok) set({ acpConfigOptions: res.configOptions });
      } catch {
        /* keep saved preference; applied on next session start */
      }
    },
    setAcpMode: async (modeId) => {
      const state = get();
      const prefKey = acpAgentPrefKey(state.settings.acpPreset);
      const prevPref = state.settings.acpAgentPrefs[prefKey] ?? {};
      get().updateSettings({
        acpAgentPrefs: {
          ...state.settings.acpAgentPrefs,
          [prefKey]: { ...prevPref, modeId }
        }
      });
      if (state.acpModes) {
        set({ acpModes: { ...state.acpModes, currentModeId: modeId } });
      }
      const api = assistantHost()?.acp;
      if (!api?.setMode) return;
      const sessionKey = state.workspaceKey ?? "default";
      try {
        const res = await api.setMode({ sessionKey, modeId });
        if (res.ok && get().acpModes) {
          set({ acpModes: { ...get().acpModes!, currentModeId: res.currentModeId } });
        }
      } catch {
        /* keep saved preference; applied on next session start */
      }
    },
    installAcpAdapter: async (preset) => {
      const api = assistantHost()?.acp;
      if (!api?.installAdapter) return { ok: false, error: "Not available on this platform." };
      set((s) => {
        const nextErrors = { ...s.acpInstallErrors };
        delete nextErrors[preset];
        return { acpInstallingPreset: preset, acpInstallErrors: nextErrors };
      });
      try {
        const res = await api.installAdapter(preset);
        if (!res.ok) {
          set((s) => ({
            acpInstallingPreset: null,
            acpInstallErrors: { ...s.acpInstallErrors, [preset]: res.error }
          }));
          return res;
        }
        set({ acpInstallingPreset: null });
        await get().refreshAcpAgents();
        if (get().settings.acpPreset === preset && !get().running) {
          void get().prepareAcpSession();
        }
        return res;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Installation failed.";
        set((s) => ({
          acpInstallingPreset: null,
          acpInstallErrors: { ...s.acpInstallErrors, [preset]: message }
        }));
        return { ok: false, error: message };
      }
    },
    uninstallAcpAdapter: async (preset) => {
      const api = assistantHost()?.acp;
      if (!api?.uninstallAdapter) return;
      await api.uninstallAdapter(preset).catch(() => undefined);
      if (get().settings.acpPreset === preset) {
        set({ acpConfigOptions: [], acpModes: null, acpConfigLoadedFor: null });
      }
      await get().refreshAcpAgents();
    },
    addAgent: (id) => {
      const existing = get().settings.addedAgents;
      const addedAgents = existing.includes(id) ? existing : [...existing, id];
      if (id === "openrouter") {
        get().updateSettings({ addedAgents, provider: "openrouter" });
        return;
      }
      if (get().settings.acpPreset !== id) {
        set({
          acpConfigOptions: [],
          acpModes: null,
          acpConfigLoadedFor: null,
          acpConfigError: null,
          acpAuthRequiredFor: null,
          acpAuthMethods: [],
          acpAuthError: null
        });
      }
      get().updateSettings({ addedAgents, provider: "acp", acpPreset: id });
      if (!get().running && get().acpAgents?.some((a) => a.preset === id && a.available)) {
        void get().prepareAcpSession();
      }
    },
    removeAgent: (id) => {
      const existing = get().settings.addedAgents;
      const addedAgents = existing.filter((item) => item !== id);
      const active = activeAgentIdOf(get());
      if (active !== id) {
        get().updateSettings({ addedAgents });
        return;
      }
      const fallback = addedAgents[0];
      if (!fallback || fallback === "openrouter") {
        get().updateSettings({ addedAgents, provider: "openrouter" });
      } else {
        set({
          acpConfigOptions: [],
          acpModes: null,
          acpConfigLoadedFor: null,
          acpConfigError: null,
          acpAuthRequiredFor: null,
          acpAuthMethods: [],
          acpAuthError: null
        });
        get().updateSettings({ addedAgents, provider: "acp", acpPreset: fallback });
      }
    },
    selectAgent: (id) => {
      get().addAgent(id);
    },
    selectAcpAgent: (preset) => {
      get().addAgent(preset);
    },
    resolvePermission: (requestId, response) => {
      const resolve = pendingPermissions.get(requestId);
      if (!resolve) return;
      pendingPermissions.delete(requestId);
      resolve(response);
    },
    send: async (text) => {
      const host = assistantHost();
      // A pasted OpenRouter key is a mistake: never store it or send it on.
      const trimmed = redactKeys(text.trim());
      const state = get();
      const provider = activeProviderOf(state);
      const canRun = provider === "acp" ? isAcpReady(state) : Boolean(state.key?.hasKey);
      if (!host || !trimmed || state.running || !canRun || !state.settings.noticeAccepted) return;
      const controller = new AbortController();
      abort = controller;
      if (!get().activeId) set({ activeId: nextId("c") });
      const gen = convGen;
      set({ running: true });
      mutateThread((thread) => [...thread, { kind: "user", id: nextId("u"), text: trimmed }]);
      useApp.getState().flushPendingEdits();

      if (provider === "acp" && host.acp) {
        const acpApi = host.acp;
        const turnId = nextId("acp");
        activeAcpTurnId = turnId;
        const env = createAssistantEnv({
          propose,
          proposeDelete,
          generateImage
        });
        const root = useApp.getState().workspace?.root ?? null;
        const sessionKey = get().workspaceKey ?? "default";
        let streamedText = "";
        let resolveTurn!: () => void;
        const turnDone = new Promise<void>((resolve) => {
          resolveTurn = resolve;
        });

        const handleAcpEvent = (event: AcpHostEvent) => {
          if (gen !== convGen || event.turnId !== turnId) return;
          switch (event.type) {
            case "text":
              streamedText += event.text;
              onEvent({ type: "text", text: event.text });
              break;
            case "thought":
              onEvent({ type: "reasoning", text: event.text });
              break;
            case "tool": {
              const existing = get().thread.some((item) => item.kind === "tool" && item.id === event.toolCallId);
              if (!existing) {
                mutateThread((thread) => [
                  ...thread.map((item) => (item.kind === "thought" && item.streaming ? { ...item, streaming: false } : item)),
                  {
                    kind: "tool",
                    id: event.toolCallId,
                    name: event.kind ?? "tool",
                    label: event.title ?? "Tool call",
                    status: event.status,
                    ...(event.detail ? { detail: event.detail } : {})
                  }
                ]);
              } else {
                patchItem(event.toolCallId, {
                  ...(event.kind ? { name: event.kind } : {}),
                  ...(event.title ? { label: event.title } : {}),
                  status: event.status,
                  ...(event.detail ? { detail: event.detail } : {})
                });
              }
              break;
            }
            case "usage":
              if (event.costUsd != null) set({ sessionCostUsd: get().sessionCostUsd + event.costUsd });
              break;
            case "config":
              set({
                acpConfigOptions: event.configOptions,
                acpConfigLoadedFor: acpAgentPrefKey(state.settings.acpPreset)
              });
              break;
            case "mode":
              if (get().acpModes) {
                set({ acpModes: { ...get().acpModes!, currentModeId: event.currentModeId } });
              }
              break;
            case "permission": {
              const cardId = event.requestId;
              const askManual = (reason?: string) => {
                mutateThread((thread) => [
                  ...thread,
                  {
                    kind: "permission",
                    id: cardId,
                    title: event.title,
                    ...(event.command ? { command: event.command } : {}),
                    ...(reason ? { reason } : {}),
                    options: event.options,
                    status: "pending"
                  }
                ]);
                void new Promise<AcpPermissionResponse>((resolve) => {
                  pendingPermissions.set(cardId, resolve);
                  controller.signal.addEventListener(
                    "abort",
                    () => {
                      if (pendingPermissions.delete(cardId)) resolve({ outcome: "cancelled" });
                    },
                    { once: true }
                  );
                }).then((decision) => {
                  const chosen =
                    decision.outcome === "selected"
                      ? event.options.find((opt) => opt.optionId === decision.optionId)?.name
                      : undefined;
                  patchItem(cardId, {
                    status: decision.outcome === "selected" ? "selected" : "cancelled",
                    ...(chosen ? { selectedName: chosen } : {})
                  });
                  void acpApi.respondPermission(event.requestId, decision).catch(() => undefined);
                });
              };

              if (event.kind === "execute") {
                const cur = get();
                const hasRoot = Boolean(root);
                const mode = hasRoot ? shellModeOf(cur) : "manual";
                const shell = cur.shellAvailability?.bash
                  ? "bash"
                  : cur.shellAvailability?.powershell
                    ? "powershell"
                    : /Win/i.test(navigator.userAgent)
                      ? "powershell"
                      : "bash";

                if (hasRoot && mode === "ai" && event.command && cur.key?.hasKey) {
                  const once = event.options.find((opt) => opt.kind === "allow_once");
                  if (once) {
                    const cmdText = event.command;
                    void (async () => {
                      try {
                        const { classifyCommand } = await import("@mdword/agent/runtime");
                        const verdict = await classifyCommand({
                          fetch: (url, init) => host.fetch(url, init),
                          command: cmdText,
                          shell,
                          folder: "",
                          signal: controller.signal
                        });
                        if (verdict.costUsd != null) {
                          set({ sessionCostUsd: get().sessionCostUsd + verdict.costUsd });
                        }
                        if (controller.signal.aborted) {
                          await acpApi.respondPermission(event.requestId, { outcome: "cancelled" }).catch(() => undefined);
                          return;
                        }
                        if (verdict.decision === "allow") {
                          mutateThread((thread) => [
                            ...thread,
                            {
                              kind: "permission",
                              id: cardId,
                              title: event.title,
                              command: cmdText,
                              options: event.options,
                              status: "selected",
                              selectedName: t("permission.autoAllowedAi", { command: cmdText })
                            }
                          ]);
                          await acpApi
                            .respondPermission(event.requestId, { outcome: "selected", optionId: once.optionId })
                            .catch(() => undefined);
                          return;
                        }
                        askManual(verdict.reason);
                      } catch {
                        askManual();
                      }
                    })();
                    break;
                  }
                }

                const decision = evaluateAcpExecutePermission({
                  hasWorkspaceRoot: hasRoot,
                  mode,
                  command: event.command,
                  shell,
                  options: event.options,
                  check: checkCommand
                });
                if (decision.action === "deny") {
                  mutateThread((thread) => [
                    ...thread,
                    {
                      kind: "permission",
                      id: cardId,
                      title: event.title,
                      ...(event.command ? { command: event.command } : {}),
                      options: event.options,
                      status: "cancelled",
                      selectedName: t("permission.blockedByPolicy")
                    }
                  ]);
                  void acpApi
                    .respondPermission(
                      event.requestId,
                      decision.optionId
                        ? { outcome: "selected", optionId: decision.optionId }
                        : { outcome: "cancelled" }
                    )
                    .catch(() => undefined);
                  break;
                }
                if (decision.action === "allow") {
                  mutateThread((thread) => [
                    ...thread,
                    {
                      kind: "permission",
                      id: cardId,
                      title: event.title,
                      command: event.command,
                      options: event.options,
                      status: "selected",
                      selectedName: t("permission.autoAllowed", { command: event.command ?? event.title })
                    }
                  ]);
                  void acpApi
                    .respondPermission(event.requestId, { outcome: "selected", optionId: decision.optionId })
                    .catch(() => undefined);
                  break;
                }
                askManual(decision.reason);
                break;
              }

              askManual();
              break;
            }
            case "fs_read":
              void env
                .readFile(event.path)
                .then((content) => {
                  if (content == null) {
                    return acpApi.respondFsRead(event.requestId, { ok: false, error: `File not found: ${event.path}` });
                  }
                  return acpApi.respondFsRead(event.requestId, {
                    ok: true,
                    content: sliceAcpLines(content, event.line, event.limit)
                  });
                })
                .catch(() => acpApi.respondFsRead(event.requestId, { ok: false, error: "Could not read file." }));
              break;
            case "fs_write":
              void env
                .readFile(event.path)
                .then(async (before) => {
                  const proposal = buildAcpWriteProposal(nextId("e"), event.path, before, event.content);
                  if (!proposal) {
                    await acpApi.respondFsWrite(event.requestId, { ok: true });
                    return;
                  }
                  const decision = await propose(proposal, controller.signal);
                  if (decision.status === "applied") {
                    await acpApi.respondFsWrite(event.requestId, { ok: true });
                  } else {
                    await acpApi.respondFsWrite(event.requestId, {
                      ok: false,
                      error: decision.status === "stale" ? decision.reason : "User discarded the edit."
                    });
                  }
                })
                .catch(() => acpApi.respondFsWrite(event.requestId, { ok: false, error: "Could not apply edit." }));
              break;
            case "status":
              if (event.status === "error") {
                const key = event.message && event.message in ACP_ERRORS ? ACP_ERRORS[event.message as keyof typeof ACP_ERRORS] : null;
                mutateThread((thread) => [
                  ...thread,
                  { kind: "notice", id: nextId("n"), text: key ? t(key) : (event.message ?? t("error.acp.spawn")) }
                ]);
                resolveTurn();
              } else if (event.status === "done" || event.status === "cancelled") {
                resolveTurn();
              }
              break;
          }
        };

        unsubscribeAcp?.();
        unsubscribeAcp = acpApi.onEvent(handleAcpEvent);
        try {
          const prefKey = acpAgentPrefKey(state.settings.acpPreset);
          const prefs = state.settings.acpAgentPrefs[prefKey];
          const openInfo = activeOpenFileInfo();
          const openContent = openInfo.rel ? await env.readFile(openInfo.rel) : null;
          const mentioned = mentionedPaths(trimmed, mentionFiles().map((f) => f.rel));
          const capabilities = await loadCapabilities();
          const slash = resolveSlash(trimmed, capabilities);
          const slashBody = slash ? await readCapabilityBody(slash.path) : null;
          const modelText = slash
            ? slash.request || t("skill.invoke.default", { kind: slash.kind, name: slash.name })
            : trimmed;
          const acpPrompt = buildAcpTurnPrompt(modelText, {
            openFile: openInfo.rel,
            unsaved: openInfo.unsaved,
            openTabs: openInfo.openTabs,
            workspaceRoot: root,
            openContent,
            turnContext: buildTurnContext(),
            attachedContext: await attachedFilesContext(mentioned),
            slashContext: slash && slashBody ? invokedContext(slash, slashBody) : ""
          });
          const started = await acpApi.startTurn({
            turnId,
            sessionKey,
            preset: state.settings.acpPreset,
            root,
            ...(root === null && openInfo.rel && openContent !== null
              ? { openFile: { name: openInfo.rel, content: openContent } }
              : {}),
            prompt: acpPrompt,
            ...(prefs?.config ? { configValues: prefs.config } : {}),
            ...(prefs?.modeId ? { modeId: prefs.modeId } : {})
          });
          if (!started.ok) {
            if (started.authRequired) {
              const methods = started.authMethods ?? [];
              set((s) => ({
                acpAuthRequiredFor: state.settings.acpPreset,
                acpAuthRequiredByPreset: { ...s.acpAuthRequiredByPreset, [state.settings.acpPreset]: methods },
                acpAuthMethods: methods,
                acpAuthError: null,
                acpConfigError: started.error
              }));
            }
            const key = started.error in ACP_ERRORS ? ACP_ERRORS[started.error as keyof typeof ACP_ERRORS] : null;
            mutateThread((thread) => [
              ...thread,
              { kind: "notice", id: nextId("n"), text: key ? t(key) : started.error }
            ]);
          } else {
            await turnDone;
          }
          if (gen === convGen) {
            history = [
              ...history,
              { role: "user", content: trimmed },
              ...(streamedText.trim() ? [{ role: "assistant" as const, content: streamedText }] : [])
            ];
          }
        } catch {
          if (gen === convGen) {
            mutateThread((thread) => [...thread, { kind: "notice", id: nextId("n"), text: t("error.acp.spawn") }]);
          }
        } finally {
          unsubscribeAcp?.();
          unsubscribeAcp = null;
          if (activeAcpTurnId === turnId) activeAcpTurnId = null;
          if (gen === convGen) {
            for (const [id, resolve] of pendingPermissions) {
              pendingPermissions.delete(id);
              patchItem(id, { status: "cancelled" });
              resolve({ outcome: "cancelled" });
            }
            for (const [id, entry] of pending) {
              pending.delete(id);
              patchItem(id, { status: "discarded" });
              entry.resolve({ status: "rejected" });
            }
            if (get().thread.some((item) => item.kind === "thought" && item.streaming)) {
              mutateThread((thread) =>
                thread.map((item) => (item.kind === "thought" && item.streaming ? { ...item, streaming: false } : item))
              );
            }
            if (abort === controller) abort = null;
            set({ running: false });
          }
        }
        return;
      }

      const info = state.models?.find((m) => m.id === state.settings.modelId) ?? null;
      try {
        // The AI SDK is large: load it on the first message, not with the app.
        const { createAssistantModel, runAssistantTurn, classifyCommand } = await import("@mdword/agent/runtime");
        const model = createAssistantModel({
          apiKey: "host-managed",
          modelId: state.settings.modelId,
          reasoningEffort: state.settings.reasoningEffort,
          privacyOnly: state.settings.privacyOnly,
          zdrOnly: state.settings.zdrOnly,
          webSearch: state.settings.webSearch,
          fetch: (input, init) =>
            host.fetch(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, init)
        });
        const mentioned = mentionedPaths(trimmed, mentionFiles().map((f) => f.rel));
        const shellApi = host.shell;
        const root = useApp.getState().workspace?.root;
        const commandsOn = Boolean(shellApi && root && shellModeOf(get()) !== "off");
        const runCommand = async (req: CommandRequest, signal: AbortSignal | undefined): Promise<CommandOutcome> => {
          const mode = shellModeOf(get());
          if (!shellApi || !root || mode === "off") return { status: "failed", reason: t("error.shell.badRoot") };
          const id = nextId("cmd");
          // "Always" has no model, so the fixed filter decides. "AI" does not use it:
          // the classifier sees only the command and decides on its own.
          const policy = checkCommand(req.command, req.shell);
          let approval: "manual" | "ai" | "always" = "manual";
          let why: Extract<ThreadItem, { kind: "command" }>["why"];
          if (mode === "ai") {
            const verdict = await classifyCommand({
              fetch: (url, init) => host.fetch(url, init),
              command: req.command,
              shell: req.shell,
              folder: req.folder,
              signal
            });
            if (verdict.costUsd != null) set({ sessionCostUsd: get().sessionCostUsd + verdict.costUsd });
            if (verdict.decision === "allow") approval = "ai";
            else why = { kind: "ai", reason: verdict.reason };
          } else if (mode === "always") {
            if (policy.auto) approval = "always";
            else why = { kind: "filter", reason: policy.reason };
          } else if (!policy.auto) {
            why = { kind: "filter", reason: policy.reason };
          }
          if (signal?.aborted) return { status: "denied" };
          mutateThread((thread) => [
            ...thread,
            {
              kind: "command",
              id,
              shell: req.shell,
              command: req.command,
              folder: req.folder,
              approval,
              ...(approval === "manual" && mode !== "manual" ? { why } : {}),
              timeoutMs: req.timeoutMs,
              status: approval === "manual" ? "pending" : "running"
            }
          ]);
          if (approval === "manual") {
            const allowed = await new Promise<boolean>((resolve) => {
              pendingCommands.set(id, resolve);
              signal?.addEventListener(
                "abort",
                () => {
                  if (pendingCommands.delete(id)) resolve(false);
                },
                { once: true }
              );
            });
            if (!allowed) {
              patchItem(id, { status: "denied" });
              return { status: "denied" };
            }
            patchItem(id, { status: "running" });
          }
          const onAbort = () => void shellApi.cancel(id).catch(() => undefined);
          signal?.addEventListener("abort", onAbort, { once: true });
          try {
            const result = await shellApi.run({
              id,
              shell: req.shell,
              command: req.command,
              root,
              folder: req.folder,
              timeoutMs: req.timeoutMs
            });
            if (!result.ok) {
              const reason = t(SHELL_ERRORS[result.error]);
              patchItem(id, { status: "failed", error: reason });
              return { status: "failed", reason };
            }
            patchItem(id, {
              status: "done",
              exitCode: result.exitCode,
              durationMs: result.durationMs,
              timedOut: result.timedOut,
              cancelled: result.cancelled,
              changed: result.changed,
              output: result.output
            });
            if (result.changed.length > 0) await useApp.getState().refreshWorkspace();
            return { status: "ran", ...result };
          } catch {
            const reason = t("error.shell.spawn");
            patchItem(id, { status: "failed", error: reason });
            return { status: "failed", reason };
          } finally {
            signal?.removeEventListener("abort", onAbort);
          }
        };
        const capabilities = await loadCapabilities();
        const slash = resolveSlash(trimmed, capabilities);
        const slashBody = slash ? await readCapabilityBody(slash.path) : null;
        const modelText = slash
          ? slash.request || t("skill.invoke.default", { kind: slash.kind, name: slash.name })
          : trimmed;
        const result = await runAssistantTurn({
          model,
          history,
          userText: modelText,
          capabilities,
          scope: scopePaths(mentioned),
          context: [
            buildTurnContext(),
            await attachedFilesContext(mentioned),
            slash && slashBody ? invokedContext(slash, slashBody) : ""
          ]
            .filter(Boolean)
            .join("\n\n"),
          env: createAssistantEnv({ propose, proposeDelete, generateImage, mentioned, ...(commandsOn ? { runCommand } : {}) }),
          pricing: info,
          spentBeforeUsd: get().sessionCostUsd,
          spendCapUsd: state.settings.spendCapUsd,
          webSearch: state.settings.webSearch,
          instructions: await loadInstructionFiles(),
          signal: controller.signal,
          onEvent: (event) => {
            if (gen === convGen) onEvent(event);
          }
        });
        if (gen === convGen) history = result.history;
      } catch {
        if (gen === convGen) mutateThread((thread) => [...thread, { kind: "notice", id: nextId("n"), text: t("error.unknown") }]);
      } finally {
        // Only the turn that still owns the conversation cleans up shared state.
        if (gen === convGen) {
          for (const [id, resolve] of pendingCommands) {
            pendingCommands.delete(id);
            patchItem(id, { status: "denied" });
            resolve(false);
          }
          for (const [id, entry] of pending) {
            pending.delete(id);
            patchItem(id, { status: "discarded" });
            entry.resolve({ status: "rejected" });
          }
          for (const [id, entry] of pendingDeletes) {
            pendingDeletes.delete(id);
            patchItem(id, { status: "kept" });
            entry.resolve({ status: "rejected" });
          }
          for (const [id, entry] of pendingImages) {
            pendingImages.delete(id);
            patchItem(id, { status: "discarded", preview: undefined });
            entry.resolve(false);
          }
          if (get().thread.some((item) => item.kind === "thought" && item.streaming)) {
            mutateThread((thread) =>
              thread.map((item) => (item.kind === "thought" && item.streaming ? { ...item, streaming: false } : item))
            );
          }
          if (abort === controller) abort = null;
          set({ running: false });
          // Steering sends its message at once. A normal finish sends the next queued one;
          // a manual stop keeps the queue so nothing goes out unasked.
          const steered = steerNext;
          steerNext = null;
          const next = steered ?? (controller.signal.aborted ? undefined : get().queue[0]?.text);
          if (steered === null && next !== undefined) set((s) => ({ queue: s.queue.slice(1) }));
          if (next !== undefined) queueMicrotask(() => gen === convGen && void get().send(next));
        }
      }
    },
    resolveEdit: async (id, choice) => {
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      if (choice === "discard") {
        patchItem(id, { status: "discarded" });
        entry.resolve({ status: "rejected" });
        return;
      }
      const decision = await applyProposal(entry.proposal);
      patchItem(id, { status: decision.status === "applied" ? "applied" : "stale" });
      entry.resolve(decision);
    },
    resolveDelete: async (id, choice) => {
      const entry = pendingDeletes.get(id);
      if (!entry) return;
      pendingDeletes.delete(id);
      if (choice === "keep") {
        patchItem(id, { status: "kept" });
        entry.resolve({ status: "rejected" });
        return;
      }
      const decision = await deleteConfirmedFile(entry.path);
      patchItem(id, {
        status: decision.status === "deleted" ? "deleted" : "failed",
        ...(decision.status === "failed" ? { error: decision.reason } : {})
      });
      entry.resolve(decision);
    },
    resolveImage: (id, choice) => {
      const entry = pendingImages.get(id);
      if (!entry) return;
      pendingImages.delete(id);
      if (choice === "discard") patchItem(id, { status: "discarded", preview: undefined });
      entry.resolve(choice === "insert");
    }
  };
});

export { t };
