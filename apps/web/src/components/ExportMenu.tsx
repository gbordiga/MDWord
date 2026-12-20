"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, FileCode, FileDown, FileText } from "lucide-react";
import { useApp } from "@/lib/store";
import { Spinner } from "./Spinner";
import { Tooltip } from "./Tooltip";

export function ExportMenu({ disabled, busy }: { disabled: boolean; busy: boolean }) {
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

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div ref={rootRef} className="relative">
      <Tooltip label="Export">
        <button
          type="button"
          aria-label="Export"
          aria-expanded={open}
          aria-haspopup="menu"
          data-testid="export-menu"
          disabled={disabled || busy}
          className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[13px] text-[#2b2b2b] hover:bg-[#eeeeee] disabled:cursor-not-allowed disabled:opacity-50"
          onClick={() => {
            const box = rootRef.current?.getBoundingClientRect();
            if (box) setMenuBox({ top: box.bottom + 4, left: box.left });
            setOpen((value) => !value);
          }}
        >
          {busy ? <Spinner size={14} /> : <FileDown size={16} />}
          Export
          <ChevronDown size={14} />
        </button>
      </Tooltip>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              data-testid="export-menu-list"
              style={{ top: menuBox.top, left: menuBox.left }}
              className="md-ui-scale fixed z-50 min-w-44 rounded-md border border-[#e7e7e7] bg-white py-1 shadow-lg"
            >
              <button
                type="button"
                role="menuitem"
                aria-label="Export PDF"
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-[#2b2b2b] hover:bg-[#f2f2f2]"
                onClick={() => run(() => void useApp.getState().exportPdf())}
              >
                <FileDown size={14} /> Export PDF
              </button>
              <button
                type="button"
                role="menuitem"
                aria-label="Export DOCX"
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-[#2b2b2b] hover:bg-[#f2f2f2]"
                onClick={() => run(() => void useApp.getState().exportDocx())}
              >
                <FileText size={14} /> Export DOCX
              </button>
              <button
                type="button"
                role="menuitem"
                aria-label="Export HTML"
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-[#2b2b2b] hover:bg-[#f2f2f2]"
                onClick={() => run(() => void useApp.getState().exportHtml())}
              >
                <FileCode size={14} /> Export HTML
              </button>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
