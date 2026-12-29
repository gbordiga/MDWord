"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "@mdword/agent";
import { ACP_PRESET_SPECS, type AgentId } from "@mdword/shared";
import { cn } from "@mdword/ui";
import { Check, ChevronDown, Loader2, Plus, RefreshCw, RotateCcw, Settings } from "lucide-react";
import { acpAgentLabel, acpAgentPrefKey, groupAcpConfigOptions } from "@/lib/assistant/acpBridge";
import { useAssistant } from "@/lib/assistant/store";
import { getHost } from "@/lib/host";
import { placeModelMenu, type ModelMenuBox } from "@/lib/assistant/modelMenuPlace";
import { composedUiScale, parseUiScale } from "@/lib/uiScale";
import {
  acpReasoningBars,
  AcpModeControl,
  AcpModelList,
  AcpReasoningControl,
  ReasoningBars
} from "./AcpOptionControls";
import { AgentIcon } from "./AgentIcon";

type Tab = "model" | "agent";

/**
 * Compact switcher chip for local agents inside the composer toolbar.
 * Shows the official agent icon, active model (or agent name), and mini
 * reasoning bars. Opens a sleek `Model | Agents` popover.
 */
export function AcpAgentMenu({ disabled = false }: { disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("model");
  const [box, setBox] = useState<ModelMenuBox | null>(null);
  const [authCodeDraft, setAuthCodeDraft] = useState("");
  const root = useRef<HTMLDivElement | null>(null);
  const menu = useRef<HTMLDivElement | null>(null);

  const s = useAssistant();
  const acpApi = getHost().assistant?.acp;
  const agents = s.acpAgents;
  const activePreset = s.settings.acpPreset;
  const activeInfo = agents?.find((item) => item.preset === activePreset);
  const activeKey = acpAgentPrefKey(activePreset);
  const activeReady = Boolean(activeInfo?.available);
  const baseLabel = acpAgentLabel(activePreset);

  const grouped = useMemo(() => groupAcpConfigOptions(s.acpConfigOptions), [s.acpConfigOptions]);
  const activeModel = useMemo(() => {
    const opt = grouped.model;
    if (!opt || typeof opt.currentValue !== "string") return null;
    return opt.options?.find((o) => o.value === opt.currentValue) ?? null;
  }, [grouped.model]);
  const activeReasoning = useMemo(() => {
    const opt = grouped.reasoning;
    if (!opt || typeof opt.currentValue !== "string" || !opt.options?.length) return null;
    const idx = Math.max(0, opt.options.findIndex((o) => o.value === opt.currentValue));
    const choice = opt.options[idx];
    if (!choice) return null;
    return {
      name: choice.name,
      bars: acpReasoningBars(choice.value, choice.name, idx, opt.options.length)
    };
  }, [grouped.reasoning]);

  const chipLabel = activeModel ? activeModel.name : baseLabel;
  const chipTooltip = [baseLabel, activeModel?.name, activeReasoning?.name].filter(Boolean).join(" · ");

  const close = () => {
    setOpen(false);
    setBox(null);
  };

  const place = () => {
    const rect = root.current?.getBoundingClientRect();
    if (!rect) return;
    const scale = composedUiScale(parseUiScale(document.documentElement.dataset.uiScale ?? null));
    const next = placeModelMenu(
      { left: rect.left, top: rect.top },
      { width: window.innerWidth, height: window.innerHeight },
      scale
    );
    setBox((prev) =>
      prev &&
      prev.left === next.left &&
      prev.bottom === next.bottom &&
      prev.width === next.width &&
      prev.maxHeight === next.maxHeight
        ? prev
        : next
    );
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const vv = window.visualViewport;
    window.addEventListener("resize", place);
    vv?.addEventListener("resize", place);
    vv?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      vv?.removeEventListener("resize", place);
      vv?.removeEventListener("scroll", place);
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

  const { acpConfigLoadedFor, acpLoadingConfig, acpConfigError, running, prepareAcpSession } = s;

  useEffect(() => {
    if (
      open &&
      activeReady &&
      acpApi?.prepareSession &&
      acpConfigLoadedFor !== activeKey &&
      !acpLoadingConfig &&
      !acpConfigError &&
      !running
    ) {
      void prepareAcpSession();
    }
  }, [open, activeReady, acpApi, activeKey, acpConfigLoadedFor, acpLoadingConfig, acpConfigError, running, prepareAcpSession]);

  const modeOptions =
    grouped.mode?.options ?? s.acpModes?.availableModes.map((m) => ({ value: m.id, name: m.name, description: m.description })) ?? [];
  const modeValue = grouped.mode ? String(grouped.mode.currentValue) : (s.acpModes?.currentModeId ?? "");
  const hasAnySessionOption = Boolean(grouped.model?.options?.length || grouped.reasoning?.options?.length || modeOptions.length > 0);

  // Show added agents plus any already-installed local agent (or connected OpenRouter) for quick switching.
  const shownAgents: AgentId[] = useMemo(() => {
    const ids = new Set<AgentId>(s.settings.addedAgents);
    ids.add(activePreset);
    for (const info of agents ?? []) {
      if (info.available) ids.add(info.preset);
    }
    if (s.key?.hasKey) ids.add("openrouter");
    return [...ids];
  }, [s.settings.addedAgents, activePreset, agents, s.key?.hasKey]);

  return (
    <div ref={root} className="relative min-w-0 max-w-[16rem] shrink">
      <button
        type="button"
        data-testid="assistant-acp-chip"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        title={chipTooltip}
        className={cn(
          "flex h-7 max-w-full items-center gap-1.5 rounded-full px-1.5 text-[11px] text-[#404040] transition-colors hover:bg-[#f2f2f2] disabled:opacity-40",
          open && "bg-[#f2f2f2]"
        )}
        onClick={() => {
          if (open) close();
          else {
            if (agents === null) void s.refreshAcpAgents();
            setTab(activeReady && acpApi?.prepareSession ? "model" : "agent");
            place();
            setOpen(true);
          }
        }}
      >
        <AgentIcon id={activePreset} size="xs" />
        <span className="truncate font-medium">{chipLabel}</span>
        {activeReasoning ? <ReasoningBars filled={activeReasoning.bars} active /> : null}
        <ChevronDown size={12} className={cn("shrink-0 text-[#6e6e6e] transition-transform", open && "rotate-180")} aria-hidden />
      </button>

      {open && box
        ? createPortal(
            <div
              ref={menu}
              role="dialog"
              aria-label={t("panel.acp.menu.title")}
              data-testid="assistant-acp-menu"
              style={{
                left: box.left,
                bottom: box.bottom,
                width: Math.max(box.width, 288),
                maxHeight: box.maxHeight
              }}
              className="md-ui-scale fixed z-[80] flex flex-col overflow-hidden rounded-xl border border-[#e7e7e7] bg-white p-2 shadow-xl"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  close();
                }
              }}
            >
              <div role="tablist" className="mb-2 flex shrink-0 gap-0.5 rounded-lg bg-[#f2f2f2] p-0.5">
                {(["model", "agent"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={tab === k}
                    data-testid={`assistant-acp-tab-${k}`}
                    className={cn(
                      "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                      tab === k ? "bg-white text-[#2b2b2b] shadow-sm" : "text-[#6e6e6e] hover:text-[#404040]"
                    )}
                    onClick={() => setTab(k)}
                  >
                    <span>{t(k === "model" ? "settings.acp.tab.model" : "settings.acp.tab.agent")}</span>
                  </button>
                ))}
              </div>

              {tab === "model" ? (
                <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
                  <div className="flex shrink-0 items-center justify-between gap-2 px-0.5">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <AgentIcon id={activePreset} size="xs" />
                      <span className="truncate text-[11px] font-medium text-[#5c5c5c]">{baseLabel}</span>
                    </span>
                    {activeReady && acpApi?.prepareSession ? (
                      <button
                        type="button"
                        aria-label={t("settings.acp.optionsRefresh")}
                        title={t("settings.acp.optionsRefresh")}
                        disabled={s.acpLoadingConfig || s.running}
                        className="shrink-0 rounded p-0.5 text-[#6e6e6e] hover:bg-[#f2f2f2] hover:text-[#2b2b2b] disabled:opacity-40"
                        onClick={() => void s.prepareAcpSession()}
                      >
                        <RefreshCw size={12} className={s.acpLoadingConfig ? "animate-spin" : undefined} aria-hidden />
                      </button>
                    ) : null}
                  </div>

                  {!activeReady ? (
                    <div className="space-y-2 rounded-lg border border-[#e7e7e7] bg-[#f7f7f7] p-3 text-center">
                      <p className="text-[11px] text-[#6e6e6e]">{t("settings.acp.notInstalledHint")}</p>
                      <button
                        type="button"
                        className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-white"
                        onClick={() => {
                          s.setView("settings");
                          close();
                        }}
                      >
                        {t("panel.acp.menu.manage")}
                      </button>
                    </div>
                  ) : s.acpLoadingConfig ? (
                    <div className="flex items-center justify-center gap-2 py-6 text-[12px] text-[#6e6e6e]">
                      <Loader2 size={14} className="animate-spin" aria-hidden />
                      <span>{t("settings.acp.optionsLoading")}</span>
                    </div>
                  ) : hasAnySessionOption ? (
                    <>
                      {grouped.model?.options && grouped.model.options.length > 0 ? (
                        <AcpModelList
                          label={grouped.model.name || t("settings.acp.model")}
                          value={String(grouped.model.currentValue)}
                          options={grouped.model.options}
                          onSelect={(val) => void s.setAcpConfigOption(grouped.model!.id, val)}
                        />
                      ) : null}

                      {(grouped.reasoning?.options?.length || modeOptions.length > 0) ? (
                        <div className="shrink-0 space-y-2.5 border-t border-[#f0f0f0] pt-2">
                          {grouped.reasoning?.options && grouped.reasoning.options.length > 0 ? (
                            <AcpReasoningControl
                              label={grouped.reasoning.name || t("settings.acp.reasoning")}
                              value={String(grouped.reasoning.currentValue)}
                              options={grouped.reasoning.options}
                              onChange={(val) => void s.setAcpConfigOption(grouped.reasoning!.id, val)}
                              compact
                            />
                          ) : null}
                          {modeOptions.length > 0 ? (
                            <AcpModeControl
                              label={grouped.mode?.name || t("settings.acp.mode")}
                              value={modeValue}
                              options={modeOptions}
                              onChange={(val) => {
                                if (grouped.mode) void s.setAcpConfigOption(grouped.mode.id, val);
                                else void s.setAcpMode(val);
                              }}
                            />
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  ) : s.acpAuthRequiredFor === activePreset && acpApi?.authenticate ? (
                    <div className="space-y-2 rounded-lg border border-[#fedf89] bg-[#fffaeb] p-2.5" data-testid="assistant-acp-auth-prompt">
                      <p className="text-[11px] font-medium text-[#b54708]">
                        {t("settings.acp.authRequired", { agent: baseLabel })}
                      </p>
                      {(s.acpAuthMethods.length > 0 ? s.acpAuthMethods : [{ id: activePreset, name: baseLabel, type: "agent" as const }]).map((method) => (
                        <button
                          key={method.id}
                          type="button"
                          disabled={s.acpAuthenticating}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                          onClick={() => void s.authenticateAcp(activePreset, method.id)}
                        >
                          {s.acpAuthenticating ? (
                            <>
                              <Loader2 size={12} className="animate-spin" aria-hidden />
                              <span>{t("settings.acp.signingIn")}</span>
                            </>
                          ) : (
                            <span>{t("settings.acp.signIn", { method: method.name })}</span>
                          )}
                        </button>
                      ))}
                      {s.acpAuthenticating ? (
                        <button
                          type="button"
                          className="w-full rounded-md border border-[#d6d6d6] bg-white px-2 py-1 text-[11px] font-medium text-[#404040] hover:bg-[#f2f2f2]"
                          onClick={() => void s.cancelAcpAuth()}
                        >
                          {t("settings.acp.cancelSignIn")}
                        </button>
                      ) : null}
                      {s.acpAuthenticating && (activePreset === "grok" || activePreset === "claude") && acpApi?.submitAuthCode ? (
                        <form
                          className="flex items-center gap-1.5"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const trimmed = authCodeDraft.trim();
                            if (!trimmed) return;
                            void s.submitAcpAuthCode(trimmed).then((ok) => {
                              if (ok) setAuthCodeDraft("");
                            });
                          }}
                        >
                          <input
                            type="text"
                            autoComplete="off"
                            spellCheck={false}
                            value={authCodeDraft}
                            onChange={(e) => setAuthCodeDraft(e.target.value)}
                            placeholder={t("settings.acp.authCodePlaceholder")}
                            aria-label={t("settings.acp.authCodePlaceholder")}
                            className="min-w-0 flex-1 rounded-md border border-[#d6d6d6] bg-white px-2 py-1 font-mono text-[11px] text-[#2b2b2b] placeholder:font-sans placeholder:text-[#9a9a9a] focus:border-accent focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={!authCodeDraft.trim()}
                            className="shrink-0 rounded-md bg-accent px-2 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-40"
                          >
                            {t("settings.acp.authCodeSubmit")}
                          </button>
                        </form>
                      ) : null}
                      {s.acpAuthError ? (
                        <p className="break-words text-[11px] text-[#b42318]" role="alert">
                          {t("settings.acp.authFailed", { error: s.acpAuthError })}
                        </p>
                      ) : null}
                    </div>
                  ) : s.acpConfigError ? (
                    <div className="space-y-2 rounded-lg border border-[#fecdca] bg-[#fef3f2] p-2.5">
                      <p className="break-words text-[11px] text-[#b42318]">
                        {t("settings.acp.optionsError", { error: s.acpConfigError })}
                      </p>
                      <button
                        type="button"
                        className="rounded-md border border-[#d6d6d6] bg-white px-2 py-1 text-[11px] font-medium text-[#2b2b2b] hover:bg-[#f2f2f2]"
                        onClick={() => void s.prepareAcpSession()}
                      >
                        {t("settings.acp.optionsRefresh")}
                      </button>
                    </div>
                  ) : s.acpConfigLoadedFor === activeKey ? (
                    <p className="px-1 py-4 text-center text-[11px] text-[#6e6e6e]">
                      {t("settings.acp.optionsEmpty")}
                    </p>
                  ) : acpApi?.prepareSession ? (
                    <button
                      type="button"
                      className="w-full rounded-md border border-[#dedede] px-2.5 py-1.5 text-[12px] font-medium text-[#404040] hover:bg-[#f2f2f2]"
                      onClick={() => void s.prepareAcpSession()}
                    >
                      {t("settings.acp.optionsLoad")}
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  <div className="flex shrink-0 items-center justify-between px-1 pb-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[#9a9a9a]">
                      {t("panel.acp.menu.title")}
                    </span>
                    <button
                      type="button"
                      aria-label={t("settings.acp.rescan")}
                      title={t("settings.acp.rescan")}
                      className="rounded p-0.5 text-[#6e6e6e] hover:bg-[#f2f2f2] hover:text-[#2b2b2b]"
                      onClick={() => void s.refreshAcpAgents()}
                    >
                      <RefreshCw size={12} className={s.acpScanning ? "animate-spin" : undefined} aria-hidden />
                    </button>
                  </div>

                  <div role="listbox" aria-label={t("settings.acp.agent")} className="min-h-0 flex-1 space-y-1 overflow-auto py-0.5">
                    {shownAgents.map((id) => {
                      const isOpenRouter = id === "openrouter";
                      const spec = !isOpenRouter ? ACP_PRESET_SPECS.find((item) => item.preset === id) : undefined;
                      const info = !isOpenRouter ? agents?.find((item) => item.preset === id) : undefined;
                      const selected = !isOpenRouter && activePreset === id;
                      const label = isOpenRouter ? t("settings.provider.openrouter") : (spec?.label ?? id);
                      const needsAuth = !isOpenRouter && Boolean(info?.available && s.acpAuthRequiredByPreset[id]);
                      const badgeText = isOpenRouter
                        ? t(s.key?.hasKey ? "settings.provider.connected" : "settings.provider.setupNeeded")
                        : info?.available
                          ? needsAuth
                            ? t("settings.acp.authRequiredBadge")
                            : info.installedByMdword && info.installedVersion
                              ? t("settings.acp.managed", { version: info.installedVersion })
                              : t(info.viaNpx ? "settings.acp.viaNpx" : "settings.acp.available")
                          : info?.cliDetected
                            ? t("settings.acp.adapterMissing")
                            : t("settings.acp.unavailable");
                      const badgeOk = isOpenRouter ? Boolean(s.key?.hasKey) : Boolean(info?.available && !needsAuth);

                      return (
                        <button
                          key={id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-colors",
                            selected
                              ? "bg-[#eef2ff] font-medium text-[#2b2b2b] ring-1 ring-inset ring-accent/25"
                              : "text-[#404040] hover:bg-[#f5f5f5]"
                          )}
                          onClick={() => {
                            s.selectAgent(id);
                            if (isOpenRouter) {
                              if (!s.key?.hasKey) s.setView("settings");
                              close();
                            } else {
                              setTab("model");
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
                          <Check size={12} className={cn("shrink-0", selected ? "text-accent" : "invisible")} aria-hidden />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="mt-2 flex shrink-0 items-center justify-between gap-1 border-t border-[#f0f0f0] pt-1.5">
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-[#404040] hover:bg-[#f2f2f2]"
                  onClick={() => {
                    s.setAcpOpenAddForm(true);
                    s.setView("settings");
                    close();
                  }}
                >
                  <Plus size={12} aria-hidden />
                  <span>{t("settings.acp.addAgent")}</span>
                </button>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={t("settings.acp.reset")}
                    title={t("settings.acp.reset")}
                    className="rounded-md p-1 text-[#5c5c5c] hover:bg-[#f2f2f2] hover:text-[#2b2b2b]"
                    onClick={() => {
                      void s.resetAcpSession();
                      close();
                    }}
                  >
                    <RotateCcw size={12} aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={t("panel.acp.menu.manage")}
                    title={t("panel.acp.menu.manage")}
                    className="rounded-md p-1 text-[#5c5c5c] hover:bg-[#f2f2f2] hover:text-[#2b2b2b]"
                    onClick={() => {
                      s.setView("settings");
                      close();
                    }}
                  >
                    <Settings size={12} aria-hidden />
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
