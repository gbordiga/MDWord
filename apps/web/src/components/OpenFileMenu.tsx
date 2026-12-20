"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, FileText, FolderOpen, X } from "lucide-react";
import { useApp } from "@/lib/store";
import { Spinner } from "./Spinner";
import { Tooltip } from "./Tooltip";

function fileName(filePath: string): string {
  const last = filePath.split("/").pop() ?? filePath;
  return last.split("\\").pop() || filePath;
}

export function OpenFileMenu({
  disabled,
  busy,
  compact = false
}: {
  disabled: boolean;
  busy: boolean;
  compact?: boolean;
}) {
  const recentFiles = useApp((s) => s.recentFiles);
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
      <Tooltip label="Open" shortcut="open">
        <button
          type="button"
          aria-label="Open"
          aria-expanded={open}
          data-testid={compact ? "topbar-open" : undefined}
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
          {busy ? <Spinner size={14} /> : <FolderOpen size={compact ? 14 : 16} />}
          {compact ? null : "Open"}
          <ChevronDown size={compact ? 12 : 14} />
        </button>
      </Tooltip>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              data-testid="open-file-menu"
              style={{ top: menuBox.top, left: menuBox.left }}
              className="md-ui-scale fixed z-50 min-w-56 max-w-80 rounded-md border border-[#e7e7e7] bg-white py-1 shadow-lg"
            >
              <button
                type="button"
                role="menuitem"
                data-testid="open-new-file"
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-[#2b2b2b] hover:bg-[#f2f2f2]"
                onClick={() => {
                  setOpen(false);
                  void useApp.getState().openFile();
                }}
              >
                <FolderOpen size={14} /> Open file
              </button>
              {recentFiles.length ? (
                <>
                  <div className="mx-2 my-1 h-px bg-[#e7e7e7]" />
                  <div className="px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-[#9a9a9a]">
                    Recent
                  </div>
                </>
              ) : null}
              {recentFiles.slice(0, 8).map((filePath) => (
                <div
                  key={filePath}
                  className="group flex w-full items-center hover:bg-[#f2f2f2]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="recent-file"
                    title={filePath}
                    className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-3 pr-1 text-left text-[13px] text-[#2b2b2b]"
                    onClick={() => {
                      setOpen(false);
                      void useApp.getState().openRecentFile(filePath);
                    }}
                  >
                    <FileText size={14} className="shrink-0 text-[#6e6e6e]" />
                    <span className="min-w-0 truncate">{fileName(filePath)}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${fileName(filePath)} from recent files`}
                    data-testid="remove-recent-file"
                    className="mr-1.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[#6e6e6e] opacity-0 transition-opacity hover:bg-[#e7e7e7] hover:text-[#2b2b2b] focus-visible:opacity-100 group-hover:opacity-100"
                    onClick={(event) => {
                      event.stopPropagation();
                      void useApp.getState().removeRecentFile(filePath);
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
