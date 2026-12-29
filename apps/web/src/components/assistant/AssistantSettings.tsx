"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  intelligenceLevel,
  effectiveReasoning,
  imagePriceLabel,
  modelDisplayName,
  parseReasoningEffort,
  reasoningChoices,
  SUGGESTED_MODELS,
  priceLevel,
  t,
  type ModelInfo
} from "@mdword/agent";
import { AlertCircle, ArrowLeft, Check, ChevronDown, Copy, Download, Info, Loader2, LogIn, Plus, RefreshCw, RotateCcw, Search, Trash2, X } from "lucide-react";
import { getHost } from "@/lib/host";
import { activeAgentIdOf, activeProviderOf, shellModeOf, useAssistant } from "@/lib/assistant/store";
import { useApp } from "@/lib/store";
import { ACP_PRESET_SPECS, ALL_AGENT_IDS, type AcpAgentInfo, type AcpTestResult, type AgentId, type ShellMode } from "@mdword/shared";
import { AcpReasoningControl } from "./AcpOptionControls";
import { AgentIcon } from "./AgentIcon";
import { ProviderIcon } from "./ProviderIcon";
import { useModelLists } from "./useModelLists";

const CAPS: (number | null)[] = [1, 3, 5, 10, 25, null];

/** Info icon that shows a short description on hover or keyboard focus. */
function InfoTip({ text }: { text: string }) {
  return (
    <span className="group inline-flex align-middle">
      <span
        role="img"
        tabIndex={0}
        aria-label={text}
        className="inline-flex cursor-help rounded-full text-[#9a9a9a] hover:text-[#5c5c5c] focus-visible:text-[#5c5c5c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <Info size={13} aria-hidden />
      </span>
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute inset-x-1 top-full z-30 mt-1 rounded-lg bg-[#2b2b2b] px-2.5 py-2 text-left text-[11px] font-normal normal-case leading-snug tracking-normal text-white opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

function Section({ title, tip, children }: { title?: string; tip?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      {title ? (
        <h3 className="relative flex items-center justify-between px-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#6e6e6e]">
          {title}
          {tip ? <InfoTip text={tip} /> : null}
        </h3>
      ) : null}
      <div className="space-y-2 rounded-xl border border-[#e7e7e7] bg-white p-2.5">{children}</div>
    </section>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  note,
  testId
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  note: string;
  testId: string;
}) {
  return (
    <label className="relative flex cursor-pointer items-start gap-3 rounded-lg px-1 py-1 hover:bg-[#f7f7f7]">
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-[12px] font-medium text-[#2b2b2b]">
          {label}
          <InfoTip text={note} />
        </span>
      </span>
      <span className="relative mt-0.5 inline-flex h-5 w-9 shrink-0">
        <input
          type="checkbox"
          className="peer sr-only"
          data-testid={testId}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="absolute inset-0 rounded-full bg-[#dedede] transition-colors peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent" />
        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
      </span>
    </label>
  );
}

const controlClass =
  "w-full rounded-md border border-[#dedede] bg-white px-2 py-1.5 text-[12px] text-[#2b2b2b] focus:border-accent focus:outline-none";
const buttonClass =
  "rounded-md border border-[#dedede] px-2.5 py-1.5 text-[12px] font-medium text-[#404040] hover:bg-[#f2f2f2] disabled:opacity-50";

function shortPrice(info: ModelInfo | undefined): string {
  if (!info) return "";
  const p = (v: number) => {
    const n = v * 1_000_000;
    return Number.isInteger(Math.round(n * 100) / 100) && Math.round(n * 100) % 100 === 0 ? String(Math.round(n)) : n.toFixed(2);
  };
  if (info.promptPrice === 0 && info.completionPrice === 0) return "free";
  return `$${p(info.promptPrice)} / $${p(info.completionPrice)}`;
}

/** Five small bars; `level` of them are filled. A missing level shows empty, faint bars. */
export function Meter({
  level,
  tone,
  label,
  estimated = false
}: {
  level: number | null;
  tone: "brain" | "cost";
  label: string;
  estimated?: boolean;
}) {
  const on = tone === "brain" ? "bg-accent" : "bg-[#f79009]";
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex shrink-0 items-end gap-px ${estimated ? "opacity-60" : ""}`}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <span
          key={i}
          className={`w-[3px] rounded-[1px] ${level != null && i <= level ? on : level == null ? "bg-[#f2f2f2]" : "bg-[#e7e7e7]"}`}
          style={{ height: 3 + i * 2 }}
        />
      ))}
    </span>
  );
}

function ModelScores({ info }: { info: ModelInfo | undefined }) {
  if (!info) return null;
  const brain = intelligenceLevel(info);
  const cost = priceLevel(info);
  const brainLabel =
    brain == null
      ? t("settings.model.noScore")
      : info.intelligenceEstimated
        ? t("settings.model.estimated", { value: info.intelligence!.toFixed(0) })
        : `${t("settings.model.intelligence")}: ${info.intelligence!.toFixed(1)}`;
  const costLabel = `${t("settings.model.cost")}: ${shortPrice(info)}`;
  return (
    <span className="flex shrink-0 items-center gap-2.5">
      <Meter level={brain} tone="brain" label={brainLabel} estimated={info.intelligenceEstimated} />
      <Meter level={cost} tone="cost" label={costLabel} />
    </span>
  );
}

/**
 * A small fixed set of choices as a picker: the trigger shows the current one with its
 * note, the list shows every option with its note. Same look as the model picker.
 */
function ChoicePicker<T extends string>({
  value,
  options,
  onSelect,
  label,
  testId
}: {
  value: T;
  options: { value: T; label: string; note?: string }[];
  onSelect: (value: T) => void;
  label: string;
  testId: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <div
      className="rounded-lg border border-[#dedede] bg-white"
      data-testid={testId}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-medium text-[#2b2b2b]">{current?.label}</span>
          {current?.note ? <span className="block truncate text-[10px] text-[#6e6e6e]">{current.note}</span> : null}
        </span>
        <ChevronDown size={14} className={`shrink-0 text-[#6e6e6e] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div role="listbox" aria-label={label} className="border-t border-[#e7e7e7] p-1.5">
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={selected}
                data-testid={`${testId}-${option.value}`}
                className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left ${
                  selected ? "bg-[#ececec]" : "hover:bg-[#f2f2f2]"
                }`}
                onClick={() => {
                  onSelect(option.value);
                  setOpen(false);
                }}
              >
                <Check size={12} className={selected ? "mt-0.5 shrink-0 text-accent" : "invisible mt-0.5 shrink-0"} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] text-[#2b2b2b]">{option.label}</span>
                  {option.note ? (
                    <span className="mt-0.5 block text-[11px] leading-snug text-[#6e6e6e]">{option.note}</span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

const zeroPrice = { imageTokenPrice: 0 };

function ModelPicker({
  current,
  models,
  rows,
  onSelect,
  variant = "text"
}: {
  current: string;
  models: ModelInfo[] | null;
  rows: ModelInfo[];
  onSelect: (id: string) => void;
  /** `image` lists picture models, shows what a picture costs, and has no scores. */
  variant?: "text" | "image";
}) {
  const image = variant === "image";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const byId = useMemo(() => new Map((models ?? []).map((m) => [m.id, m])), [models]);
  const needle = query.trim().toLowerCase();
  const matches = (id: string, name?: string) =>
    !needle || id.toLowerCase().includes(needle) || (name ?? "").toLowerCase().includes(needle);
  const nameOf = (id: string) => modelDisplayName(byId.get(id)?.name, id);
  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const choose = (id: string) => {
    onSelect(id);
    close();
  };
  const row = (id: string) => {
    const selected = id === current;
    return (
      <button
        key={id}
        type="button"
        role="option"
        aria-selected={selected}
        title={id}
        className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] ${
          selected ? "bg-[#ececec] text-[#2b2b2b]" : "text-[#404040] hover:bg-[#f2f2f2]"
        }`}
        onClick={() => choose(id)}
      >
        <Check size={12} className={selected ? "shrink-0 text-accent" : "invisible shrink-0"} />
        <ProviderIcon id={id} />
        <span className="min-w-0 flex-1 truncate">{nameOf(id)}</span>
        {image ? (
          <span className="shrink-0 text-[10px] text-[#6e6e6e]">{imagePriceLabel(byId.get(id) ?? zeroPrice)}</span>
        ) : (
          <ModelScores info={byId.get(id)} />
        )}
      </button>
    );
  };
  const shown = rows.filter((m) => matches(m.id, m.name));

  return (
    <div
      className="rounded-lg border border-[#dedede] bg-white"
      data-testid={image ? "assistant-image-model" : "assistant-model"}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
        onClick={() => setOpen((v) => !v)}
      >
        <ProviderIcon id={current} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-medium text-[#2b2b2b]">{nameOf(current)}</span>
          <span className="block truncate text-[10px] text-[#6e6e6e]">
            {(image
              ? [current.split("/")[0], imagePriceLabel(byId.get(current) ?? zeroPrice)]
              : [shortPrice(byId.get(current))]
            )
              .filter(Boolean)
              .join(" · ") || current}
          </span>
        </span>
        <ChevronDown size={14} className={`shrink-0 text-[#6e6e6e] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div className="border-t border-[#e7e7e7] p-1.5">
          <div className="relative">
            <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[#9a9a9a]" />
            <input
              autoFocus
              type="search"
              aria-label={t("settings.model.search")}
              placeholder={t("settings.model.search")}
              className="w-full rounded-md bg-[#f2f2f2] py-1.5 pl-6 pr-2 text-[12px] text-[#2b2b2b] placeholder:text-[#9a9a9a] focus:outline-none focus:ring-1 focus:ring-accent"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {image ? null : (
            <div className="relative mt-1.5 flex items-center justify-end gap-3 px-2 text-[10px] text-[#9a9a9a]">
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                {t("settings.model.intelligence")}
              </span>
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-[#f79009]" />
                {t("settings.model.cost")}
              </span>
              <InfoTip text={t("settings.model.scoreNote")} />
            </div>
          )}
          <div
            role="listbox"
            aria-label={image ? t("settings.imageModel") : t("settings.model")}
            className="mt-0.5 max-h-60 overflow-auto"
          >
            {shown.map((m) => row(m.id))}
            {shown.length === 0 ? <p className="px-2 py-3 text-[11px] text-[#6e6e6e]">{t("settings.model.empty")}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const SHELL_CHOICES: ShellMode[] = ["off", "manual", "ai", "always"];

function ShellSection() {
  const s = useAssistant();
  const [asking, setAsking] = useState<ShellMode | null>(null);
  const hasFolder = useApp((a) => Boolean(a.workspace?.root));
  const api = getHost().assistant?.shell;
  const { refreshShell } = s;
  useEffect(() => {
    if (api) void refreshShell();
  }, [api, refreshShell]);
  const mode = shellModeOf(s);
  const avail = s.shellAvailability;
  const noShell = avail != null && !avail.bash && !avail.powershell;
  if (!api || !hasFolder) {
    return (
      <Section title={t("settings.shell")}>
        <p className="px-1 text-[11px] leading-snug text-[#6e6e6e]">{t("settings.shell.unavailable")}</p>
      </Section>
    );
  }
  const choose = (next: ShellMode) => {
    if (next === "ai" || next === "always") setAsking(next);
    else {
      setAsking(null);
      s.setShellMode(next);
    }
  };
  return (
    <Section title={t("settings.shell")} tip={t("settings.shell.note")}>
      <div role="radiogroup" aria-label={t("settings.shell")} className="space-y-1.5" data-testid="assistant-shell-modes">
        {SHELL_CHOICES.map((choice) => {
          const selected = mode === choice;
          return (
            <label
              key={choice}
              className={`relative flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-[12px] ${
                selected ? "border-accent bg-[#f5f8ff]" : "border-[#e7e7e7] hover:bg-[#f7f7f7]"
              } ${choice !== "off" && noShell ? "cursor-not-allowed opacity-50" : ""}`}
            >
              <input
                type="radio"
                name="assistant-shell-mode"
                className="mt-0.5 accent-accent"
                data-testid={`assistant-shell-${choice}`}
                checked={selected}
                disabled={choice !== "off" && noShell}
                onChange={() => choose(choice)}
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 font-medium text-[#2b2b2b]">
                  {t(`settings.shell.${choice}`)}
                  <InfoTip text={t(`settings.shellNote.${choice}`)} />
                </span>
              </span>
            </label>
          );
        })}
      </div>
      {noShell ? <p className="px-1 text-[11px] text-[#b54708]">{t("settings.shell.noShell")}</p> : null}
      {asking ? (
        <div className="space-y-2 rounded-lg border border-[#fedf89] bg-[#fffaeb] p-2.5" data-testid="assistant-shell-warning">
          <h4 className="text-[12px] font-semibold text-[#93370d]">{t("settings.shell.warn.title")}</h4>
          <p className="text-[11px] leading-snug text-[#93370d]">{t("settings.shell.warn.body")}</p>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded-md bg-[#2b2b2b] px-2.5 py-1.5 text-[12px] font-medium text-white"
              data-testid="assistant-shell-confirm"
              onClick={() => {
                s.setShellMode(asking);
                setAsking(null);
              }}
            >
              {t("settings.shell.warn.confirm")}
            </button>
            <button type="button" className={buttonClass} onClick={() => setAsking(null)}>
              {t("settings.shell.warn.cancel")}
            </button>
          </div>
        </div>
      ) : null}
    </Section>
  );
}

function acpStatusDotClass(info: AcpAgentInfo | undefined): string {
  if (info?.available) return info.viaNpx ? "bg-[#3b82f6]" : "bg-[#12b76a]";
  if (info?.cliDetected) return "bg-[#f79009]";
  return "bg-[#d0d5dd]";
}

function formatAcpTestError(result: Extract<AcpTestResult, { ok: false }>): string {
  if (result.error === "timeout") return t("settings.acp.testTimeout");
  if (result.error === "agent-unavailable") return t("error.acp.unavailable");
  const combined = result.detail ? `${result.error} — ${result.detail}` : result.error;
  return t("settings.acp.testFailed", { error: combined });
}

function agentLabelOf(id: AgentId): string {
  if (id === "openrouter") return t("settings.provider.openrouter");
  return ACP_PRESET_SPECS.find((item) => item.preset === id)?.label ?? id;
}

function AcpProviderSection() {
  const s = useAssistant();
  const host = getHost().assistant;
  const acpApi = host?.acp;
  const acpAvailable = Boolean(acpApi);
  const provider = activeProviderOf(s);
  const activeAgentId = activeAgentIdOf(s);
  const agents = s.acpAgents;

  const [copiedPreset, setCopiedPreset] = useState<string | null>(null);
  const [testingKeys, setTestingKeys] = useState<Record<string, boolean>>({});
  const [testResults, setTestResults] = useState<Record<string, AcpTestResult>>({});
  const [restarted, setRestarted] = useState(false);
  const [authCodeDraft, setAuthCodeDraft] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const autoTestedRef = useRef<Record<string, string>>({});
  const autoProbedAuthRef = useRef<Record<string, string>>({});
  const pickerWrapRef = useRef<HTMLDivElement | null>(null);

  const { acpScanning, refreshAcpAgents, acpOpenAddForm, setAcpOpenAddForm, prepareAcpSession } = s;

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!pickerWrapRef.current?.contains(event.target as Node)) {
        setPickerOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [pickerOpen]);

  useEffect(() => {
    if (acpAvailable && agents === null && !acpScanning) {
      void refreshAcpAgents();
    }
  }, [acpAvailable, agents, acpScanning, refreshAcpAgents]);

  useEffect(() => {
    if (acpOpenAddForm) {
      setPickerOpen(true);
      setAcpOpenAddForm(false);
    }
  }, [acpOpenAddForm, setAcpOpenAddForm]);

  const runTest = async (preset: AcpAgentInfo["preset"]) => {
    if (!acpApi?.testAgent) return;
    setTestingKeys((prev) => ({ ...prev, [preset]: true }));
    setTestResults((prev) => {
      const next = { ...prev };
      delete next[preset];
      return next;
    });
    try {
      const result = await acpApi.testAgent({ preset });
      setTestResults((prev) => ({ ...prev, [preset]: result }));
      if (result.ok && result.authRequired === true) {
        const methods = result.authMethods ?? [];
        useAssistant.setState((cur) => ({
          acpAuthRequiredByPreset: { ...cur.acpAuthRequiredByPreset, [preset]: methods },
          ...(cur.settings.acpPreset === preset
            ? { acpAuthRequiredFor: preset, acpAuthMethods: methods }
            : {})
        }));
      } else if (result.ok && result.authRequired === false) {
        useAssistant.setState((cur) => {
          if (!(preset in cur.acpAuthRequiredByPreset)) return cur;
          const nextByPreset = { ...cur.acpAuthRequiredByPreset };
          delete nextByPreset[preset];
          return {
            acpAuthRequiredByPreset: nextByPreset,
            ...(cur.acpAuthRequiredFor === preset
              ? { acpAuthRequiredFor: null, acpAuthMethods: [] }
              : {})
          };
        });
      }
    } catch {
      setTestResults((prev) => ({ ...prev, [preset]: { ok: false, error: "spawn-failed" } }));
    } finally {
      setTestingKeys((prev) => {
        const next = { ...prev };
        delete next[preset];
        return next;
      });
    }
  };

  // Agents shown in the user's list: explicitly added ones plus whichever agent is currently active.
  const myAgents = useMemo(() => {
    const out: AgentId[] = [];
    for (const id of s.settings.addedAgents) {
      if (!out.includes(id)) out.push(id);
    }
    if (provider === "openrouter" && s.key?.hasKey && !out.includes("openrouter")) {
      out.push("openrouter");
    }
    if (provider === "acp" && !out.includes(s.settings.acpPreset)) {
      out.push(s.settings.acpPreset);
    }
    return out;
  }, [s.settings.addedAgents, s.settings.acpPreset, s.key?.hasKey, provider]);

  useEffect(() => {
    if (!acpAvailable || !acpApi?.testAgent || !agents || acpScanning || s.running) return;
    for (const id of myAgents) {
      if (id === "openrouter") continue;
      const info = agents.find((item) => item.preset === id);
      if (!info?.available) {
        delete autoTestedRef.current[id];
        continue;
      }
      const sig = `${info.command}\0${info.args.join("\0")}\0${info.installedVersion ?? ""}`;
      if (autoTestedRef.current[id] === sig) continue;
      autoTestedRef.current[id] = sig;
      void runTest(info.preset);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acpAvailable, acpApi, agents, acpScanning, myAgents, s.running]);

  useEffect(() => {
    if (!acpAvailable || !acpApi?.prepareSession || !agents || acpScanning || s.running || s.acpLoadingConfig) return;
    if (provider !== "acp") return;
    const info = agents.find((item) => item.preset === s.settings.acpPreset);
    if (!info?.available) return;
    const sig = `${info.command}\0${info.args.join("\0")}\0${info.installedVersion ?? ""}`;
    if (autoProbedAuthRef.current[info.preset] === sig) return;
    autoProbedAuthRef.current[info.preset] = sig;
    if (s.acpConfigLoadedFor === info.preset || s.acpAuthRequiredFor === info.preset) return;
    void prepareAcpSession();
  }, [
    acpAvailable,
    acpApi,
    agents,
    acpScanning,
    provider,
    s.settings.acpPreset,
    s.running,
    s.acpLoadingConfig,
    s.acpConfigLoadedFor,
    s.acpAuthRequiredFor,
    prepareAcpSession
  ]);

  if (!acpAvailable) return null;

  const copyCommand = (preset: string, text: string) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedPreset(preset);
        setTimeout(() => setCopiedPreset((cur) => (cur === preset ? null : cur)), 1800);
      })
      .catch(() => undefined);
  };

  const selectedSpec = ACP_PRESET_SPECS.find((item) => item.preset === s.settings.acpPreset);
  const selectedInfo = agents?.find((item) => item.preset === s.settings.acpPreset);

  const badgeFor = (id: AgentId): { text: string; tone: "green" | "amber" | "gray" | "accent" } => {
    if (id === "openrouter") {
      return s.key?.hasKey
        ? { text: t("settings.provider.connected"), tone: "green" }
        : { text: t("settings.provider.connect"), tone: "accent" };
    }
    const info = agents?.find((item) => item.preset === id);
    if (info?.available) {
      if (s.acpAuthRequiredByPreset[id]) {
        return { text: t("settings.acp.authRequiredBadge"), tone: "amber" };
      }
      const rowRes = testResults[id];
      if (rowRes && !rowRes.ok) {
        return { text: t("settings.acp.unavailable"), tone: "amber" };
      }
      if (info.installedByMdword && info.installedVersion) {
        return { text: t("settings.acp.managed", { version: info.installedVersion }), tone: "green" };
      }
      return { text: t(info.viaNpx ? "settings.acp.viaNpx" : "settings.acp.available"), tone: info.viaNpx ? "accent" : "green" };
    }
    if (info?.cliDetected) return { text: t("settings.acp.adapterMissing"), tone: "amber" };
    return { text: t("settings.acp.unavailable"), tone: "gray" };
  };

  const toneClass = (tone: "green" | "amber" | "gray" | "accent") => {
    if (tone === "green") return "bg-[#ecfdf3] text-[#027a48]";
    if (tone === "amber") return "bg-[#fffaeb] text-[#b54708]";
    if (tone === "accent") return "bg-[#eef2ff] text-[#3538cd]";
    return "bg-[#f2f2f2] text-[#6e6e6e]";
  };

  return (
    <Section title={t("settings.provider")} tip={t("settings.provider.note")}>
      <div className="space-y-3" data-testid="assistant-provider">
        {/* Toolbar row + floating agent picker */}
        <div
          ref={pickerWrapRef}
          className="relative flex items-center justify-between gap-2 px-0.5"
          data-testid="assistant-acp-settings"
        >
          <span className="flex min-w-0 items-center gap-1 text-[11px] text-[#6e6e6e]">
            <InfoTip text={t("settings.acp.agent.note")} />
            <span className="truncate">{t(acpScanning ? "settings.acp.scanning" : "settings.provider")}</span>
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="assistant-acp-rescan"
              aria-label={t("settings.acp.rescan")}
              title={t("settings.acp.rescan")}
              className="rounded-md p-1 text-[#5c5c5c] hover:bg-[#f2f2f2] hover:text-[#2b2b2b] disabled:opacity-40"
              disabled={acpScanning}
              onClick={() => {
                autoTestedRef.current = {};
                autoProbedAuthRef.current = {};
                setTestResults({});
                void refreshAcpAgents();
              }}
            >
              <RefreshCw size={12} className={acpScanning ? "animate-spin" : undefined} aria-hidden />
            </button>
            <button
              type="button"
              data-testid="assistant-acp-add-custom"
              aria-haspopup="menu"
              aria-expanded={pickerOpen}
              className="inline-flex items-center gap-1 rounded-md bg-accent px-2 py-1 text-[11px] font-medium text-white hover:opacity-90"
              onClick={() => setPickerOpen((v) => !v)}
            >
              <Plus size={12} aria-hidden />
              <span>{t("settings.acp.addAgent")}</span>
            </button>
          </div>

          {pickerOpen ? (
            <div
              data-testid="assistant-agent-picker"
              role="menu"
              aria-label={t("settings.acp.pickerTitle")}
              className="absolute inset-x-0 top-full z-40 mt-1.5 max-h-[min(420px,60vh)] overflow-auto rounded-xl border border-[#d6d6d6] bg-white p-2 shadow-[0_12px_32px_rgba(16,24,40,0.16)]"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#5c5c5c]">
                  {t("settings.acp.pickerTitle")}
                </span>
                <button
                  type="button"
                  aria-label={t("settings.acp.pickerClose")}
                  title={t("settings.acp.pickerClose")}
                  className="rounded p-0.5 text-[#6e6e6e] hover:bg-[#f2f2f2] hover:text-[#2b2b2b]"
                  onClick={() => setPickerOpen(false)}
                >
                  <X size={13} aria-hidden />
                </button>
              </div>
              <div className="space-y-1">
                {ALL_AGENT_IDS.map((id) => {
                  const alreadyAdded = myAgents.includes(id);
                  const badge = badgeFor(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      role="menuitem"
                      data-testid={`assistant-pick-agent-${id}`}
                      className="flex w-full items-center gap-2.5 rounded-lg border border-transparent bg-white px-2 py-2 text-left transition-colors hover:border-[#d6e0ff] hover:bg-[#eef2ff]"
                      onClick={() => {
                        s.addAgent(id);
                        setPickerOpen(false);
                      }}
                    >
                      <AgentIcon id={id} size="md" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-semibold text-[#2b2b2b]">
                          {agentLabelOf(id)}
                        </span>
                        <span className="block truncate text-[10px] text-[#6e6e6e]">
                          {t(`settings.acp.desc.${id}`)}
                        </span>
                      </span>
                      <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${toneClass(alreadyAdded ? "gray" : badge.tone)}`}>
                        {alreadyAdded ? t("settings.acp.added") : badge.text}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        {/* User's added agents list */}
        {myAgents.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#dedede] bg-[#fafafa] px-3 py-4 text-center text-[11px] text-[#6e6e6e]">
            {t("settings.acp.empty")}
          </p>
        ) : (
          <div role="radiogroup" aria-label={t("settings.acp.agent")} className="space-y-1">
            {myAgents.map((id) => {
              const checked = activeAgentId === id;
              const badge = badgeFor(id);
              const info = id !== "openrouter" ? agents?.find((item) => item.preset === id) : undefined;
              const rowAuthMethods = id !== "openrouter" ? s.acpAuthRequiredByPreset[id] : undefined;
              const needsAuth = Boolean(info?.available && rowAuthMethods);
              const rowTesting = id !== "openrouter" && Boolean(testingKeys[id]);
              const rowChecking = id !== "openrouter" && (rowTesting || (checked && s.acpLoadingConfig));
              const rowResult = id !== "openrouter" ? testResults[id] : undefined;
              const subtitle =
                id === "openrouter"
                  ? t("settings.provider.cloudNote")
                  : info?.available
                    ? needsAuth
                      ? t("settings.acp.authRequired", { agent: agentLabelOf(id) })
                      : rowChecking
                        ? t("settings.acp.checking")
                        : rowResult?.ok
                          ? t("settings.acp.testOk", {
                              agent: [rowResult.agentName, rowResult.agentVersion].filter(Boolean).join(" ") || agentLabelOf(id)
                            })
                          : rowResult
                            ? formatAcpTestError(rowResult)
                            : t(`settings.acp.desc.${id}`)
                    : info?.cliDetected && info.cliPath
                      ? info.cliPath
                      : t(`settings.acp.desc.${id}`);
              const subtitleTone = needsAuth
                ? "text-[#b54708]"
                : rowChecking
                  ? "text-[#6e6e6e]"
                  : rowResult && !rowResult.ok
                    ? "text-[#b42318]"
                    : rowResult?.ok
                      ? "text-[#027a48]"
                      : "text-[#6e6e6e]";
              const cardClass = needsAuth
                ? checked
                  ? "overflow-hidden rounded-lg border border-[#f79009] bg-[#fffaeb] transition-colors"
                  : "overflow-hidden rounded-lg border border-[#fedf89] bg-[#fffcf5] transition-colors hover:border-[#f79009]"
                : checked
                  ? "overflow-hidden rounded-lg border border-accent bg-[#eef2ff] transition-colors"
                  : "overflow-hidden rounded-lg border border-[#e0e0e0] bg-white transition-colors hover:bg-[#f7f7f7]";
              return (
                <div
                  key={id}
                  data-testid={id === "openrouter" ? "assistant-provider-openrouter" : `assistant-acp-preset-${id}`}
                  className={cardClass}
                >
                  <div className="flex items-center gap-1 py-2 pl-2.5 pr-1.5">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      onClick={() => s.selectAgent(id)}
                    >
                      <AgentIcon id={id} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-medium text-[#2b2b2b]">
                          {agentLabelOf(id)}
                        </span>
                        <span
                          className={`block truncate text-[10px] ${subtitleTone} ${id !== "openrouter" && !info?.available && info?.cliDetected ? "font-mono" : ""}`}
                        >
                          {subtitle}
                        </span>
                      </span>
                      <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${toneClass(badge.tone)}`}>
                        {badge.text}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={t("settings.acp.removeAgent")}
                      title={t("settings.acp.removeAgent")}
                      className="shrink-0 rounded p-1 text-[#9a9a9a] hover:bg-white/80 hover:text-[#b42318]"
                      onClick={() => s.removeAgent(id)}
                    >
                      <Trash2 size={12} aria-hidden />
                    </button>
                  </div>
                  {id !== "openrouter" && needsAuth && acpApi?.authenticate ? (
                    <div
                      className="space-y-2 border-t border-[#fedf89]/80 bg-white/60 px-2.5 py-2"
                      data-testid="assistant-acp-auth-prompt"
                    >
                      <p className="text-[10px] leading-snug text-[#7a4b00]">
                        {t("settings.acp.authActionHint")}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(rowAuthMethods && rowAuthMethods.length > 0
                          ? rowAuthMethods
                          : [{ id, name: agentLabelOf(id), type: "agent" as const }]
                        ).map((method) => (
                          <button
                            key={method.id}
                            type="button"
                            disabled={s.acpAuthenticating}
                            data-testid={`assistant-acp-signin-${method.id}`}
                            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                            onClick={() => void s.authenticateAcp(id, method.id)}
                          >
                            {s.acpAuthenticating ? (
                              <>
                                <Loader2 size={12} className="animate-spin" aria-hidden />
                                <span>{t("settings.acp.signingIn")}</span>
                              </>
                            ) : (
                              <>
                                <LogIn size={12} aria-hidden />
                                <span>{t("settings.acp.signIn", { method: method.name })}</span>
                              </>
                            )}
                          </button>
                        ))}
                        {s.acpAuthenticating ? (
                          <button
                            type="button"
                            className="rounded-md border border-[#d6d6d6] bg-white px-2 py-1.5 text-[11px] font-medium text-[#404040] hover:bg-[#f2f2f2]"
                            onClick={() => void s.cancelAcpAuth()}
                          >
                            {t("settings.acp.cancelSignIn")}
                          </button>
                        ) : null}
                      </div>
                      {s.acpAuthenticating && (id === "grok" || id === "claude") && acpApi?.submitAuthCode ? (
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
                            className="shrink-0 rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-40"
                          >
                            {t("settings.acp.authCodeSubmit")}
                          </button>
                        </form>
                      ) : null}
                      {s.acpAuthError && checked ? (
                        <p className="flex items-start gap-1.5 text-[11px] text-[#b42318]" role="alert">
                          <AlertCircle size={12} className="mt-0.5 shrink-0" aria-hidden />
                          <span className="min-w-0 break-words">{t("settings.acp.authFailed", { error: s.acpAuthError })}</span>
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {/* Install guidance for an unavailable local agent */}
        {provider === "acp" ? (
          <>
            {selectedSpec && selectedInfo && !selectedInfo.available ? (
              <div className="space-y-2 rounded-lg border border-[#e7e7e7] bg-[#f9fafb] p-2.5">
                <p className="text-[11px] leading-snug text-[#5c5c5c]">
                  {selectedInfo.cliDetected && selectedInfo.cliPath
                    ? t("settings.acp.cliFound", { path: selectedInfo.cliPath })
                    : t("settings.acp.notInstalledHint")}
                </p>
                {acpApi?.installAdapter && selectedInfo.canInstall ? (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      data-testid={`assistant-acp-install-${selectedSpec.preset}`}
                      disabled={s.acpInstallingPreset !== null}
                      className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-[12px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                      onClick={() => void s.installAcpAdapter(selectedSpec.preset)}
                    >
                      {s.acpInstallingPreset === selectedSpec.preset ? (
                        <>
                          <Loader2 size={12} className="animate-spin" aria-hidden />
                          <span>{t("settings.acp.installing")}</span>
                        </>
                      ) : (
                        <>
                          <Download size={12} aria-hidden />
                          <span>{t("settings.acp.install")}</span>
                        </>
                      )}
                    </button>
                    {s.acpInstallErrors[selectedSpec.preset] ? (
                      <p className="flex items-start gap-1.5 text-[11px] text-[#b42318]" role="alert">
                        <AlertCircle size={12} className="mt-0.5 shrink-0" aria-hidden />
                        <span className="min-w-0 break-words">
                          {t("settings.acp.installFailed", { error: s.acpInstallErrors[selectedSpec.preset]! })}
                        </span>
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {selectedInfo.installHint ? (
                  <div className="space-y-1">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-[#6e6e6e]">
                      {t("settings.acp.installCommand")}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <code className="min-w-0 flex-1 overflow-x-auto rounded border border-[#e7e7e7] bg-white px-2 py-1 font-mono text-[11px] text-[#2b2b2b]">
                        {selectedInfo.installHint}
                      </code>
                      <button
                        type="button"
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#dedede] bg-white px-2 py-1 text-[11px] text-[#404040] hover:bg-[#f2f2f2]"
                        aria-label={t("settings.acp.copy")}
                        onClick={() => copyCommand(selectedSpec.preset, selectedInfo.installHint!)}
                      >
                        {copiedPreset === selectedSpec.preset ? (
                          <>
                            <Check size={11} className="text-[#027a48]" aria-hidden />
                            <span>{t("settings.acp.copied")}</span>
                          </>
                        ) : (
                          <>
                            <Copy size={11} aria-hidden />
                            <span>{t("settings.acp.copy")}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex items-center gap-2 border-t border-[#f0f0f0] pt-2">
              <button
                type="button"
                className={`${buttonClass} inline-flex items-center gap-1.5`}
                data-testid="assistant-acp-reset"
                onClick={() => {
                  void s.resetAcpSession().then(() => {
                    setRestarted(true);
                    setTimeout(() => setRestarted(false), 2000);
                  });
                }}
              >
                <RotateCcw size={12} aria-hidden />
                <span>{t("settings.acp.reset")}</span>
              </button>
              {restarted ? (
                <span className="text-[11px] text-[#027a48]" role="status">
                  {t("settings.acp.restarted")}
                </span>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </Section>
  );
}

export function AssistantSettings() {
  const s = useAssistant();
  const [draft, setDraft] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [keyError, setKeyError] = useState<null | "invalid" | "storage">(null);
  const host = getHost().assistant;

  const { current, currentImage, textList, imageList } = useModelLists();
  const isAcp = activeProviderOf(s) === "acp";

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="assistant-settings">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-[#e7e7e7] px-2 py-2">
        <button
          type="button"
          aria-label={t("settings.back")}
          title={t("settings.back")}
          data-testid="assistant-settings-back"
          className="rounded-md p-1 text-[#6e6e6e] hover:bg-[#f2f2f2] hover:text-[#2b2b2b]"
          onClick={() => s.setView("chat")}
        >
          <ArrowLeft size={16} />
        </button>
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-[#6e6e6e]">{t("settings.title")}</h2>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-auto bg-[#f7f7f7] p-3">
        {!s.settings.noticeAccepted ? (
          <section className="space-y-2 rounded-lg border border-[#fedf89] bg-[#fffaeb] p-2.5" data-testid="assistant-notice">
            <h3 className="text-[12px] font-semibold text-[#93370d]">{t("settings.notice.title")}</h3>
            <p className="text-[12px] leading-snug text-[#7a2e0e]">{t(isAcp ? "settings.acp.notice.body" : "settings.notice.body")}</p>
            <button
              type="button"
              data-testid="assistant-notice-accept"
              className="rounded-md bg-accent px-2.5 py-1.5 text-[12px] font-medium text-white"
              onClick={() => s.updateSettings({ noticeAccepted: true })}
            >
              {t("settings.notice.accept")}
            </button>
          </section>
        ) : null}

        <AcpProviderSection />

        {!isAcp ? (
        <>
        <Section title={t("settings.account")} tip={s.key?.hasKey ? t("settings.key.note") : undefined}>
          {s.key?.hasKey ? (
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[#404040]" data-testid="assistant-key-masked">
                {t("settings.key.saved", { masked: s.key.masked ?? "" })}
              </span>
              <button type="button" className={buttonClass} data-testid="assistant-key-clear" onClick={() => void s.clearKey()}>
                {t("settings.key.clear")}
              </button>
            </div>
          ) : (
            <p className="text-[12px] text-[#6e6e6e]">{t("settings.key.none")}</p>
          )}
          {!s.key?.hasKey ? (
            <div className="space-y-2">
              <button
                type="button"
                data-testid="assistant-sign-in"
                className="w-full rounded-md bg-accent px-2.5 py-1.5 text-[12px] font-medium text-white disabled:opacity-60"
                disabled={s.signIn === "waiting"}
                onClick={() => void s.startSignIn()}
              >
                {s.signIn === "waiting" ? t("settings.signingIn") : t("settings.signIn")}
              </button>
              {s.signIn === "waiting" && host?.cancelSignIn ? (
                <button type="button" className={buttonClass} onClick={() => void s.cancelSignIn()}>
                  {t("panel.stop")}
                </button>
              ) : null}
              {s.signIn === "failed" ? (
                <p className="text-[12px] text-[#b42318]" role="alert">
                  {t("settings.signin.failed")}
                </p>
              ) : null}
              {s.signIn === "cancelled" ? (
                <p className="text-[12px] text-[#6e6e6e]">{t("settings.signin.cancelled")}</p>
              ) : null}
              <label className="block space-y-1">
                <span className="text-[11px] text-[#6e6e6e]">{t("settings.pasteKey")}</span>
                <div className="flex gap-1.5">
                  <input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    data-testid="assistant-key-input"
                    className={controlClass}
                    placeholder={t("settings.key.placeholder")}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      setKeyError(null);
                    }}
                  />
                  <button
                    type="button"
                    data-testid="assistant-key-save"
                    className={buttonClass}
                    disabled={!draft.trim()}
                    onClick={async () => {
                      const result = await s.saveKey(draft);
                      if (result === "ok") setDraft("");
                      else setKeyError(result);
                    }}
                  >
                    {t("settings.key.save")}
                  </button>
                </div>
              </label>
              {keyError ? (
                <p className="text-[12px] text-[#b42318]" role="alert">
                  {keyError === "storage" ? t("error.secureStorage") : t("error.auth")}
                </p>
              ) : null}
            </div>
          ) : null}
        </Section>

        <Section title={t("settings.model")}>
          {s.modelsFailed ? <p className="px-1 text-[11px] leading-snug text-[#b54708]">{t("settings.model.failed")}</p> : null}
          <ModelPicker
            current={current}
            models={s.models}
            rows={textList}
            onSelect={(modelId) => s.updateSettings({ modelId })}
          />
          <div className="space-y-1" data-testid="assistant-reasoning">
            <div className="relative flex items-center justify-end px-0.5">
              <InfoTip text={t("settings.reasoning.note")} />
            </div>
            <AcpReasoningControl
              testIdPrefix="assistant-settings-reasoning"
              label={t("settings.reasoning")}
              value={effectiveReasoning(s.settings.reasoningEffort, SUGGESTED_MODELS.find((m) => m.id === current))}
              options={reasoningChoices(SUGGESTED_MODELS.find((m) => m.id === current)).map((effort) => ({
                value: effort,
                name: t(`settings.reasoning.${effort}`)
              }))}
              onChange={(val) => s.updateSettings({ reasoningEffort: parseReasoningEffort(val) })}
            />
          </div>
          <div className="space-y-1">
            <span className="relative flex items-center gap-1 px-1 text-[12px] font-medium text-[#404040]">
              {t("settings.imageModel")}
              <InfoTip text={t("settings.imageModel.note")} />
            </span>
            {s.imageModelsFailed ? (
              <p className="px-1 text-[11px] leading-snug text-[#b54708]">{t("settings.imageModel.failed")}</p>
            ) : null}
            <ModelPicker
              variant="image"
              current={currentImage}
              models={imageList}
              rows={imageList}
              onSelect={(imageModelId) => s.updateSettings({ imageModelId })}
            />
          </div>
          <label className="block space-y-1">
            <span className="px-1 text-[12px] font-medium text-[#404040]">{t("settings.cap")}</span>
          <select
            aria-label={t("settings.cap")}
            data-testid="assistant-cap"
            className={controlClass}
            value={s.settings.spendCapUsd === null ? "off" : String(s.settings.spendCapUsd)}
            onChange={(e) => s.updateSettings({ spendCapUsd: e.target.value === "off" ? null : Number(e.target.value) })}
          >
            {CAPS.map((cap) => (
              <option key={cap ?? "off"} value={cap === null ? "off" : String(cap)}>
                {cap === null ? t("settings.cap.off") : t("settings.cap.value", { amount: `$${cap}` })}
              </option>
            ))}
          </select>
          </label>
        </Section>

        <Section>
          <Toggle
            testId="assistant-privacy"
            checked={s.settings.privacyOnly}
            onChange={(checked) => s.updateSettings({ privacyOnly: checked })}
            label={t("settings.privacy")}
            note={t("settings.privacy.note")}
          />
          <Toggle
            testId="assistant-zdr"
            checked={s.settings.zdrOnly}
            onChange={(checked) => s.updateSettings({ zdrOnly: checked })}
            label={t("settings.zdr")}
            note={t("settings.zdr.note")}
          />
          <Toggle
            testId="assistant-web-search"
            checked={s.settings.webSearch}
            onChange={(checked) => s.updateSettings({ webSearch: checked })}
            label={t("settings.web")}
            note={t("settings.web.note")}
          />
          <div className="space-y-1">
            <span className="relative flex items-center gap-1 px-1 text-[12px] font-medium text-[#404040]">
              {t("settings.edits")}
              <InfoTip text={t("settings.edits.note")} />
            </span>
            <ChoicePicker
              testId="assistant-edit-approval"
              label={t("settings.edits")}
              value={s.settings.editApproval}
              options={(["manual", "auto"] as const).map((choice) => ({
                value: choice,
                label: t(`settings.edits.${choice}`),
                note: t(`settings.editsNote.${choice}`)
              }))}
              onSelect={(editApproval) => s.updateSettings({ editApproval })}
            />
          </div>
        </Section>

        <ShellSection />
        </>
        ) : (
          <Section title={t("settings.edits")} tip={t("settings.edits.note")}>
            <ChoicePicker
              testId="assistant-edit-approval"
              label={t("settings.edits")}
              value={s.settings.editApproval}
              options={(["manual", "auto"] as const).map((choice) => ({
                value: choice,
                label: t(`settings.edits.${choice}`),
                note: t(`settings.editsNote.${choice}`)
              }))}
              onSelect={(editApproval) => s.updateSettings({ editApproval })}
            />
          </Section>
        )}

        <Section title={t("settings.history")} tip={t("settings.history.note")}>
          {confirmClear ? (
            <div className="flex gap-2">
              <button
                type="button"
                className={`${buttonClass} !border-[#b42318] !text-[#b42318]`}
                data-testid="assistant-clear-history-confirm"
                onClick={() => {
                  setConfirmClear(false);
                  void s.clearHistory();
                }}
              >
                {t("settings.history.confirm")}
              </button>
              <button type="button" className={buttonClass} onClick={() => setConfirmClear(false)}>
                {t("settings.history.cancel")}
              </button>
            </div>
          ) : (
            <button type="button" className={buttonClass} data-testid="assistant-clear-history" onClick={() => setConfirmClear(true)}>
              {t("settings.history.clear")}
            </button>
          )}
        </Section>
      </div>
    </div>
  );
}
