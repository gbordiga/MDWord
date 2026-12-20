"use client";

import { useEffect } from "react";
import { useApp } from "@/lib/store";
import { DEFAULT_UI_SCALE, nextUiScale, uiScaleShortcut } from "@/lib/uiScale";

/** Ctrl/Cmd +/− scale interface fonts and icons. Ctrl/Cmd + wheel stays on document zoom. */
export function useUiScaleShortcuts(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const action = uiScaleShortcut(event);
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      const { uiScale, setUiScale } = useApp.getState();
      if (action === "reset") setUiScale(DEFAULT_UI_SCALE);
      else setUiScale(nextUiScale(uiScale, action === "in" ? 1 : -1));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}
