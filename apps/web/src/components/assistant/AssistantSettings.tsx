"use client";

import { useEffect, useMemo, useState } from "react";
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
import { ArrowLeft, Check, ChevronDown, Info, Search } from "lucide-react";
import { getHost } from "@/lib/host";
import { activeProviderOf, shellModeOf, useAssistant } from "@/lib/assistant/store";
import { useApp } from "@/lib/store";
import { ACP_PRESETS, ACP_PRESET_SPECS, type AcpAgentPreset, type ShellMode } from "@mdword/shared";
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

function AcpProviderSection() {
  const s = useAssistant();
  const host = getHost().assistant;
  const acpAvailable = Boolean(host?.acp);
  const provider = activeProviderOf(s);
  const agents = s.acpAgents;

  useEffect(() => {
    if (acpAvailable && provider === "acp" && agents === null) {
      void s.refreshAcpAgents();
    }
  }, [acpAvailable, provider, agents, s]);

  if (!acpAvailable) return null;

  return (
    <Section title={t("settings.provider")} tip={t("settings.provider.note")}>
      <div role="radiogroup" aria-label={t("settings.provider")} className="flex gap-1.5" data-testid="assistant-provider">
        {(["openrouter", "acp"] as const).map((choice) => {
          const selected = provider === choice;
          return (
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`assistant-provider-${choice}`}
              className={
                selected
                  ? "flex-1 rounded-md border border-accent bg-[#eef2ff] px-2.5 py-1.5 text-[12px] font-medium text-[#2b2b2b]"
                  : "flex-1 rounded-md border border-[#d6d6d6] bg-white px-2.5 py-1.5 text-[12px] text-[#404040] hover:bg-[#f2f2f2]"
              }
              onClick={() => s.updateSettings({ provider: choice })}
            >
              {t(`settings.provider.${choice}`)}
            </button>
          );
        })}
      </div>

      {provider === "acp" ? (
        <div className="space-y-2.5 pt-1" data-testid="assistant-acp-settings">
          <div className="space-y-1">
            <span className="flex items-center gap-1 px-1 text-[12px] font-medium text-[#404040]">
              {t("settings.acp.agent")}
              <InfoTip text={t("settings.acp.agent.note")} />
            </span>
            <div role="radiogroup" aria-label={t("settings.acp.agent")} className="space-y-1">
              {ACP_PRESETS.map((preset: AcpAgentPreset) => {
                const spec = ACP_PRESET_SPECS.find((item) => item.preset === preset);
                const info = agents?.find((item) => item.preset === preset);
                const label = spec ? spec.label : t("settings.acp.custom");
                const statusText =
                  preset === "custom"
                    ? null
                    : info
                      ? info.available
                        ? t(info.viaNpx ? "settings.acp.viaNpx" : "settings.acp.available")
                        : t("settings.acp.unavailable")
                      : null;
                const checked = s.settings.acpPreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    data-testid={`assistant-acp-preset-${preset}`}
                    className={
                      checked
                        ? "flex w-full items-center justify-between rounded-md border border-accent bg-[#eef2ff] px-2.5 py-1.5 text-left text-[12px] font-medium text-[#2b2b2b]"
                        : "flex w-full items-center justify-between rounded-md border border-[#e0e0e0] bg-white px-2.5 py-1.5 text-left text-[12px] text-[#404040] hover:bg-[#f2f2f2]"
                    }
                    onClick={() => s.updateSettings({ acpPreset: preset })}
                  >
                    <span>{label}</span>
                    {statusText ? <span className="text-[11px] text-[#6e6e6e]">{statusText}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>

          {s.settings.acpPreset === "custom" ? (
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="px-1 text-[11px] font-medium text-[#404040]">{t("settings.acp.customCommand")}</span>
                <input
                  type="text"
                  value={s.settings.acpCustomCommand}
                  placeholder={t("settings.acp.customCommand.placeholder")}
                  data-testid="assistant-acp-custom-command"
                  className="w-full rounded-md border border-[#d6d6d6] bg-white px-2.5 py-1.5 font-mono text-[12px] text-[#2b2b2b]"
                  onChange={(e) => s.updateSettings({ acpCustomCommand: e.target.value })}
                />
              </label>
              <label className="block space-y-1">
                <span className="px-1 text-[11px] font-medium text-[#404040]">{t("settings.acp.customArgs")}</span>
                <input
                  type="text"
                  value={s.settings.acpCustomArgs}
                  placeholder={t("settings.acp.customArgs.placeholder")}
                  data-testid="assistant-acp-custom-args"
                  className="w-full rounded-md border border-[#d6d6d6] bg-white px-2.5 py-1.5 font-mono text-[12px] text-[#2b2b2b]"
                  onChange={(e) => s.updateSettings({ acpCustomArgs: e.target.value })}
                />
              </label>
            </div>
          ) : null}

          <button
            type="button"
            className={buttonClass}
            data-testid="assistant-acp-reset"
            onClick={() => void s.resetAcpSession()}
          >
            {t("settings.acp.reset")}
          </button>
        </div>
      ) : null}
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
          <label className="block space-y-1">
            <span className="flex items-center gap-1 px-1 text-[12px] font-medium text-[#404040]">
              {t("settings.reasoning")}
              <InfoTip text={t("settings.reasoning.note")} />
            </span>
            <select
              data-testid="assistant-reasoning"
              aria-label={t("settings.reasoning")}
              className={controlClass}
              value={effectiveReasoning(s.settings.reasoningEffort, SUGGESTED_MODELS.find((m) => m.id === current))}
              onChange={(e) => s.updateSettings({ reasoningEffort: parseReasoningEffort(e.target.value) })}
            >
              {reasoningChoices(SUGGESTED_MODELS.find((m) => m.id === current)).map((effort) => (
                <option key={effort} value={effort}>
                  {t(`settings.reasoning.${effort}`)}
                </option>
              ))}
            </select>
          </label>
          <div className="space-y-1">
            <span className="flex items-center gap-1 px-1 text-[12px] font-medium text-[#404040]">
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
            <span className="flex items-center gap-1 px-1 text-[12px] font-medium text-[#404040]">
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
