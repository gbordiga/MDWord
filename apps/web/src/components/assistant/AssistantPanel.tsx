"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  activeSlash,
  EMPTY_CAPABILITIES,
  formatUsd,
  slashBadgeLength,
  slashChoices,
  t,
  type Capabilities,
  type SlashChoice
} from "@mdword/agent";
import { cn } from "@mdword/ui";
import { AlertCircle, Check, ChevronRight, ArrowDown, ArrowUp, CornerDownRight, FilePenLine, FileText, Folder, Globe, History, Loader2, LogIn, Plus, RefreshCw, ScrollText, Settings, Sparkles, Square, Terminal, X } from "lucide-react";
import type { ShellMode } from "@mdword/shared";
import { getHost } from "@/lib/host";
import { relativeWorkspacePath } from "@mdword/workspace";
import { useApp } from "@/lib/store";
import { groupThread, type ThreadBlock, type WorkEntry } from "@/lib/assistant/thread";
import { linkifyWikilinks, safeHref, wikiTargetFromHref } from "@/lib/assistant/links";
import { openWikiTarget } from "@/lib/openEditorLink";
import { acpAgentLabel } from "@/lib/assistant/acpBridge";
import { activeProviderOf, isAcpReady, shellModeOf, useAssistant } from "@/lib/assistant/store";
import { mentionFiles } from "@/lib/assistant/context";
import { instructionPaths, loadCapabilities } from "@/lib/assistant/env";
import { activeMention, filterMentionFiles, isFolderMention, splitMentions, type MentionSegment } from "@/lib/assistant/mentions";
import type { ThreadItem } from "@/lib/assistant/thread";
import { AcpAgentMenu } from "./AcpAgentMenu";
import { AgentIcon } from "./AgentIcon";
import { AssistantHistory } from "./AssistantHistory";
import { AssistantSettings } from "./AssistantSettings";
import { CommandCard, CommandStep } from "./CommandCard";
import { DeleteCard, DeleteStep } from "./DeleteCard";
import { ImageCard } from "./ImageCard";
import { ModelMenu } from "./ModelMenu";
import { EditCard, EditStep } from "./EditCard";
import { PermissionCard, PermissionStep } from "./PermissionCard";

const iconButton =
  "rounded-md p-1 text-[#6e6e6e] hover:bg-[#f2f2f2] hover:text-[#2b2b2b] disabled:opacity-40";

function ToolLine({ item, inProgress = false }: { item: Extract<ThreadItem, { kind: "tool" }>; inProgress?: boolean }) {
  const [open, setOpen] = useState(false);
  const spinning = item.status === "running" || inProgress;
  const hasDetail = Boolean(item.detail?.trim());
  const icon = spinning ? (
    <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden />
  ) : item.status === "ok" ? (
    <Check size={12} className="shrink-0" aria-hidden />
  ) : (
    <AlertCircle size={12} className="shrink-0 text-[#b42318]" aria-hidden />
  );
  return (
    <div
      data-testid="assistant-tool"
      data-status={item.status}
      title={hasDetail ? item.detail : undefined}
      className="text-[11px] text-[#6e6e6e]"
    >
      {hasDetail ? (
        <button
          type="button"
          aria-expanded={open}
          className="flex w-full items-center gap-1.5 text-left hover:text-[#404040]"
          onClick={() => setOpen((v) => !v)}
        >
          {icon}
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          <ChevronRight size={12} className={cn("shrink-0 transition-transform", open && "rotate-90")} aria-hidden />
        </button>
      ) : (
        <div className="flex items-center gap-1.5">
          {icon}
          <span className="min-w-0 truncate">{item.label}</span>
        </div>
      )}
      {open && hasDetail ? (
        <div className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all border-l border-[#e7e7e7] pl-2.5 font-mono text-[11px] leading-snug text-[#5c5c5c]">
          {item.detail}
        </div>
      ) : null}
    </div>
  );
}

const markdownComponents = {
  a: ({ href, children }: { href?: string; children?: React.ReactNode }) => {
    const wiki = wikiTargetFromHref(href);
    if (wiki) {
      return (
        <a
          href={href}
          data-testid="assistant-wikilink"
          className="rounded bg-[#ececec] px-1 text-[#2563eb] underline"
          onClick={(event) => {
            event.preventDefault();
            openWikiTarget(wiki);
          }}
        >
          {children}
        </a>
      );
    }
    const safe = safeHref(href);
    return safe ? (
      <a href={safe} target="_blank" rel="noopener noreferrer" className="text-accent underline">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    );
  },
  img: ({ alt }: { alt?: string }) => <span>{alt}</span>,
  p: ({ children }: { children?: React.ReactNode }) => <p className="my-1.5 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ className, children }: { className?: string; children?: React.ReactNode }) => (
    <ul
      className={
        className?.includes("contains-task-list")
          ? "my-1.5 list-none space-y-1 pl-0"
          : "my-1.5 list-disc space-y-0.5 pl-5"
      }
    >
      {children}
    </ul>
  ),
  li: ({ className, children }: { className?: string; children?: React.ReactNode }) => (
    <li
      className={
        className?.includes("task-list-item")
          ? "list-none [&_input[type=checkbox]]:mr-1.5 [&_input[type=checkbox]]:align-middle"
          : undefined
      }
    >
      {children}
    </li>
  ),
  ol: ({ children }: { children?: React.ReactNode }) => <ol className="my-1.5 list-decimal space-y-0.5 pl-5">{children}</ol>,
  h1: ({ children }: { children?: React.ReactNode }) => <h3 className="mb-1 mt-2 text-[14px] font-semibold">{children}</h3>,
  h2: ({ children }: { children?: React.ReactNode }) => <h3 className="mb-1 mt-2 text-[14px] font-semibold">{children}</h3>,
  h3: ({ children }: { children?: React.ReactNode }) => <h4 className="mb-1 mt-2 text-[13px] font-semibold">{children}</h4>,
  h4: ({ children }: { children?: React.ReactNode }) => <h4 className="mb-1 mt-2 text-[13px] font-semibold">{children}</h4>,
  blockquote: ({ children }: { children?: React.ReactNode }) => (
    <blockquote className="my-1.5 border-l-2 border-[#dedede] pl-2 text-[#5c5c5c]">{children}</blockquote>
  ),
  pre: ({ children }: { children?: React.ReactNode }) => (
    <pre className="my-1.5 overflow-auto rounded-md bg-[#f2f2f2] p-2 text-[12px]">{children}</pre>
  ),
  // Block code lives inside <pre>, which styles it; only inline code gets its own chip.
  code: ({ className, children }: { className?: string; children?: React.ReactNode }) => (
    <code className={cn(className ? "" : "[:not(pre)>&]:rounded [:not(pre)>&]:bg-[#f2f2f2] [:not(pre)>&]:px-1 [:not(pre)>&]:py-0.5", "font-mono text-[12px]")}>{children}</code>
  ),
  table: ({ children }: { children?: React.ReactNode }) => (
    <div className="my-1.5 overflow-auto">
      <table className="border-collapse text-[12px]">{children}</table>
    </div>
  ),
  th: ({ children }: { children?: React.ReactNode }) => (
    <th className="border border-[#e7e7e7] bg-[#f7f7f7] px-1.5 py-0.5 text-left font-semibold">{children}</th>
  ),
  td: ({ children }: { children?: React.ReactNode }) => <td className="border border-[#e7e7e7] px-1.5 py-0.5">{children}</td>
};

const remarkPlugins = [remarkGfm];

// Memoized: while one answer streams, older messages must not be parsed again.
const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={remarkPlugins} components={markdownComponents}>
      {linkifyWikilinks(text)}
    </ReactMarkdown>
  );
});

const VISIBLE_STEPS = 3;

function renderEntry(entry: WorkEntry, inProgress: boolean) {
  if (entry.kind === "tool") return <ToolLine key={entry.id} item={entry} inProgress={inProgress} />;
  if (entry.kind === "edit") return <EditStep key={entry.id} item={entry} inProgress={inProgress} />;
  if (entry.kind === "delete") return <DeleteStep key={entry.id} item={entry} inProgress={inProgress} />;
  if (entry.kind === "permission") return <PermissionStep key={entry.id} item={entry} />;
  if (entry.kind === "thought") return <ThoughtStep key={entry.id} item={entry} inProgress={inProgress} />;
  return <CommandStep key={entry.id} item={entry} inProgress={inProgress} />;
}

const WorkGroup = memo(function WorkGroup({ entries, active }: { entries: WorkEntry[]; active: boolean }) {
  const [open, setOpen] = useState(false);
  const running = active || entries.some((x) => (x.kind === "thought" ? x.streaming : x.status === "running"));
  const collapsible = entries.length > VISIBLE_STEPS;
  const visible = open || !collapsible ? entries : entries.slice(-VISIBLE_STEPS);
  return (
    <div data-testid="assistant-work" data-status={running ? "running" : "done"} className="rounded-md border border-[#e7e7e7] bg-[#f7f7f7]">
      {collapsible ? (
        <button
          type="button"
          aria-expanded={open}
          className="flex w-full items-center gap-1.5 border-b border-[#e7e7e7] px-2 py-1 text-left text-[11px] text-[#6e6e6e] hover:text-[#404040]"
          onClick={() => setOpen((v) => !v)}
        >
          <span>{t("panel.work.steps", { count: entries.length })}</span>
          <ChevronRight size={12} className={cn("ml-auto shrink-0 transition-transform", open && "rotate-90")} aria-hidden />
        </button>
      ) : null}
      <div className="space-y-1 px-2 py-1.5">
        {visible.map((entry, index) => renderEntry(entry, active && index === visible.length - 1))}
      </div>
    </div>
  );
});

function ThoughtStep({ item, inProgress = false }: { item: Extract<ThreadItem, { kind: "thought" }>; inProgress?: boolean }) {
  const [open, setOpen] = useState(false);
  const spinning = item.streaming || inProgress;
  const preview = item.text.replace(/\s+/g, " ").trim();
  const heading = t(item.streaming ? "panel.thought.live" : "panel.thought");
  const label = preview ? `${heading}: ${preview}` : heading;
  return (
    <div data-testid="assistant-thought" data-status={spinning ? "running" : "done"} className="text-[11px] text-[#6e6e6e]">
      {preview ? (
        <button
          type="button"
          aria-expanded={open}
          className="flex w-full items-center gap-1.5 text-left hover:text-[#404040]"
          onClick={() => setOpen((v) => !v)}
        >
          {spinning ? (
            <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden />
          ) : (
            <Check size={12} className="shrink-0" aria-hidden />
          )}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          <ChevronRight size={12} className={cn("shrink-0 transition-transform", open && "rotate-90")} aria-hidden />
        </button>
      ) : (
        <div className="flex items-center gap-1.5">
          {spinning ? (
            <Loader2 size={12} className="shrink-0 animate-spin" aria-hidden />
          ) : (
            <Check size={12} className="shrink-0" aria-hidden />
          )}
          <span className="min-w-0 truncate">{label}</span>
        </div>
      )}
      {open && preview ? (
        <div className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words border-l border-[#e7e7e7] pl-2.5 text-[12px] leading-relaxed">
          {item.text}
        </div>
      ) : null}
    </div>
  );
}

function ThreadView({ blocks, active }: { blocks: ThreadBlock[]; active: boolean }) {
  const lastIndex = blocks.length - 1;
  return (
    <>
      {blocks.map((block, index) => {
        if (block.kind === "work") {
          return <WorkGroup key={block.id} entries={block.entries} active={active && index === lastIndex} />;
        }
        const item = block.item;
        switch (item.kind) {
          case "user":
            return (
              <div key={item.id} data-testid="assistant-user" className="flex justify-end">
                <p className="max-w-[90%] whitespace-pre-wrap break-words rounded-lg bg-[#ececec] px-2.5 py-1.5 text-[13px] text-[#2b2b2b]">
                  {item.text}
                </p>
              </div>
            );
          case "assistant":
            return (
              <div
                key={item.id}
                data-testid="assistant-message"
                className="break-words text-[13px] leading-relaxed text-[#2b2b2b]"
              >
                <Markdown text={item.text} />
              </div>
            );
          case "tool":
            return null;
          case "edit":
            return <EditCard key={item.id} item={item} />;
          case "delete":
            return <DeleteCard key={item.id} item={item} />;
          case "image":
            return <ImageCard key={item.id} item={item} />;
          case "command":
            return <CommandCard key={item.id} item={item} />;
          case "permission":
            return <PermissionCard key={item.id} item={item} />;
          case "thought":
            return null;
          case "notice":
            return (
              <p key={item.id} role="status" data-testid="assistant-notice-line" className="text-[12px] text-[#b54708]">
                {item.text}
              </p>
            );
        }
      })}
    </>
  );
}

const SUGGESTIONS = [
  { label: "panel.suggest.summarize", prompt: "panel.suggest.summarize.prompt" },
  { label: "panel.suggest.proofread", prompt: "panel.suggest.proofread.prompt" },
  { label: "panel.suggest.structure", prompt: "panel.suggest.structure.prompt" }
] as const;

const BADGE_CLASS = "rounded-md bg-[#ececec] shadow-[0_0_0_2px_#ececec] [box-decoration-break:clone]";

function renderSegment(segment: MentionSegment, index: number) {
  return (
    <span key={index} className={segment.mention ? BADGE_CLASS : undefined}>
      {segment.text}
    </span>
  );
}

function MentionMark({ text, query }: { text: string; query: string }) {
  if (!query) return text;
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-transparent font-semibold text-[#2563eb]">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

function MentionMenu({
  query,
  choices,
  active,
  onHover,
  onPick
}: {
  query: string;
  choices: { rel: string; title: string }[];
  active: number;
  onHover: (index: number) => void;
  onPick: (rel: string) => void;
}) {
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [active, choices]);

  return (
    <div
      id="assistant-mentions"
      data-testid="assistant-mentions"
      className="absolute bottom-full left-2 right-2 z-20 mb-2 overflow-hidden rounded-xl border border-[#e7e7e7] bg-white shadow-[0_12px_32px_rgba(16,24,40,0.12)]"
    >
      <div className="flex items-center gap-2 border-b border-[#e7e7e7] px-3 py-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#ececec] text-[12px] font-semibold text-[#2563eb]">@</span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#404040]">{t("panel.mention.list")}</span>
        {query ? (
          <span className="max-w-[40%] truncate rounded-md bg-[#f2f2f2] px-1.5 py-0.5 font-mono text-[11px] text-[#5c5c5c]">
            {query}
          </span>
        ) : null}
      </div>
      {choices.length === 0 ? (
        <p className="px-3 py-3 text-[12px] leading-5 text-[#6e6e6e]">
          {query ? t("panel.mention.empty", { query }) : t("panel.mention.empty.all")}
        </p>
      ) : (
        <ul role="listbox" aria-label={t("panel.mention.list")} className="max-h-64 overflow-auto p-1">
          {choices.map((file, index) => {
            const selected = index === active;
            return (
              <li key={file.rel}>
                <button
                  ref={selected ? activeRef : undefined}
                  id={`assistant-mention-${index}`}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  data-testid="assistant-mention"
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left",
                    selected ? "bg-[#ececec]" : "hover:bg-[#f5f5f5]"
                  )}
                  onMouseEnter={() => onHover(index)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    onPick(file.rel);
                  }}
                >
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                      selected ? "bg-white text-[#2563eb]" : "bg-[#f2f2f2] text-[#6e6e6e]"
                    )}
                  >
                    {isFolderMention(file.rel) ? <Folder size={14} aria-hidden /> : <FileText size={14} aria-hidden />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-[#2b2b2b]">
                      <MentionMark text={file.title} query={query} />
                    </span>
                    <span className="block truncate text-[11px] text-[#6e6e6e]">
                      <MentionMark text={file.rel} query={query} />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="border-t border-[#e7e7e7] px-3 py-1.5 text-[11px] text-[#9a9a9a]">{t("panel.mention.hint")}</div>
    </div>
  );
}

function SlashMenu({
  query,
  choices,
  active,
  onHover,
  onPick
}: {
  query: string;
  choices: SlashChoice[];
  active: number;
  onHover: (index: number) => void;
  onPick: (choice: SlashChoice) => void;
}) {
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [active, choices]);

  return (
    <div
      id="assistant-slash"
      data-testid="assistant-slash"
      className="absolute bottom-full left-2 right-2 z-20 mb-2 overflow-hidden rounded-xl border border-[#e7e7e7] bg-white shadow-[0_12px_32px_rgba(16,24,40,0.12)]"
    >
      <div className="flex items-center gap-2 border-b border-[#e7e7e7] px-3 py-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#ececec] text-[12px] font-semibold text-[#2563eb]">/</span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#404040]">{t("panel.slash.list")}</span>
      </div>
      {choices.length === 0 ? (
        <p className="px-3 py-3 text-[12px] leading-5 text-[#6e6e6e]">{t("panel.slash.empty", { query })}</p>
      ) : (
      <ul role="listbox" aria-label={t("panel.slash.list")} className="max-h-64 overflow-auto p-1">
        {choices.map((choice, index) => {
          const selected = index === active;
          return (
            <li key={choice.id}>
              <button
                ref={selected ? activeRef : undefined}
                id={`assistant-slash-${index}`}
                type="button"
                role="option"
                aria-selected={selected}
                data-testid="assistant-slash-item"
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left",
                  selected ? "bg-[#ececec]" : "hover:bg-[#f5f5f5]"
                )}
                onMouseEnter={() => onHover(index)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  onPick(choice);
                }}
              >
                <span className="min-w-0 flex-1">
                  {choice.kind === "new-skill" || choice.kind === "new-rule" ? (
                    <>
                      <span className="flex items-center gap-1 truncate text-[13px] text-[#2563eb]">
                        <Plus size={13} aria-hidden />
                        {choice.kind === "new-skill" ? t("panel.slash.new.skill") : t("panel.slash.new.rule")}
                      </span>
                      <span className="block truncate text-[11px] text-[#6e6e6e]">
                        {choice.kind === "new-skill" ? t("panel.slash.new.skill.hint") : t("panel.slash.new.rule.hint")}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="block truncate text-[13px] text-[#2b2b2b]">
                        {choice.name}
                        <span className="ml-1.5 text-[11px] text-[#6e6e6e]">
                          {choice.kind === "skill" ? t("panel.slash.skill") : t("panel.slash.rule")}
                        </span>
                      </span>
                      <span className="block truncate text-[11px] text-[#6e6e6e]">{choice.description}</span>
                    </>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      )}
      <div className="border-t border-[#e7e7e7] px-3 py-1.5 text-[11px] text-[#9a9a9a]">{t("panel.slash.hint")}</div>
    </div>
  );
}

const SHELL_CHOICES: ShellMode[] = ["off", "manual", "ai", "always"];

function ShellModeControl() {
  const mode = useAssistant((s) => shellModeOf(s));
  const setShellMode = useAssistant((s) => s.setShellMode);
  const refreshShell = useAssistant((s) => s.refreshShell);
  const noShell = useAssistant((s) => s.shellAvailability != null && !s.shellAvailability.bash && !s.shellAvailability.powershell);
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<ShellMode | null>(null);
  if (!getHost().assistant?.shell) return null;
  const choose = (next: ShellMode) => {
    if (next === "ai" || next === "always") setAsking(next);
    else {
      setAsking(null);
      setShellMode(next);
      setOpen(false);
    }
  };
  return (
    <div className="relative">
      <button
        type="button"
        data-testid="assistant-shell-badge"
        data-mode={mode}
        aria-expanded={open}
        aria-label={t(mode === "off" ? "panel.shell.badge.title" : `panel.shell.badge.${mode}`)}
        title={t(mode === "off" ? "panel.shell.badge.title" : `panel.shell.badge.${mode}`)}
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
          mode === "off" ? "text-[#6e6e6e] hover:bg-[#f2f2f2]" : mode === "manual" ? "bg-[#f2f2f2] text-[#404040]" : "bg-[#fffaeb] text-[#b54708]"
        )}
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void refreshShell();
        }}
      >
        <Terminal size={13} aria-hidden />
      </button>
      {open ? (
        <div
          role="menu"
          data-testid="assistant-shell-menu"
          className="absolute bottom-9 left-0 z-20 w-56 space-y-1 rounded-lg border border-[#e7e7e7] bg-white p-1.5 shadow-lg"
        >
          {SHELL_CHOICES.map((choice) => (
            <button
              key={choice}
              type="button"
              role="menuitemradio"
              aria-checked={mode === choice}
              data-testid={`assistant-shell-pick-${choice}`}
              disabled={choice !== "off" && noShell}
              className={cn(
                "block w-full rounded-md px-2 py-1 text-left text-[12px] text-[#404040] hover:bg-[#f2f2f2] disabled:opacity-40",
                mode === choice && "bg-[#f2f2f2] font-medium"
              )}
              onClick={() => choose(choice)}
            >
              {t(`settings.shell.${choice}`)}
            </button>
          ))}
          {asking ? (
            <div className="space-y-1.5 rounded-md border border-[#fedf89] bg-[#fffaeb] p-2" data-testid="assistant-shell-warning">
              <p className="text-[11px] leading-snug text-[#93370d]">{t("settings.shell.warn.body")}</p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  className="rounded-md bg-[#2b2b2b] px-2 py-1 text-[11px] font-medium text-white"
                  data-testid="assistant-shell-confirm"
                  onClick={() => {
                    setShellMode(asking);
                    setAsking(null);
                    setOpen(false);
                  }}
                >
                  {t("settings.shell.warn.confirm")}
                </button>
                <button type="button" className="rounded-md px-2 py-1 text-[11px] text-[#404040]" onClick={() => setAsking(null)}>
                  {t("settings.shell.warn.cancel")}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function EditApprovalControl() {
  const mode = useAssistant((s) => s.settings.editApproval);
  const updateSettings = useAssistant((s) => s.updateSettings);
  const auto = mode === "auto";
  return (
    <button
      type="button"
      data-testid="assistant-edits-badge"
      data-mode={mode}
      aria-pressed={auto}
      aria-label={t(auto ? "panel.edits.auto" : "panel.edits.manual")}
      title={t(auto ? "panel.edits.auto" : "panel.edits.manual")}
      className={cn(
        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
        auto ? "bg-[#ecfdf3] text-[#027a48]" : "text-[#6e6e6e] hover:bg-[#f2f2f2]"
      )}
      onClick={() => updateSettings({ editApproval: auto ? "manual" : "auto" })}
    >
      <FilePenLine size={13} aria-hidden />
    </button>
  );
}

function Composer({ disabled, reason }: { disabled: boolean; reason?: string }) {
  const text = useAssistant((s) => s.composerText);
  const setText = useAssistant((s) => s.setComposerText);
  const running = useAssistant((s) => s.running);
  const send = useAssistant((s) => s.send);
  const stop = useAssistant((s) => s.stop);
  const queue = useAssistant((s) => s.queue);
  const enqueue = useAssistant((s) => s.enqueue);
  const unqueue = useAssistant((s) => s.unqueue);
  const steer = useAssistant((s) => s.steer);
  const webSearch = useAssistant((s) => s.settings.webSearch);
  const provider = useAssistant((s) => activeProviderOf(s));
  const updateSettings = useAssistant((s) => s.updateSettings);
  const path = useApp((s) => s.path);
  const root = useApp((s) => s.workspace?.root ?? null);
  const workspace = useApp((s) => s.workspace);
  // Instruction files that apply to the open file (AGENTS.md and the like).
  const instructions = useMemo(() => (workspace?.root ? instructionPaths() : []), [workspace, path]);
  const fileName = path ? ((root ? relativeWorkspacePath(path, root) : null) ?? path.split(/[/\\]/).pop()) : null;

  // Suggestions fill the box and move focus here.
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [cursor, setCursor] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionClosed, setMentionClosed] = useState(false);
  useEffect(() => {
    if (text && document.activeElement !== inputRef.current && !running) inputRef.current?.focus();
  }, [text, running]);

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const knownFiles = useMemo(() => (workspace ? mentionFiles().map((f) => f.rel) : []), [workspace]);

  const mention = activeMention(text, cursor);
  const mentionOpen = Boolean(mention) && !mentionClosed;
  const mentionChoices = useMemo(
    () => (mentionOpen && mention && workspace ? filterMentionFiles(mentionFiles(), mention.query) : []),
    [mentionOpen, mention, workspace]
  );
  useEffect(() => {
    setMentionIndex(0);
    setMentionClosed(false);
  }, [mention?.start, mention?.query]);

  // `/` at the start of the message picks a skill or rule from .agents.
  const [caps, setCaps] = useState<Capabilities>(EMPTY_CAPABILITIES);
  const [capsReady, setCapsReady] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashClosed, setSlashClosed] = useState(false);
  const slash = activeSlash(text, cursor);
  const slashWanted = Boolean(slash) && !slashClosed;
  const startsWithSlash = text.startsWith("/");
  useEffect(() => {
    if (!startsWithSlash || !workspace) return;
    setCapsReady(false);
    let live = true;
    void loadCapabilities().then((next) => {
      if (!live) return;
      setCaps(next);
      setCapsReady(true);
    });
    return () => {
      live = false;
    };
  }, [startsWithSlash, workspace]);
  const slashList = useMemo(
    () => (slashWanted && slash && capsReady ? slashChoices(caps, slash.query) : []),
    [slashWanted, slash?.query, caps, capsReady]
  );
  const slashBadge = useMemo(() => slashBadgeLength(text, caps), [text, caps]);
  const segments = useMemo(
    () =>
      slashBadge > 0
        ? [{ text: text.slice(0, slashBadge), mention: true }, ...splitMentions(text.slice(slashBadge), knownFiles)]
        : splitMentions(text, knownFiles),
    [text, knownFiles, slashBadge]
  );
  const hasBadges = segments.some((s) => s.mention);
  const slashOpen =
    !mentionOpen && slashWanted && Boolean(workspace) && (slashList.length > 0 || (capsReady && (slash?.query.length ?? 0) > 0));
  useEffect(() => {
    setSlashIndex(0);
    setSlashClosed(false);
  }, [slash?.query, slash === null]);

  const applySlash = (choice: SlashChoice) => {
    if (!slash) return;
    const after = text.slice(slash.end).replace(/^ /, "");
    // A new skill or rule is written by the assistant: the box gets the start of the request to finish.
    const start =
      choice.kind === "new-skill"
        ? t("panel.slash.new.skill.prompt")
        : choice.kind === "new-rule"
          ? t("panel.slash.new.rule.prompt")
          : choice.kind === "rule" && caps.skills.some((skill) => skill.name === choice.name)
            ? `/${choice.id} `
            : `/${choice.name} `;
    const next = `${start}${after}`;
    const caret = start.length;
    setText(next);
    setCursor(caret);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret, caret);
    });
  };

  const applyMention = (rel: string) => {
    if (!mention) return;
    // Replace the whole token, also the part after the caret, so no leftover text stays behind.
    const after = text.slice(mention.end).replace(/^ /, "");
    const next = `${text.slice(0, mention.start)}@${rel} ${after}`;
    const caret = mention.start + rel.length + 2;
    setText(next);
    setCursor(caret);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret, caret);
    });
  };

  const submit = () => {
    if (disabled || !text.trim()) return;
    const value = text;
    setText("");
    setCursor(0);
    if (running) enqueue(value);
    else void send(value);
  };

  // The box grows with the text up to about eight lines, then scrolls. It is measured again
  // when its width changes: while the panel opens or closes the box is briefly narrow, and
  // text (or the placeholder) wraps into many lines that would otherwise stay as its height.
  const fitHeight = () => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  };
  useLayoutEffect(fitHeight, [text, disabled]);
  useEffect(() => {
    const el = inputRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fitHeight();
    });
    observer.observe(el);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canSend = !disabled && text.trim().length > 0;

  return (
    <div className="shrink-0 border-t border-[#e7e7e7] bg-[#f5f5f5] p-2">
      <div
        className={cn(
          "rounded-xl border bg-white shadow-sm transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20",
          disabled ? "border-[#e7e7e7] bg-[#f7f7f7]" : "border-[#dedede]"
        )}
      >
        {queue.length > 0 ? (
          <ul aria-label={t("panel.queue.list")} data-testid="assistant-queue" className="space-y-1 border-b border-[#ebebeb] p-1.5">
            {queue.map((q) => (
              <li key={q.id} data-testid="assistant-queued" className="flex items-center gap-1.5 rounded-md bg-[#f2f2f2] py-1 pl-2 pr-1 text-[12px] text-[#404040]">
                <span className="min-w-0 flex-1 truncate">{q.text}</span>
                <button
                  type="button"
                  data-testid="assistant-steer"
                  aria-label={t("panel.queue.steer")}
                  title={t("panel.queue.steer")}
                  className="rounded p-1 text-[#6e6e6e] hover:bg-white hover:text-accent"
                  onClick={() => steer(q.id)}
                >
                  <CornerDownRight size={13} aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label={t("panel.queue.remove")}
                  title={t("panel.queue.remove")}
                  className="rounded p-1 text-[#6e6e6e] hover:bg-white hover:text-[#2b2b2b]"
                  onClick={() => unqueue(q.id)}
                >
                  <X size={13} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {fileName || instructions.length > 0 ? (
          <div className="flex items-center gap-1.5 px-2.5 pt-2">
            {fileName ? (
              <span
                className="flex min-w-0 items-center gap-1 rounded-md bg-[#f2f2f2] px-1.5 py-0.5 text-[11px] text-[#5c5c5c]"
                data-testid="assistant-context"
              >
                <FileText size={12} className="shrink-0" aria-hidden />
                <span className="truncate">{t("panel.context.file", { name: fileName })}</span>
              </span>
            ) : null}
            {instructions.length > 0 ? (
              <span
                data-testid="assistant-instructions"
                className="flex min-w-0 shrink-0 items-center gap-1 truncate rounded-md bg-[#f2f2f2] px-1.5 py-0.5 text-[11px] text-[#5c5c5c]"
                title={t("panel.instructions.title", { paths: instructions.join(", ") })}
              >
                <ScrollText size={12} className="shrink-0" aria-hidden />
                <span className="truncate">
                  {t("panel.instructions", { names: instructions.map((p) => p.split("/").pop()).join(", ") })}
                </span>
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="relative">
          {slashOpen ? (
            <SlashMenu query={slash?.query ?? ""} choices={slashList} active={slashIndex} onHover={setSlashIndex} onPick={applySlash} />
          ) : null}
          {mentionOpen && mention ? (
            <MentionMenu
              query={mention.query}
              choices={mentionChoices}
              active={mentionIndex}
              onHover={setMentionIndex}
              onPick={applyMention}
            />
          ) : null}
          {hasBadges ? (
            <div
              ref={backdropRef}
              aria-hidden
              data-testid="assistant-input-badges"
              className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words px-3 py-2.5 text-[13px] leading-5 text-transparent chrome-mobile:text-[16px]"
            >
              {segments.map(renderSegment)}
              {/* A trailing newline would otherwise collapse and shift the badges. */}
              {"\u200b"}
            </div>
          ) : null}
          <textarea
            ref={inputRef}
            data-testid="assistant-input"
            data-focus-ring="none"
            aria-label={t("panel.input.placeholder")}
            aria-expanded={mentionOpen || slashOpen}
            aria-controls={slashOpen ? "assistant-slash" : mentionOpen ? "assistant-mentions" : undefined}
            aria-activedescendant={
              slashOpen && slashList[slashIndex]
                ? `assistant-slash-${slashIndex}`
                : mentionOpen && mentionChoices[mentionIndex]
                  ? `assistant-mention-${mentionIndex}`
                  : undefined
            }
            title={t("panel.input.hint")}
            rows={1}
            disabled={disabled}
            placeholder={disabled && reason ? reason : t("panel.input.placeholder")}
            className="relative block max-h-[168px] min-h-[2.75rem] w-full resize-none bg-transparent outline-none focus:outline-none focus-visible:outline-none px-3 py-2.5 text-[13px] leading-5 text-[#2b2b2b] placeholder:text-[#9a9a9a] focus:outline-none disabled:cursor-not-allowed chrome-mobile:text-[16px]"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setCursor(e.target.selectionStart ?? e.target.value.length);
            }}
            onSelect={(e) => setCursor(e.currentTarget.selectionStart ?? 0)}
            onScroll={(e) => {
              if (backdropRef.current) backdropRef.current.scrollTop = e.currentTarget.scrollTop;
            }}
            onKeyDown={(e) => {
              // While an input method composes text, Enter and Tab belong to it.
              if (e.nativeEvent.isComposing) return;
              if (slashOpen) {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setSlashClosed(true);
                  return;
                }
                if (slashList.length > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                  e.preventDefault();
                  setSlashIndex((index) =>
                    e.key === "ArrowDown"
                      ? (index + 1) % slashList.length
                      : (index - 1 + slashList.length) % slashList.length
                  );
                  return;
                }
                if (slashList.length > 0 && (e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
                  e.preventDefault();
                  const choice = slashList[slashIndex] ?? slashList[0];
                  if (choice) applySlash(choice);
                  return;
                }
              }
              if (e.key === "Escape" && mentionOpen) {
                e.preventDefault();
                setMentionClosed(true);
                return;
              }
              if (mentionOpen && mentionChoices.length > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                e.preventDefault();
                setMentionIndex((index) =>
                  e.key === "ArrowDown"
                    ? (index + 1) % mentionChoices.length
                    : (index - 1 + mentionChoices.length) % mentionChoices.length
                );
                return;
              }
              if (mentionOpen && mentionChoices.length > 0 && (e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
                e.preventDefault();
                const choice = mentionChoices[mentionIndex] ?? mentionChoices[0];
                if (choice) applyMention(choice.rel);
                return;
              }
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
        </div>
        <div className="flex items-center gap-1.5 px-2 pb-2">
          <button
            type="button"
            data-testid="assistant-mention-trigger"
            aria-label={t("panel.mention.add")}
            title={t("panel.mention.add")}
            disabled={disabled || !workspace}
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
              mentionOpen ? "bg-[#ececec] text-[#2563eb]" : "text-[#6e6e6e] hover:bg-[#f2f2f2]"
            )}
            onClick={() => {
              const el = inputRef.current;
              const at = el?.selectionStart ?? text.length;
              const prefix = at > 0 && !/\s/.test(text[at - 1] ?? "") ? " @" : "@";
              const next = `${text.slice(0, at)}${prefix}${text.slice(at)}`;
              const caret = at + prefix.length;
              setText(next);
              setCursor(caret);
              requestAnimationFrame(() => {
                el?.focus();
                el?.setSelectionRange(caret, caret);
              });
            }}
          >
            @
          </button>
          {provider === "openrouter" ? (
            <>
              <button
                type="button"
                data-testid="assistant-web-toggle"
                aria-pressed={webSearch}
                aria-label={t(webSearch ? "panel.web.on" : "panel.web.off")}
                title={t(webSearch ? "panel.web.badge" : "panel.web.off")}
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors",
                  webSearch ? "bg-[#eef2ff] text-[#3538cd]" : "text-[#6e6e6e] hover:bg-[#f2f2f2]"
                )}
                onClick={() => updateSettings({ webSearch: !webSearch })}
              >
                <Globe size={13} aria-hidden />
              </button>
              <EditApprovalControl />
              {root ? <ShellModeControl /> : null}
              <ModelMenu disabled={running} />
            </>
          ) : (
            <>
              <EditApprovalControl />
              <AcpAgentMenu disabled={running} />
            </>
          )}
          <span className="flex-1" />
          {running && canSend ? (
            <button
              type="button"
              data-testid="assistant-enqueue"
              aria-label={t("panel.queue")}
              title={t("panel.queue")}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-white hover:opacity-90"
              onClick={submit}
            >
              <ArrowUp size={16} />
            </button>
          ) : null}
          {running ? (
            <button
              type="button"
              data-testid="assistant-stop"
              aria-label={t("panel.stop")}
              title={t("panel.stop")}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2b2b2b] text-white hover:opacity-85"
              onClick={() => stop()}
            >
              <Square size={11} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="assistant-send"
              aria-label={t("panel.send")}
              title={t("panel.send")}
              disabled={!canSend}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-opacity hover:opacity-90 disabled:bg-[#dedede]"
              onClick={submit}
            >
              <ArrowUp size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function AssistantPanel({ className, onClose }: { className?: string; onClose?: () => void }) {
  const s = useAssistant();
  const scroller = useRef<HTMLDivElement | null>(null);
  const hasKey = s.key?.hasKey ?? false;
  const acpApi = getHost().assistant?.acp;
  const hasAcp = Boolean(acpApi);
  const provider = activeProviderOf(s);
  const isAcp = provider === "acp";
  const configured = isAcp ? isAcpReady(s) : hasKey;
  const ready = configured && s.settings.noticeAccepted;
  const acpLabel = acpAgentLabel(s.settings.acpPreset);
  const acpAuthMethods = isAcp ? s.acpAuthRequiredByPreset[s.settings.acpPreset] : undefined;
  const showAcpAuthBanner = Boolean(isAcp && acpAuthMethods && acpApi?.authenticate);
  const [authCodeDraft, setAuthCodeDraft] = useState("");
  const installedAcpAgents = useMemo(() => (s.acpAgents ?? []).filter((agent) => agent.available), [s.acpAgents]);

  // After a dev hot reload the store is recreated empty: reload what is saved.
  useEffect(() => {
    if (s.key === null) void useAssistant.getState().init();
  }, [s.key]);
  // Ensure desktop scans for installed local agents when the setup card is shown.
  useEffect(() => {
    if (hasAcp && !configured && s.acpAgents === null && !s.acpScanning) {
      void useAssistant.getState().refreshAcpAgents();
    }
  }, [hasAcp, configured, s.acpAgents, s.acpScanning]);

  // Follow the end while the answer streams, unless the user scrolled away.
  const [attached, setAttached] = useState(true);
  const attachedRef = useRef(true);
  const toBottom = useCallback(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    attachedRef.current = atEnd;
    setAttached(atEnd);
  };
  const webSearchOn = s.settings.webSearch;
  const waitingForUser = s.thread.some(
    (i) =>
      (i.kind === "edit" || i.kind === "command" || i.kind === "delete" || i.kind === "image" || i.kind === "permission") &&
      i.status === "pending"
  );
  const blocks = useMemo(() => groupThread(s.thread), [s.thread]);
  const active = s.running && !waitingForUser;
  const lastBlock = blocks.at(-1);
  const showStandaloneThinking = active && lastBlock?.kind !== "work" && lastBlock?.item.kind !== "assistant";
  const lastUser = [...s.thread].reverse().find((i) => i.kind === "user")?.id;
  useEffect(() => {
    attachedRef.current = true;
    setAttached(true);
    toBottom();
  }, [lastUser, toBottom]);
  useEffect(() => {
    if (attachedRef.current) toBottom();
  }, [s.thread, s.running, toBottom]);

  const close = () => (onClose ? onClose() : useApp.setState({ rightOpen: false }));

  return (
    <aside
      data-testid="assistant-panel"
      aria-label={t("panel.title")}
      className={cn("md-ui-scale flex h-full w-full min-w-0 flex-col border-l border-[#e7e7e7] bg-[#f6f6f6] text-[13px]", className)}
    >
      {s.view === "settings" ? (
        <AssistantSettings />
      ) : s.view === "history" ? (
        <AssistantHistory />
      ) : (
        <>
          <div className="flex shrink-0 items-center gap-1 border-b border-[#e7e7e7] px-3 py-2">
            <h2 className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-[#6e6e6e]">{t("panel.title")}</h2>
            {isAcp ? (
              <button
                type="button"
                data-testid="assistant-acp-badge"
                title={t("panel.acp.menu.manage")}
                className="inline-flex max-w-[11rem] items-center gap-1.5 rounded-full bg-[#f2f2f2] py-0.5 pl-1 pr-2 text-[10px] font-medium text-[#404040] hover:bg-[#e7e7e7]"
                onClick={() => s.setView("settings")}
              >
                <AgentIcon id={s.settings.acpPreset} size="xs" />
                <span className="truncate">{acpLabel}</span>
              </button>
            ) : hasKey ? (
              <span className="text-[11px] text-[#6e6e6e]" data-testid="assistant-cost">
                {s.costUnknown && s.sessionCostUsd === 0 ? t("panel.cost.unknown") : t("panel.cost.session", { cost: formatUsd(s.sessionCostUsd) })}
              </span>
            ) : null}
            <button
              type="button"
              aria-label={t("panel.newChat")}
              title={t("panel.newChat")}
              data-testid="assistant-new-chat"
              className={iconButton}
              disabled={s.thread.length === 0}
              onClick={() => s.newChat()}
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              aria-label={t("panel.history")}
              title={t("panel.history")}
              data-testid="assistant-open-history"
              className={iconButton}
              onClick={() => s.setView("history")}
            >
              <History size={16} />
            </button>
            <button
              type="button"
              aria-label={t("panel.settings")}
              title={t("panel.settings")}
              data-testid="assistant-open-settings"
              className={iconButton}
              onClick={() => s.setView("settings")}
            >
              <Settings size={16} />
            </button>
            <button
              type="button"
              aria-label={t("panel.close")}
              title={t("panel.close")}
              data-testid="assistant-close"
              className={iconButton}
              onClick={close}
            >
              <X size={16} />
            </button>
          </div>

          <div
            ref={scroller}
            onScroll={onScroll}
            role="log"
            aria-live="polite"
            aria-label={t("panel.title")}
            className="min-h-0 flex-1 space-y-2.5 overflow-auto p-3"
          >
            {!configured ? (
              hasAcp && !isAcp ? (
                <div
                  className="space-y-3 rounded-xl border border-[#e7e7e7] bg-white p-3 shadow-sm"
                  data-testid="assistant-nokey"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      {installedAcpAgents.length > 0 ? <AgentIcon id="openrouter" size="sm" className="mt-0.5 shrink-0" /> : null}
                      <div className="min-w-0 space-y-0.5">
                        <h3 className="text-[13px] font-semibold text-[#2b2b2b]">
                          {t(installedAcpAgents.length > 0 ? "panel.nokey.title" : "panel.setup.title")}
                        </h3>
                        <p className="text-[11px] leading-snug text-[#6e6e6e]">
                          {t(installedAcpAgents.length > 0 ? "panel.nokey.body" : "panel.setup.body")}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={t("settings.acp.rescan")}
                      title={t("settings.acp.rescan")}
                      data-testid="assistant-setup-rescan"
                      className="shrink-0 rounded-md p-1 text-[#6e6e6e] hover:bg-[#f2f2f2] hover:text-[#2b2b2b]"
                      onClick={() => void s.refreshAcpAgents()}
                    >
                      <RefreshCw size={13} className={s.acpScanning ? "animate-spin" : undefined} aria-hidden />
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="assistant-nokey-open"
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-[12px] font-medium text-white transition-opacity hover:opacity-90"
                    onClick={() => {
                      s.setAcpOpenAddForm(installedAcpAgents.length === 0);
                      s.setView("settings");
                    }}
                  >
                    {installedAcpAgents.length === 0 ? <Plus size={14} aria-hidden /> : <Settings size={14} aria-hidden />}
                    <span>{t(installedAcpAgents.length > 0 ? "panel.nokey.open" : "settings.acp.addAgent")}</span>
                  </button>

                  {s.acpScanning && s.acpAgents === null ? (
                    <div className="flex items-center gap-1.5 text-[11px] text-[#6e6e6e]">
                      <Loader2 size={12} className="animate-spin" aria-hidden />
                      <span>{t("settings.acp.scanning")}</span>
                    </div>
                  ) : installedAcpAgents.length > 0 ? (
                    <div className="space-y-1 border-t border-[#f0f0f0] pt-2">
                      {installedAcpAgents.map((agent) => (
                        <button
                          key={agent.preset}
                          type="button"
                          data-testid={`assistant-setup-agent-${agent.preset}`}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#e7e7e7] bg-[#f7f7f7] px-2.5 py-2 text-left transition-colors hover:border-accent hover:bg-[#eef2ff]"
                          onClick={() => s.selectAgent(agent.preset)}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <AgentIcon id={agent.preset} size="sm" />
                            <span className="truncate text-[12px] font-medium text-[#2b2b2b]">{agent.label}</span>
                          </span>
                          <span className="shrink-0 rounded bg-[#ecfdf3] px-1.5 py-0.5 text-[10px] font-medium text-[#027a48]">
                            {agent.installedByMdword && agent.installedVersion
                              ? t("settings.acp.managed", { version: agent.installedVersion })
                              : t(agent.viaNpx ? "settings.acp.viaNpx" : "settings.acp.available")}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-2 rounded-lg border border-[#e7e7e7] bg-[#f7f7f7] p-3" data-testid="assistant-nokey">
                  <h3 className="text-[13px] font-semibold text-[#2b2b2b]">{t("panel.nokey.title")}</h3>
                  <p className="text-[12px] leading-snug text-[#6e6e6e]">{t("panel.nokey.body")}</p>
                  <button
                    type="button"
                    className="rounded-md bg-accent px-2.5 py-1.5 text-[12px] font-medium text-white"
                    data-testid="assistant-nokey-open"
                    onClick={() => s.setView("settings")}
                  >
                    {t("panel.nokey.open")}
                  </button>
                </div>
              )
            ) : !s.settings.noticeAccepted ? (
              <div className="space-y-2 rounded-lg border border-[#fedf89] bg-[#fffaeb] p-3">
                <p className="text-[12px] leading-snug text-[#7a2e0e]">{t(isAcp ? "settings.acp.notice.body" : "settings.notice.body")}</p>
                <button
                  type="button"
                  data-testid="assistant-notice-accept-chat"
                  className="rounded-md bg-accent px-2.5 py-1.5 text-[12px] font-medium text-white"
                  onClick={() => s.updateSettings({ noticeAccepted: true })}
                >
                  {t("settings.notice.accept")}
                </button>
              </div>
            ) : s.thread.length === 0 ? (
              <div className="space-y-1 pt-6 text-center">
                <Sparkles size={20} className="mx-auto text-[#9a9a9a]" aria-hidden />
                <h3 className="text-[13px] font-semibold text-[#404040]">{t("panel.empty.title")}</h3>
                <p className="text-[12px] leading-snug text-[#6e6e6e]">{t("panel.empty.body")}</p>
                <div className="flex flex-col items-stretch gap-1.5 pt-3" data-testid="assistant-suggestions">
                  {SUGGESTIONS.map((x) => (
                    <button
                      key={x.label}
                      type="button"
                      className="rounded-md border border-[#e7e7e7] px-2.5 py-1.5 text-left text-[12px] text-[#404040] hover:bg-[#f2f2f2]"
                      onClick={() => s.setComposerText(t(x.prompt))}
                    >
                      {t(x.label)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <ThreadView blocks={blocks} active={active} />
            {showStandaloneThinking ? (
              <div data-testid="assistant-thinking" className="flex items-center gap-1.5 text-[11px] text-[#6e6e6e]" role="status">
                <Loader2 size={12} className="animate-spin" aria-hidden />
                {t(webSearchOn ? "panel.thinking.web" : "panel.thinking")}…
              </div>
            ) : null}
          </div>

          {!attached ? (
            <div className="relative h-0">
              <button
                type="button"
                data-testid="assistant-jump-latest"
                aria-label={t("panel.jumpLatest")}
                title={t("panel.jumpLatest")}
                className="absolute -top-9 right-3 rounded-full border border-[#dedede] bg-white p-1.5 text-[#404040] shadow hover:bg-[#f2f2f2]"
                onClick={() => {
                  attachedRef.current = true;
                  setAttached(true);
                  toBottom();
                }}
              >
                <ArrowDown size={14} />
              </button>
            </div>
          ) : null}
          {showAcpAuthBanner ? (
            <div
              data-testid="assistant-acp-auth-banner"
              role="alert"
              className="mx-3 mb-2 space-y-2 rounded-lg border border-[#fedf89] bg-[#fffaeb] p-2.5"
            >
              <div className="space-y-0.5">
                <p className="text-[11px] font-semibold text-[#b54708]">
                  {t("settings.acp.authRequired", { agent: acpLabel })}
                </p>
                <p className="text-[10px] leading-snug text-[#5c5c5c]">
                  {t("settings.acp.authActionHint")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(acpAuthMethods && acpAuthMethods.length > 0
                  ? acpAuthMethods
                  : [{ id: s.settings.acpPreset, name: acpLabel, type: "agent" as const }]
                ).map((method) => (
                  <button
                    key={method.id}
                    type="button"
                    disabled={s.acpAuthenticating}
                    data-testid={`assistant-acp-banner-signin-${method.id}`}
                    className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                    onClick={() => void s.authenticateAcp(s.settings.acpPreset, method.id)}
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
              {s.acpAuthenticating && (s.settings.acpPreset === "grok" || s.settings.acpPreset === "claude") && acpApi?.submitAuthCode ? (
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
                    className="shrink-0 rounded-md bg-accent px-2 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {t("settings.acp.authCodeSubmit")}
                  </button>
                </form>
              ) : null}
              {s.acpAuthError ? (
                <p className="text-[10px] leading-snug text-[#b42318]">{s.acpAuthError}</p>
              ) : null}
            </div>
          ) : null}
          <Composer
            disabled={!ready}
            reason={
              !configured
                ? t(hasAcp ? "panel.setup.placeholder" : "panel.input.disabled")
                : undefined
            }
          />
        </>
      )}
    </aside>
  );
}
