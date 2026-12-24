"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { shortcutKeys, type ShortcutId } from "@/lib/shortcuts";
import { placeTooltip } from "@/lib/tooltipPlace";
import { composedUiScale, parseUiScale } from "@/lib/uiScale";

/**
 * Modern tooltip: dark pill with the label and key chips. It is positioned with fixed
 * coordinates in a portal, so a scrolling ribbon never clips it. It shows after a short
 * delay on hover and at once on keyboard focus.
 */
export function Tooltip({ label, shortcut, keys, children }: { label: string; shortcut?: ShortcutId; keys?: string[]; children: ReactNode }) {
  const chips = keys ?? (shortcut ? shortcutKeys(shortcut) : []);
  const ref = useRef<HTMLSpanElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const tipRef = useRef<HTMLSpanElement | null>(null);
  const [pos, setPos] = useState<{ centerX: number; bottom: number } | null>(null);

  // Centre under the trigger, then pull the box back inside the window on either side.
  // Offsets are divided by the interface zoom, because the tooltip is painted with CSS zoom.
  useLayoutEffect(() => {
    const el = tipRef.current;
    if (!el || !pos) return;
    const scale = composedUiScale(parseUiScale(document.documentElement.dataset.uiScale ?? null));
    const placed = placeTooltip(pos, el.offsetWidth, window.innerWidth, scale);
    el.style.left = `${placed.left}px`;
    el.style.top = `${placed.top}px`;
  }, [pos]);

  const show = (delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const rect = ref.current?.getBoundingClientRect();
      if (!rect) return;
      setPos({ centerX: rect.left + rect.width / 2, bottom: rect.bottom });
    }, delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setPos(null);
  };

  return (
    <span
      ref={ref}
      className="inline-flex"
      onMouseEnter={() => show(450)}
      onMouseLeave={hide}
      onFocus={(e) => {
        if (e.target.matches(":focus-visible")) show(0);
      }}
      onBlur={hide}
      onMouseDown={hide}
    >
      {children}
      {pos
        ? createPortal(
            <span
              ref={tipRef}
              role="tooltip"
              data-testid="tooltip"
              style={{ left: pos.centerX, top: pos.bottom }}
              className={`md-ui-scale pointer-events-none fixed z-[100] flex items-center gap-2 rounded-lg bg-[#2b2b2b] px-2.5 py-1.5 text-[12px] font-medium text-white shadow-lg ${label.length > 40 ? "w-max max-w-[16rem] whitespace-normal leading-snug" : "whitespace-nowrap"}`}
            >
              {label}
              {chips.length ? (
                <span className="flex items-center gap-0.5">
                  {chips.map((k, i) => (
                    <kbd key={i} className="rounded bg-white/15 px-1.5 py-px font-sans text-[11px] font-medium text-white/90">
                      {k}
                    </kbd>
                  ))}
                </span>
              ) : null}
            </span>,
            document.body
          )
        : null}
    </span>
  );
}
