"use client";

import { createPortal } from "react-dom";
import { useApp } from "@/lib/store";
import { updateNotice } from "@/lib/updateNotice";
import { ErrorBanner } from "./ErrorBanner";
import { UpdateBanner } from "./UpdateBanner";

/** Floating stack for errors, confirmations, and desktop update notices. */
export function ToastHost() {
  const error = useApp((s) => s.errorMessage);
  const notice = useApp((s) => s.noticeMessage);
  const status = useApp((s) => s.updateStatus);
  if (typeof document === "undefined") return null;
  if (!error && !notice && !updateNotice(status)) return null;

  return createPortal(
    <div className="md-toast-stack" data-testid="toast-stack">
      <ErrorBanner />
      <UpdateBanner />
    </div>,
    document.body
  );
}
