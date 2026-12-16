"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink, FileDiff, Save, SaveAll } from "lucide-react";
import { countLineChanges, diffLines, type LineChange } from "@mdword/shared";
import { useApp } from "@/lib/store";
import { tabTitle } from "@/lib/documentTabs";

const CONTEXT_LINES = 2;

type DiffRow =
  | { kind: "line"; change: LineChange }
  | { kind: "gap"; hidden: number };

function buildCompactDiff(changes: LineChange[]): DiffRow[] {
  const keep = new Array<boolean>(changes.length).fill(false);
  for (let i = 0; i < changes.length; i++) {
    if (changes[i]!.kind !== "equal") {
      const start = Math.max(0, i - CONTEXT_LINES);
      const end = Math.min(changes.length - 1, i + CONTEXT_LINES);
      for (let j = start; j <= end; j++) keep[j] = true;
    }
  }
  const rows: DiffRow[] = [];
  let hidden = 0;
  for (let i = 0; i < changes.length; i++) {
    if (keep[i]) {
      if (hidden > 0) {
        rows.push({ kind: "gap", hidden });
        hidden = 0;
      }
      rows.push({ kind: "line", change: changes[i]! });
    } else {
      hidden += 1;
    }
  }
  if (hidden > 0) rows.push({ kind: "gap", hidden });
  return rows;
}

function sanitizeLine(text: string): string {
  return text.replace(/data:[a-z0-9.+/-]+;base64,[^\s)]+/gi, "data:;base64,[omitted]");
}

function relativeWorkspacePath(path: string, root?: string | null): string {
  const norm = path.replace(/\\/g, "/");
  if (!root) return norm;
  const prefix = root.replace(/\\/g, "/").replace(/\/$/, "");
  return norm.startsWith(`${prefix}/`) ? norm.slice(prefix.length + 1) : norm;
}

interface DirtyEntry {
  id: string;
  label: string;
  fullPath: string | null;
  before: string;
  after: string;
  isActive: boolean;
}

function FileDiffCard({
  entry,
  expanded,
  saving,
  onToggle,
  onOpen,
  onSave
}: {
  entry: DirtyEntry;
  expanded: boolean;
  saving: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onSave: () => void;
}) {
  const { rows, added, removed } = useMemo(() => {
    const changes = diffLines(entry.before, entry.after);
    const counts = countLineChanges(changes);
    return {
      rows: expanded ? buildCompactDiff(changes) : [],
      added: counts.added,
      removed: counts.removed
    };
  }, [entry.before, entry.after, expanded]);

  return (
    <section
      data-testid="changes-file-item"
      className="overflow-hidden rounded-md border border-[#e4e7ec] bg-white"
    >
      <div className="flex items-center gap-1 bg-[#f8fafc] px-1.5 py-1.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-1 text-left"
          title={entry.fullPath ?? entry.label}
        >
          {expanded ? (
            <ChevronDown size={13} className="shrink-0 text-[#667085]" aria-hidden />
          ) : (
            <ChevronRight size={13} className="shrink-0 text-[#667085]" aria-hidden />
          )}
          <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#1c1f24]">
            {entry.label}
          </span>
        </button>
        <span className="shrink-0 font-mono text-[10px] tabular-nums">
          {added > 0 ? <span className="text-[#05603a]">+{added}</span> : null}
          {added > 0 && removed > 0 ? " " : null}
          {removed > 0 ? <span className="text-[#912018]">-{removed}</span> : null}
        </span>
        <button
          type="button"
          title="Open tab"
          aria-label={`Open ${entry.label}`}
          data-testid="changes-open-file"
          onClick={onOpen}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#667085] hover:bg-[#e4e7ec] hover:text-[#1c1f24]"
        >
          <ExternalLink size={12} aria-hidden />
        </button>
        <button
          type="button"
          title="Save file"
          aria-label={`Save ${entry.label}`}
          data-testid="changes-save-file"
          disabled={saving}
          onClick={onSave}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#667085] hover:bg-[#e4e7ec] hover:text-[#1c1f24] disabled:opacity-40"
        >
          <Save size={12} aria-hidden />
        </button>
      </div>
      {expanded ? (
        <div
          data-testid="changes-file-diff"
          className="max-h-72 overflow-auto border-t border-[#e4e7ec] font-mono text-[11px] leading-relaxed"
        >
          {rows.length === 0 ? (
            <p className="px-2 py-1.5 font-sans text-[11px] text-[#667085]">No textual line differences.</p>
          ) : (
            rows.map((row, idx) => {
              if (row.kind === "gap") {
                return (
                  <div
                    key={`gap-${idx}`}
                    className="select-none bg-[#f8fafc] px-2 py-0.5 text-[10px] text-[#98a2b3]"
                  >
                    … {row.hidden} unchanged {row.hidden === 1 ? "line" : "lines"}
                  </div>
                );
              }
              const { kind, text } = row.change;
              const prefix = kind === "add" ? "+" : kind === "remove" ? "-" : " ";
              const tone =
                kind === "add"
                  ? "bg-[#ecfdf3] text-[#05603a]"
                  : kind === "remove"
                    ? "bg-[#fef3f2] text-[#912018]"
                    : "text-[#475467]";
              return (
                <div key={`line-${idx}`} className={`flex whitespace-pre-wrap break-words px-1.5 ${tone}`}>
                  <span className="w-3 shrink-0 select-none opacity-70">{prefix}</span>
                  <span className="min-w-0 flex-1">{sanitizeLine(text) || "\u00a0"}</span>
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </section>
  );
}

export function ChangesPanel() {
  const tabs = useApp((s) => s.tabs);
  const activeTabId = useApp((s) => s.activeTabId);
  const activeSource = useApp((s) => s.model.source);
  const activeDirty = useApp((s) => s.dirty);
  const activeSaved = useApp((s) => s.lastSavedContent);
  const activeModel = useApp((s) => s.model);
  const activePath = useApp((s) => s.path);
  const workspaceRoot = useApp((s) => s.workspace?.root);
  const busy = useApp((s) => s.busy);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const dirtyEntries = useMemo<DirtyEntry[]>(() => {
    const out: DirtyEntry[] = [];
    for (const tab of tabs) {
      const isActive = tab.id === activeTabId;
      const dirty = isActive ? activeDirty : tab.dirty;
      if (!dirty) continue;
      const path = isActive ? activePath : tab.path;
      const model = isActive ? activeModel : tab.model;
      const before = isActive ? activeSaved : tab.lastSavedContent;
      const after = isActive ? activeSource : tab.model.source;
      const label = path ? relativeWorkspacePath(path, workspaceRoot) : tabTitle({ model, path });
      out.push({ id: tab.id, label, fullPath: path, before, after, isActive });
    }
    return out;
  }, [tabs, activeTabId, activeDirty, activePath, activeModel, activeSaved, activeSource, workspaceRoot]);

  const saving = busy?.kind === "save";

  if (dirtyEntries.length === 0) {
    return (
      <div
        data-testid="changes-empty"
        className="flex h-full min-h-40 flex-col items-center justify-center gap-2 px-4 text-center"
      >
        <FileDiff size={22} className="text-[#98a2b3]" aria-hidden />
        <p className="text-[12px] leading-5 text-[#667085]">
          No unsaved changes. Edits across open project files appear here for review and bulk saving.
        </p>
      </div>
    );
  }

  return (
    <div data-testid="changes-panel" className="flex h-full min-h-0 flex-col gap-2">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-white pb-1">
        <span className="text-[12px] font-medium text-[#344054]">
          {dirtyEntries.length} modified {dirtyEntries.length === 1 ? "file" : "files"}
        </span>
        <button
          type="button"
          data-testid="changes-save-all"
          disabled={saving}
          onClick={() => void useApp.getState().saveAllDirty()}
          className="inline-flex h-7 items-center gap-1 rounded-md bg-accent px-2.5 text-[12px] font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          <SaveAll size={13} aria-hidden />
          Save all
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-auto">
        {dirtyEntries.map((entry) => {
          const isExpanded = collapsed[entry.id] === undefined ? true : !collapsed[entry.id];
          return (
            <FileDiffCard
              key={entry.id}
              entry={entry}
              expanded={isExpanded}
              saving={saving}
              onToggle={() =>
                setCollapsed((prev) => ({
                  ...prev,
                  [entry.id]: isExpanded
                }))
              }
              onOpen={() => useApp.getState().switchTab(entry.id)}
              onSave={() => void useApp.getState().saveTab(entry.id)}
            />
          );
        })}
      </div>
    </div>
  );
}
