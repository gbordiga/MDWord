"use client";

import { useMemo, useState } from "react";
import { t } from "@mdword/agent";
import type { AcpConfigOptionValue } from "@mdword/shared";
import { cn } from "@mdword/ui";
import { Brain, Check, ChevronDown, Search } from "lucide-react";
import { ProviderIcon } from "./ProviderIcon";

/**
 * Map provider-less ACP model ids (e.g. `claude-sonnet-4`, `gemini-2.5-pro`,
 * `gpt-5-codex`) onto OpenRouter-style slugs so `ProviderIcon` shows brand marks.
 */
export function acpModelIconId(value: string, name?: string): string {
  if (value.includes("/")) return value;
  const hay = `${value} ${name ?? ""}`.toLowerCase();
  if (hay.includes("claude") || hay.includes("anthropic") || hay.includes("sonnet") || hay.includes("opus") || hay.includes("haiku")) {
    return `anthropic/${value}`;
  }
  if (hay.includes("gemini") || hay.includes("google") || hay.includes("antigravity")) {
    return `google/${value}`;
  }
  if (hay.includes("gpt") || hay.includes("codex") || hay.includes("openai") || /\bo[134](?:[-_\s]|$)/.test(hay)) {
    return `openai/${value}`;
  }
  if (hay.includes("deepseek")) return `deepseek/${value}`;
  if (hay.includes("qwen")) return `qwen/${value}`;
  if (hay.includes("llama") || hay.includes("meta")) return `meta/${value}`;
  if (hay.includes("mistral") || hay.includes("codestral")) return `mistralai/${value}`;
  if (hay.includes("grok")) return `x-ai/${value}`;
  if (hay.includes("kimi") || hay.includes("moonshot")) return `moonshotai/${value}`;
  return value;
}

/**
 * Compute an intensity score (0..maxBars) for a reasoning option so users can
 * read effort levels visually at a glance.
 */
export function acpReasoningBars(
  value: string,
  name: string,
  index: number,
  total: number,
  maxBars = 4
): number {
  const token = `${value} ${name}`.toLowerCase();
  if (/\b(none|off|disabled|0)\b/.test(token)) return 0;
  if (/\b(xhigh|x-high|extra.?high|max|maximum|ultra)\b/.test(token)) return maxBars;
  if (/\b(high|deep)\b/.test(token)) return Math.max(1, maxBars - (total > 4 ? 1 : 0));
  if (/\b(med|medium|balanced|standard|default|auto)\b/.test(token)) return Math.max(1, Math.ceil(maxBars / 2));
  if (/\b(low|fast|light|min|minimal)\b/.test(token)) return 1;
  if (total <= 1) return Math.ceil(maxBars / 2);
  return Math.max(1, Math.round(((index + 1) / total) * maxBars));
}

/** Small ascending bars showing reasoning effort level. */
export function ReasoningBars({
  filled,
  total = 4,
  active = false,
  className
}: {
  filled: number;
  total?: number;
  active?: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 items-end gap-[1.5px]", className)}>
      {Array.from({ length: total }, (_, i) => {
        const on = i < filled;
        return (
          <span
            key={i}
            className={cn(
              "w-[2.5px] rounded-[1px] transition-colors",
              on ? (active ? "bg-accent" : "bg-[#5c5c5c]") : "bg-[#dadada]"
            )}
            style={{ height: 4 + i * 2 }}
          />
        );
      })}
    </span>
  );
}

/** Visual, evenly laid-out reasoning/effort selector with intensity bars and description. */
export function AcpReasoningControl({
  label,
  value,
  options,
  onChange,
  testIdPrefix = "assistant-acp-reasoning",
  compact = false
}: {
  label: string;
  value: string;
  options: readonly AcpConfigOptionValue[];
  onChange: (value: string) => void;
  testIdPrefix?: string;
  compact?: boolean;
}) {
  const selectedIndex = Math.max(0, options.findIndex((opt) => opt.value === value));
  const selected = options[selectedIndex];
  const activeBars = selected
    ? acpReasoningBars(selected.value, selected.name, selectedIndex, options.length)
    : 0;
  const gridCols =
    options.length <= 2
      ? "grid-cols-2"
      : options.length === 3
        ? "grid-cols-3"
        : options.length === 4
          ? "grid-cols-4"
          : "grid-cols-3";

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#6e6e6e]">
          <Brain size={11} className="shrink-0 text-[#6e6e6e]" aria-hidden />
          <span>{label}</span>
        </span>
        <ReasoningBars filled={activeBars} active />
      </div>
      <div
        role="radiogroup"
        aria-label={label}
        className={cn("grid gap-1 rounded-lg bg-[#f2f2f2] p-1", gridCols)}
      >
        {options.map((choice, index) => {
          const isSelected = choice.value === value;
          const bars = acpReasoningBars(choice.value, choice.name, index, options.length);
          return (
            <button
              key={choice.value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              data-testid={`${testIdPrefix}-${choice.value}`}
              title={choice.description ?? undefined}
              className={cn(
                "flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-md px-1.5 text-center transition-all",
                compact ? "py-1" : "py-1.5",
                isSelected
                  ? "bg-white font-medium text-[#2b2b2b] shadow-sm ring-1 ring-black/5"
                  : "text-[#6e6e6e] hover:bg-white/60 hover:text-[#2b2b2b]"
              )}
              onClick={() => onChange(choice.value)}
            >
              <span className="w-full truncate text-[11px] leading-tight">{choice.name}</span>
              <ReasoningBars filled={bars} active={isSelected} />
            </button>
          );
        })}
      </div>
      {selected?.description ? (
        <p className="px-0.5 text-[10px] leading-snug text-[#6e6e6e]">{selected.description}</p>
      ) : null}
    </div>
  );
}

/** Clean segmented bar for 2–3 modes, or compact pill selector for more. */
export function AcpModeControl({
  label,
  value,
  options,
  onChange,
  testId = "assistant-acp-mode"
}: {
  label: string;
  value: string;
  options: readonly AcpConfigOptionValue[];
  onChange: (value: string) => void;
  testId?: string;
}) {
  if (options.length <= 3) {
    const selected = options.find((opt) => opt.value === value);
    return (
      <div className="space-y-1">
        <span className="block px-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#6e6e6e]">
          {label}
        </span>
        <div role="radiogroup" aria-label={label} data-testid={testId} className="flex gap-0.5 rounded-lg bg-[#f2f2f2] p-0.5">
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                title={opt.description ?? undefined}
                className={cn(
                  "flex-1 truncate rounded-md px-2 py-1 text-[11px] transition-colors",
                  isSelected
                    ? "bg-white font-medium text-[#2b2b2b] shadow-sm"
                    : "text-[#6e6e6e] hover:text-[#2b2b2b]"
                )}
                onClick={() => onChange(opt.value)}
              >
                {opt.name}
              </button>
            );
          })}
        </div>
        {selected?.description ? (
          <p className="px-0.5 text-[10px] leading-snug text-[#6e6e6e]">{selected.description}</p>
        ) : null}
      </div>
    );
  }
  return (
    <AcpSelectPicker
      label={label}
      value={value}
      options={options}
      onChange={onChange}
      testId={testId}
    />
  );
}

/** Searchable list of models with provider icons and descriptions (used in composer popover). */
export function AcpModelList({
  label,
  value,
  options,
  onSelect,
  testId = "assistant-acp-model"
}: {
  label: string;
  value: string;
  options: readonly AcpConfigOptionValue[];
  onSelect: (value: string) => void;
  testId?: string;
}) {
  const [query, setQuery] = useState("");
  const showSearch = options.length > 5;
  const needle = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      !needle
        ? options
        : options.filter(
            (opt) =>
              opt.name.toLowerCase().includes(needle) ||
              opt.value.toLowerCase().includes(needle) ||
              (opt.description ?? "").toLowerCase().includes(needle)
          ),
    [options, needle]
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5" data-testid={testId}>
      {showSearch ? (
        <div className="relative shrink-0">
          <Search
            size={12}
            className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[#9a9a9a]"
            aria-hidden
          />
          <input
            type="search"
            aria-label={t("settings.acp.model.search")}
            placeholder={t("settings.acp.model.search")}
            className="w-full rounded-md bg-[#f2f2f2] py-1.5 pl-6 pr-2 text-[12px] text-[#2b2b2b] placeholder:text-[#9a9a9a] focus:outline-none focus:ring-1 focus:ring-accent"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      ) : null}
      <div
        role="listbox"
        aria-label={label}
        className="min-h-0 flex-1 space-y-0.5 overflow-auto pr-0.5"
      >
        {filtered.map((opt) => {
          const selected = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={selected}
              title={opt.description ?? opt.value}
              className={cn(
                "flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
                selected
                  ? "bg-[#eef2ff] text-[#2b2b2b] ring-1 ring-inset ring-accent/25"
                  : "text-[#404040] hover:bg-[#f5f5f5]"
              )}
              onClick={() => onSelect(opt.value)}
            >
              <Check
                size={12}
                className={cn("mt-0.5 shrink-0", selected ? "text-accent" : "invisible")}
                aria-hidden
              />
              <span className="mt-0.5 shrink-0">
                <ProviderIcon id={acpModelIconId(opt.value, opt.name)} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate text-[12px] leading-snug", selected && "font-medium")}>
                  {opt.name}
                </span>
                {opt.description ? (
                  <span className="block truncate text-[10px] leading-snug text-[#6e6e6e]">
                    {opt.description}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
        {filtered.length === 0 ? (
          <p className="px-2 py-3 text-center text-[11px] text-[#6e6e6e]">{t("settings.acp.model.empty")}</p>
        ) : null}
      </div>
    </div>
  );
}

/** Expandable searchable picker matching MDWord's `ModelPicker` style (used in Settings). */
export function AcpSelectPicker({
  label,
  value,
  options,
  onChange,
  showIcon = false,
  testId
}: {
  label: string;
  value: string;
  options: readonly AcpConfigOptionValue[];
  onChange: (value: string) => void;
  showIcon?: boolean;
  testId: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const current = options.find((opt) => opt.value === value) ?? options[0];
  const showSearch = options.length > 5;
  const needle = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      !needle
        ? options
        : options.filter(
            (opt) =>
              opt.name.toLowerCase().includes(needle) ||
              opt.value.toLowerCase().includes(needle) ||
              (opt.description ?? "").toLowerCase().includes(needle)
          ),
    [options, needle]
  );

  const close = () => {
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="space-y-1">
      <span className="block px-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#6e6e6e]">
        {label}
      </span>
      <div
        className="rounded-lg border border-[#dedede] bg-white"
        data-testid={testId}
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
          aria-label={label}
          className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
          onClick={() => (open ? close() : setOpen(true))}
        >
          {showIcon && current ? <ProviderIcon id={acpModelIconId(current.value, current.name)} /> : null}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12px] font-medium text-[#2b2b2b]">
              {current?.name ?? value}
            </span>
            {current?.description ? (
              <span className="block truncate text-[10px] text-[#6e6e6e]">{current.description}</span>
            ) : null}
          </span>
          <ChevronDown
            size={14}
            className={cn("shrink-0 text-[#6e6e6e] transition-transform", open && "rotate-180")}
            aria-hidden
          />
        </button>
        {open ? (
          <div className="border-t border-[#e7e7e7] p-1.5">
            {showSearch ? (
              <div className="relative mb-1.5">
                <Search
                  size={12}
                  className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[#9a9a9a]"
                  aria-hidden
                />
                <input
                  autoFocus
                  type="search"
                  aria-label={t("settings.acp.model.search")}
                  placeholder={t("settings.acp.model.search")}
                  className="w-full rounded-md bg-[#f2f2f2] py-1.5 pl-6 pr-2 text-[12px] text-[#2b2b2b] placeholder:text-[#9a9a9a] focus:outline-none focus:ring-1 focus:ring-accent"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            ) : null}
            <div role="listbox" aria-label={label} className="max-h-56 space-y-0.5 overflow-auto">
              {filtered.map((opt) => {
                const selected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
                      selected ? "bg-[#eef2ff] text-[#2b2b2b]" : "text-[#404040] hover:bg-[#f2f2f2]"
                    )}
                    onClick={() => {
                      onChange(opt.value);
                      close();
                    }}
                  >
                    <Check
                      size={12}
                      className={cn("mt-0.5 shrink-0", selected ? "text-accent" : "invisible")}
                      aria-hidden
                    />
                    {showIcon ? (
                      <span className="mt-0.5 shrink-0">
                        <ProviderIcon id={acpModelIconId(opt.value, opt.name)} />
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-[12px]", selected && "font-medium")}>
                        {opt.name}
                      </span>
                      {opt.description ? (
                        <span className="block truncate text-[10px] text-[#6e6e6e]">{opt.description}</span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
              {filtered.length === 0 ? (
                <p className="px-2 py-3 text-center text-[11px] text-[#6e6e6e]">{t("settings.acp.model.empty")}</p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
