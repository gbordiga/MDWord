"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@mdword/ui";

export function Sheet({
  open,
  onClose,
  side = "bottom",
  title,
  testId,
  children
}: {
  open: boolean;
  onClose: () => void;
  side?: "bottom" | "left" | "full";
  title: string;
  testId?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 chrome-desktop:hidden" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        className="absolute inset-0 bg-black/40"
        aria-label="Dismiss"
        onClick={onClose}
      />
      <div
        data-testid={testId}
        className={cn(
          "md-ui-scale absolute flex flex-col bg-white shadow-[0_-8px_40px_rgb(16_24_40_/_18%)]",
          side === "left"
            ? "inset-y-0 left-0 w-[min(100%,22rem)] pt-[env(safe-area-inset-top)]"
            : side === "full"
              ? "inset-x-0 bottom-0 h-[var(--app-height,100dvh)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
              : "inset-x-0 bottom-0 max-h-[min(85dvh,var(--app-height))] rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
        )}
      >
        {side === "bottom" && (
          <div className="flex justify-center pt-2" aria-hidden>
            <span className="h-1 w-10 rounded-full bg-[#dedede]" />
          </div>
        )}
        {side === "full" ? null : (
        <header className="flex items-center justify-between gap-2 border-b border-[#e7e7e7] px-3 py-1">
          <h2 className="px-1 text-[15px] font-semibold text-[#2b2b2b]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#404040] hover:bg-[#f2f2f2]"
            aria-label="Close"
          >
            <X size={20} />
          </button>
        </header>
        )}
        <div className={cn("min-h-0 flex-1", side === "full" ? "flex flex-col overflow-hidden" : "overflow-auto")}>{children}</div>
      </div>
    </div>
  );
}
