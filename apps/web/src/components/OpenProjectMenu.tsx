"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Folder, FolderTree, X } from "lucide-react";
import { useApp } from "@/lib/store";
import { Spinner } from "./Spinner";
import { Tooltip } from "./Tooltip";

function projectName(projectPath: string): string {
  const last = projectPath.split("/").pop() ?? projectPath;
  return last.split("\\").pop() || projectPath;
}

export function OpenProjectMenu({
  disabled,
  busy,
  compact = false
}: {
  disabled: boolean;
  busy: boolean;
  compact?: boolean;
}) {
  const recentProjects = useApp((s) => s.recentProjects);
  const [open, setOpen] = useState(false);
  const [menuBox, setMenuBox] = useState({ top: 0, left: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <Tooltip label="Open project" shortcut="openProject">
      <button
        type="button"
        aria-label="Open project"
        aria-expanded={open}
        data-testid={compact ? "topbar-open-folder" : undefined}
        disabled={disabled || busy}
        className={
          compact
            ? "inline-flex h-7 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-[12px] font-medium text-[#404040] hover:bg-[#f2f2f2] disabled:cursor-not-allowed disabled:opacity-40"
            : "inline-flex h-8 items-center gap-1 rounded-md px-2 text-[13px] text-[#2b2b2b] hover:bg-[#eeeeee] disabled:cursor-not-allowed disabled:opacity-50"
        }
        onClick={() => {
          const box = rootRef.current?.getBoundingClientRect();
          if (box) setMenuBox({ top: box.bottom + 4, left: box.left });
          setOpen((value) => !value);
        }}
      >
        {busy ? <Spinner size={14} /> : <FolderTree size={compact ? 14 : 16} />}
        {compact ? null : "Open project"}
        <ChevronDown size={compact ? 12 : 14} />
      </button>
      </Tooltip>
      {open
        ? createPortal(
        <div
          ref={menuRef}
          role="menu"
          data-testid="open-project-menu"
          style={{ top: menuBox.top, left: menuBox.left }}
          className="md-ui-scale fixed z-50 min-w-56 max-w-80 rounded-md border border-[#e7e7e7] bg-white py-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            data-testid="open-new-project"
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-[#2b2b2b] hover:bg-[#f2f2f2]"
            onClick={() => {
              setOpen(false);
              void useApp.getState().openFolder();
            }}
          >
            <FolderTree size={14} /> Open new project
          </button>
          {recentProjects.length ? (
            <>
              <div className="mx-2 my-1 h-px bg-[#e7e7e7]" />
              <div className="px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-[#9a9a9a]">
                Recent
              </div>
            </>
          ) : null}
          {recentProjects.slice(0, 8).map((projectPath) => (
            <div
              key={projectPath}
              className="group flex w-full items-center hover:bg-[#f2f2f2]"
            >
              <button
                type="button"
                role="menuitem"
                data-testid="recent-project"
                title={projectPath}
                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-3 pr-1 text-left text-[13px] text-[#2b2b2b]"
                onClick={() => {
                  setOpen(false);
                  void useApp.getState().openRecentProject(projectPath);
                }}
              >
                <Folder size={14} className="shrink-0 text-[#6e6e6e]" />
                <span className="min-w-0 truncate">{projectName(projectPath)}</span>
              </button>
              <button
                type="button"
                aria-label={`Remove ${projectName(projectPath)} from recent projects`}
                data-testid="remove-recent-project"
                className="mr-1.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[#6e6e6e] opacity-0 transition-opacity hover:bg-[#e7e7e7] hover:text-[#2b2b2b] focus-visible:opacity-100 group-hover:opacity-100"
                onClick={(event) => {
                  event.stopPropagation();
                  void useApp.getState().removeRecentProject(projectPath);
                }}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>,
        document.body
      )
        : null}
    </div>
  );
}
