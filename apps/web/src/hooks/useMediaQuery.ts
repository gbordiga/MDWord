"use client";

import { useEffect, useState } from "react";
import { applyChromeMode, isMobileChrome } from "@/lib/chrome";

/** True only for the mobile chrome. Desktop stays desktop when the window shrinks. */
export function useIsMobileChrome(): boolean {
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    const sync = () => {
      applyChromeMode();
      setMobile(isMobileChrome());
    };
    sync();
    window.addEventListener("resize", sync);
    const compact = window.matchMedia("(max-width: 1023px)");
    const coarse = window.matchMedia("(pointer: coarse)");
    const hover = window.matchMedia("(hover: none)");
    compact.addEventListener("change", sync);
    coarse.addEventListener("change", sync);
    hover.addEventListener("change", sync);
    return () => {
      window.removeEventListener("resize", sync);
      compact.removeEventListener("change", sync);
      coarse.removeEventListener("change", sync);
      hover.removeEventListener("change", sync);
    };
  }, []);

  return mobile;
}
