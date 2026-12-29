"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  effectiveReasoning,
  formatPerMillion,
  imagePriceLabel,
  imagePriceLevel,
  priceLevel,
  modelDisplayName,
  parseReasoningEffort,
  reasoningChoices,
  SUGGESTED_MODELS,
  t,
  type ModelInfo
} from "@mdword/agent";
import { ACP_PRESET_SPECS, type AgentId } from "@mdword/shared";
import { cn } from "@mdword/ui";
import { Check, ChevronDown, Plus, RefreshCw, Search, Settings } from "lucide-react";
import { getHost } from "@/lib/host";
import { useAssistant } from "@/lib/assistant/store";
import { placeModelMenu, type ModelMenuBox } from "@/lib/assistant/modelMenuPlace";
import { composedUiScale, parseUiScale } from "@/lib/uiScale";
import { acpReasoningBars, ReasoningBars } from "./AcpOptionControls";
import { AgentIcon } from "./AgentIcon";
import { Meter } from "./AssistantSettings";
import { ProviderIcon } from "./ProviderIcon";
import { useModelLists } from "./useModelLists";

type Kind = "text" | "image" | "agents";

const REASONING_ORDER = ["default", "none", "low", "medium", "high"] as const;

/** Cost scale for a writing model: five bars, the exact price on hover. */
function TextCost({ info }: { info: ModelInfo | undefined }) {
  return <Meter tone="cost" level={info ? priceLevel(info) : null} label={`${t("settings.model.cost")}: ${textPrice(info)}`} />;
}

/** Cost scale for a picture model, from the cost of one picture. */
function ImageCost({ info }: { info: ModelInfo | undefined }) {
  const price = info ? imagePriceLabel(info) : "";
  return <Meter tone="cost" level={info ? imagePriceLevel(info) : null} label={`${t("settings.model.cost")}: ${price || "?"}`} />;
}

function textPrice(info: ModelInfo | undefined): string {
  if (!info) return "";
  if (info.promptPrice === 0 && info.completionPrice === 0) return "free";
  return `${formatPerMillion(info.promptPrice)} / ${formatPerMillion(info.completionPrice)}`;
}

/**
 * Model chip for the input area: opens a small panel to switch the writing model,
 * the picture model, and how much the writing model reasons.
 */
export function ModelMenu({ disabled = false }: { disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("text");
  const [query, setQuery] = useState("");
  const [box, setBox] = useState<ModelMenuBox | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const menu = useRef<HTMLDivElement | null>(null);
  const search = useRef<HTMLInputElement | null>(null);

  const lists = useModelLists(open);
  const updateSettings = useAssistant((s) => s.updateSettings);
  const effort = useAssistant((s) => s.settings.reasoningEffort);
  const acpAgents = useAssistant((s) => s.acpAgents);
  const acpAuthRequiredByPreset = useAssistant((s) => s.acpAuthRequiredByPreset);
  const acpScanning = useAssistant((s) => s.acpScanning);
  const addedAgents = useAssistant((s) => s.settings.addedAgents);
  const refreshAcpAgents = useAssistant((s) => s.refreshAcpAgents);
  const selectAgent = useAssistant((s) => s.selectAgent);
  const setAcpOpenAddForm = useAssistant((s) => s.setAcpOpenAddForm);
  const setView = useAssistant((s) => s.setView);
  const hasKey = useAssistant((s) => Boolean(s.key?.hasKey));
  const acpAvailable = Boolean(getHost().assistant?.acp);
  const tabs: Kind[] = acpAvailable ? ["text", "image", "agents"] : ["text", "image"];
  const shownAgents = useMemo<AgentId[]>(() => {
    const ids = new Set<AgentId>(addedAgents);
    if (hasKey) ids.add("openrouter");
    for (const info of acpAgents ?? []) {
      if (info.available) ids.add(info.preset);
    }
    return [...ids];
  }, [addedAgents, acpAgents, hasKey]);
  const textById = useMemo(() => new Map((lists.models ?? []).map((m) => [m.id, m])), [lists.models]);
  const imageById = useMemo(() => new Map(lists.imageList.map((m) => [m.id, m])), [lists.imageList]);
  const suggestedCurrent = SUGGESTED_MODELS.find((m) => m.id === lists.current);
  const currentEffort = effectiveReasoning(effort, suggestedCurrent);
  const currentEffortChoices = REASONING_ORDER.filter((choice) => reasoningChoices(suggestedCurrent).includes(choice));
  const currentEffortIndex = Math.max(0, currentEffortChoices.indexOf(currentEffort));
  const currentEffortBars = acpReasoningBars(currentEffort, currentEffort, currentEffortIndex, currentEffortChoices.length);

  const close = () => {
    setOpen(false);
    setQuery("");
    setBox(null);
  };

  const place = () => {
    const rect = root.current?.getBoundingClientRect();
    if (!rect) return;
    const scale = composedUiScale(parseUiScale(document.documentElement.dataset.uiScale ?? null));
    const next = placeModelMenu({ left: rect.left, top: rect.top }, { width: window.innerWidth, height: window.innerHeight }, scale);
    setBox((prev) =>
      prev && prev.left === next.left && prev.bottom === next.bottom && prev.width === next.width && prev.maxHeight === next.maxHeight
        ? prev
        : next
    );
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    search.current?.focus({ preventScroll: true });
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && menu.current?.contains(event.target)) return;
      place();
    };
    const vv = window.visualViewport;
    window.addEventListener("resize", place);
    document.addEventListener("scroll", onScroll, true);
    vv?.addEventListener("resize", place);
    vv?.addEventListener("scroll", place);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    if (ro) {
      for (let el: Element | null = root.current; el; el = el.parentElement) ro.observe(el);
    }
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", onScroll, true);
      vv?.removeEventListener("resize", place);
      vv?.removeEventListener("scroll", place);
      ro?.disconnect();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (root.current?.contains(target) || menu.current?.contains(target)) return;
      close();
    };
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, [open]);

  const needle = query.trim().toLowerCase();
  const hit = (id: string, name?: string) =>
    !needle || id.toLowerCase().includes(needle) || (name ?? "").toLowerCase().includes(needle);

  const row = (id: string, name: string, hint: React.ReactNode, selected: boolean, pick: () => void) => (
    <button
      key={id}
      type="button"
      role="option"
      aria-selected={selected}
      title={id}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px]",
        selected ? "bg-[#f2f2f2] text-[#2b2b2b]" : "text-[#404040] hover:bg-[#f7f7f7]"
      )}
      onClick={() => {
        pick();
        close();
      }}
    >
      <Check size={12} className={selected ? "shrink-0 text-accent" : "invisible shrink-0"} aria-hidden />
      <ProviderIcon id={id} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {hint ? <span className="shrink-0">{hint}</span> : null}
    </button>
  );

  const textRow = (id: string, info: ModelInfo | undefined) => {
    const cost = <TextCost info={info} />;
    return row(id, modelDisplayName(info?.name, id), cost, id === lists.current, () => updateSettings({ modelId: id }));
  };
  const imageRow = (info: ModelInfo) => {
    const cost = <ImageCost info={imageById.get(info.id) ?? info} />;
    return row(info.id, modelDisplayName(info.name, info.id), cost, info.id === lists.currentImage, () =>
      updateSettings({ imageModelId: info.id })
    );
  };

  const textRows = lists.textList.filter((m) => hit(m.id, m.name));
  const imageRows = lists.imageList.filter((m) => hit(m.id, m.name));
  const empty = kind === "text" ? textRows.length === 0 : imageRows.length === 0;

  const label = !hasKey && acpAvailable
    ? t("settings.provider.openrouter")
    : modelDisplayName(textById.get(lists.current)?.name, lists.current);

  return (
    <div ref={root} className="relative min-w-0 max-w-[10rem] shrink">
      <button
        type="button"
        data-testid="assistant-model-chip"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        title={t("panel.model.title")}
        className={cn(
          "flex h-7 max-w-full items-center gap-1.5 rounded-full px-2 text-[11px] text-[#404040] hover:bg-[#f2f2f2] disabled:opacity-40",
          open && "bg-[#f2f2f2]"
        )}
        onClick={() => {
          if (open) close();
          else {
            if (!hasKey && acpAvailable) {
              setKind("agents");
              if (acpAgents === null) void refreshAcpAgents();
            }
            place();
            setOpen(true);
          }
        }}
      >
        {!hasKey && acpAvailable ? <AgentIcon id="openrouter" size="xs" /> : null}
        <span className="truncate font-medium">{label}</span>
        {hasKey && currentEffort !== "default" ? <ReasoningBars filled={currentEffortBars} active /> : null}
        <ChevronDown size={12} className={cn("shrink-0 text-[#6e6e6e] transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && box
        ? createPortal(
            <div
              ref={menu}
              role="dialog"
              aria-label={t("panel.model.title")}
              data-testid="assistant-model-menu"
              style={{ left: box.left, bottom: box.bottom, width: box.width, maxHeight: box.maxHeight }}
              className="md-ui-scale fixed z-[80] flex flex-col overflow-hidden rounded-xl border border-[#e7e7e7] bg-white p-1.5 shadow-lg"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  close();
                }
              }}
            >
              <div role="tablist" className="flex shrink-0 gap-0.5 rounded-lg bg-[#f2f2f2] p-0.5">
                {tabs.map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={kind === k}
                    data-testid={`assistant-model-tab-${k}`}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1 text-[11px] font-medium",
                      kind === k ? "bg-white text-[#2b2b2b] shadow-sm" : "text-[#6e6e6e] hover:text-[#404040]"
                    )}
                    onClick={() => {
                      setKind(k);
                      setQuery("");
                      if (k === "agents" && acpAgents === null) void refreshAcpAgents();
                    }}
                  >
                    {t(k === "text" ? "panel.model.text" : k === "image" ? "panel.model.image" : "settings.acp.tab.agent")}
                  </button>
                ))}
              </div>
              {kind === "agents" ? (
                <div className="mt-1.5 flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="assistant-switch-to-acp">
                  <div className="flex shrink-0 items-center justify-between px-1 pb-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9a9a9a]">
                      {t("panel.acp.menu.title")}
                    </span>
                    <button
                      type="button"
                      aria-label={t("settings.acp.rescan")}
                      title={t("settings.acp.rescan")}
                      className="rounded p-0.5 text-[#6e6e6e] hover:bg-[#f2f2f2] hover:text-[#2b2b2b]"
                      onClick={() => void refreshAcpAgents()}
                    >
                      <RefreshCw size={12} className={acpScanning ? "animate-spin" : undefined} aria-hidden />
                    </button>
                  </div>
                  <div role="listbox" aria-label={t("settings.acp.agent")} className="max-h-56 min-h-0 flex-1 space-y-1 overflow-auto">
                    {shownAgents.map((id) => {
                      const isOpenRouter = id === "openrouter";
                      const spec = !isOpenRouter ? ACP_PRESET_SPECS.find((a) => a.preset === id) : undefined;
                      const info = !isOpenRouter ? acpAgents?.find((a) => a.preset === id) : undefined;
                      const label = isOpenRouter ? t("settings.provider.openrouter") : (spec?.label ?? id);
                      const needsAuth = !isOpenRouter && Boolean(info?.available && acpAuthRequiredByPreset[id]);
                      const badgeOk = isOpenRouter ? hasKey : Boolean(info?.available && !needsAuth);
                      const badgeText = isOpenRouter
                        ? t(hasKey ? "settings.provider.connected" : "settings.provider.setupNeeded")
                        : info?.available
                          ? needsAuth
                            ? t("settings.acp.authRequiredBadge")
                            : info.installedByMdword && info.installedVersion
                              ? t("settings.acp.managed", { version: info.installedVersion })
                              : t(info.viaNpx ? "settings.acp.viaNpx" : "settings.acp.available")
                          : info?.cliDetected
                            ? t("settings.acp.adapterMissing")
                            : t("settings.acp.unavailable");
                      return (
                        <button
                          key={id}
                          type="button"
                          role="option"
                          aria-selected={isOpenRouter}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-colors",
                            isOpenRouter
                              ? "bg-[#eef2ff] font-medium text-[#2b2b2b] ring-1 ring-inset ring-accent/25"
                              : "text-[#404040] hover:bg-[#f5f5f5]"
                          )}
                          onClick={() => {
                            if (isOpenRouter) setKind("text");
                            else {
                              selectAgent(id);
                              close();
                            }
                          }}
                        >
                          <AgentIcon id={id} size="sm" />
                          <span className="min-w-0 flex-1 truncate">{label}</span>
                          <span
                            className={cn(
                              "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium",
                              badgeOk
                                ? "bg-[#ecfdf3] text-[#027a48]"
                                : needsAuth || info?.cliDetected
                                  ? "bg-[#fffaeb] text-[#b54708]"
                                  : "bg-[#f2f2f2] text-[#6e6e6e]"
                            )}
                          >
                            {badgeText}
                          </span>
                          <Check size={12} className={cn("shrink-0", isOpenRouter ? "text-accent" : "invisible")} aria-hidden />
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-1.5 flex shrink-0 items-center justify-between gap-1 border-t border-[#f2f2f2] pt-1">
                    <button
                      type="button"
                      className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-[#404040] hover:bg-[#f2f2f2]"
                      onClick={() => {
                        updateSettings({ provider: "acp" });
                        setAcpOpenAddForm(true);
                        setView("settings");
                        close();
                      }}
                    >
                      <Plus size={12} aria-hidden />
                      <span>{t("settings.acp.addAgent")}</span>
                    </button>
                    <button
                      type="button"
                      className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-[#5c5c5c] hover:bg-[#f2f2f2]"
                      onClick={() => {
                        setView("settings");
                        close();
                      }}
                    >
                      <Settings size={12} aria-hidden />
                      <span>{t("panel.acp.menu.manage")}</span>
                    </button>
                  </div>
                </div>
              ) : !hasKey && acpAvailable ? (
                <div className="mt-1.5 space-y-2 rounded-lg border border-[#e7e7e7] bg-[#f7f7f7] p-3 text-center">
                  <p className="text-[11px] leading-snug text-[#6e6e6e]">{t("panel.nokey.body")}</p>
                  <button
                    type="button"
                    className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90"
                    onClick={() => {
                      setView("settings");
                      close();
                    }}
                  >
                    {t("panel.nokey.open")}
                  </button>
                </div>
              ) : (
                <>
                  <div className="relative mt-1.5 shrink-0">
                    <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[#9a9a9a]" aria-hidden />
                    <input
                      ref={search}
                      type="search"
                      aria-label={t("settings.model.search")}
                      placeholder={t("settings.model.search")}
                      className="w-full rounded-md bg-[#f7f7f7] py-1.5 pl-6 pr-2 text-[12px] text-[#2b2b2b] placeholder:text-[#9a9a9a] focus:outline-none focus:ring-1 focus:ring-accent"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  <div role="listbox" aria-label={t(kind === "text" ? "settings.model" : "settings.imageModel")} className="mt-1 max-h-56 min-h-0 flex-1 overflow-auto">
                    {kind === "text" ? textRows.map((m) => textRow(m.id, m)) : imageRows.map((m) => imageRow(m))}
                    {empty ? <p className="px-2 py-3 text-[11px] text-[#6e6e6e]">{t("settings.model.empty")}</p> : null}
                  </div>
                </>
              )}
              {kind === "text" && (hasKey || !acpAvailable) ? (
                <div className="mt-1.5 shrink-0 border-t border-[#f2f2f2] pt-2">
                  <div className="flex items-center justify-between px-1 pb-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[#6e6e6e]">
                      {t("settings.reasoning")}
                    </span>
                    <ReasoningBars filled={currentEffortBars} active />
                  </div>
                  <div
                    role="radiogroup"
                    aria-label={t("settings.reasoning")}
                    className={cn(
                      "grid gap-1 rounded-lg bg-[#f2f2f2] p-1",
                      currentEffortChoices.length <= 2
                        ? "grid-cols-2"
                        : currentEffortChoices.length === 3
                          ? "grid-cols-3"
                          : currentEffortChoices.length === 4
                            ? "grid-cols-4"
                            : "grid-cols-5"
                    )}
                  >
                    {currentEffortChoices.map((choice, index) => {
                      const selected = currentEffort === choice;
                      const bars = acpReasoningBars(choice, choice, index, currentEffortChoices.length);
                      return (
                        <button
                          key={choice}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`assistant-reasoning-${choice}`}
                          className={cn(
                            "flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-md px-1 py-1 text-[10px] transition-all",
                            selected
                              ? "bg-white font-medium text-[#2b2b2b] shadow-sm ring-1 ring-black/5"
                              : "text-[#6e6e6e] hover:bg-white/60 hover:text-[#2b2b2b]"
                          )}
                          onClick={() => updateSettings({ reasoningEffort: parseReasoningEffort(choice) })}
                        >
                          <span className="w-full truncate text-center leading-tight">
                            {t(`settings.reasoning.${choice}`)}
                          </span>
                          <ReasoningBars filled={bars} active={selected} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
