"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  effectiveReasoning,
  formatPerMillion,
  imagePriceLabel,
  imagePriceLevel,
  priceLevel,
  parseReasoningEffort,
  reasoningChoices,
  SUGGESTED_MODELS,
  t,
  type ModelInfo
} from "@mdword/agent";
import { cn } from "@mdword/ui";
import { Check, ChevronDown, Search } from "lucide-react";
import { useAssistant } from "@/lib/assistant/store";
import { placeModelMenu, type ModelMenuBox } from "@/lib/assistant/modelMenuPlace";
import { composedUiScale, parseUiScale } from "@/lib/uiScale";
import { Meter } from "./AssistantSettings";
import { useModelLists } from "./useModelLists";

type Kind = "text" | "image";

const REASONING_ORDER = ["default", "none", "low", "medium", "high"] as const;

/** Name without the "Vendor: " prefix OpenRouter puts in front. */
function plainName(info: ModelInfo | undefined, id: string): string {
  return info?.name?.replace(/^[^:]+:\s*/, "") ?? id;
}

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
  const textById = useMemo(() => new Map((lists.models ?? []).map((m) => [m.id, m])), [lists.models]);
  const imageById = useMemo(() => new Map(lists.imageList.map((m) => [m.id, m])), [lists.imageList]);
  const suggestedCurrent = SUGGESTED_MODELS.find((m) => m.id === lists.current);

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
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {hint ? <span className="shrink-0">{hint}</span> : null}
    </button>
  );

  const textRow = (id: string, info: ModelInfo | undefined) => {
    const cost = <TextCost info={info} />;
    return row(id, plainName(info, id), cost, id === lists.current, () => updateSettings({ modelId: id }));
  };
  const imageRow = (info: ModelInfo) => {
    const cost = <ImageCost info={imageById.get(info.id) ?? info} />;
    return row(info.id, plainName(info, info.id), cost, info.id === lists.currentImage, () =>
      updateSettings({ imageModelId: info.id })
    );
  };

  const heading = (label: string) => (
    <div className="px-2 pb-0.5 pt-2 text-[10px] font-medium uppercase tracking-wide text-[#9a9a9a]">{label}</div>
  );

  const textRows = (() => {
    const suggested = lists.suggested.filter((m) => hit(m.id, textById.get(m.id)?.name));
    const others = lists.others.filter((m) => hit(m.id, m.name));
    return { suggested, others };
  })();
  const imageRows = lists.imageList.filter((m) => hit(m.id, m.name));
  const empty = kind === "text" ? textRows.suggested.length + textRows.others.length === 0 : imageRows.length === 0;

  const label = plainName(textById.get(lists.current), lists.current);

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
          "flex h-7 max-w-full items-center gap-1 rounded-full px-2 text-[11px] text-[#5c5c5c] hover:bg-[#f2f2f2] disabled:opacity-40",
          open && "bg-[#f2f2f2]"
        )}
        onClick={() => {
          if (open) close();
          else {
            place();
            setOpen(true);
          }
        }}
      >
        <span className="truncate">{label}</span>
        <ChevronDown size={12} className={cn("shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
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
                {(["text", "image"] as const).map((k) => (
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
                    }}
                  >
                    {t(k === "text" ? "panel.model.text" : "panel.model.image")}
                  </button>
                ))}
              </div>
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
                {kind === "text" ? (
                  <>
                    {textRows.suggested.length ? (
                      <div>
                        {heading(t("panel.model.suggested"))}
                        {textRows.suggested.map((m) => textRow(m.id, textById.get(m.id)))}
                      </div>
                    ) : null}
                    {textRows.others.length ? (
                      <div>
                        {heading(t("settings.model.all"))}
                        {textRows.others.map((m) => textRow(m.id, m))}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div>
                    {imageRows.map((m) => imageRow(m))}
                  </div>
                )}
                {empty ? <p className="px-2 py-3 text-[11px] text-[#6e6e6e]">{t("settings.model.empty")}</p> : null}
              </div>
              {kind === "text" ? (
                <div className="mt-1.5 shrink-0 border-t border-[#f2f2f2] pt-1.5">
                  <div className="px-1 pb-1 text-[10px] font-medium uppercase tracking-wide text-[#9a9a9a]">
                    {t("settings.reasoning")}
                  </div>
                  <div role="radiogroup" aria-label={t("settings.reasoning")} className="flex gap-0.5 rounded-lg bg-[#f2f2f2] p-0.5">
                    {REASONING_ORDER.filter((choice) => reasoningChoices(suggestedCurrent).includes(choice)).map((choice) => {
                      const selected = effectiveReasoning(effort, suggestedCurrent) === choice;
                      return (
                        <button
                          key={choice}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`assistant-reasoning-${choice}`}
                          className={cn(
                            "flex-1 truncate rounded-md px-1 py-1 text-[11px]",
                            selected ? "bg-white font-medium text-[#2b2b2b] shadow-sm" : "text-[#6e6e6e] hover:text-[#404040]"
                          )}
                          onClick={() => updateSettings({ reasoningEffort: parseReasoningEffort(choice) })}
                        >
                          {t(`settings.reasoning.${choice}`)}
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
