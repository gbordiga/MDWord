"use client";

import { CircleAlert, CircleCheck, X } from "lucide-react";
import { useApp } from "@/lib/store";

/** Non-blocking notices: failures (alert) and confirmations (status). */
export function ErrorBanner() {
  const message = useApp((s) => s.errorMessage);
  const setErrorMessage = useApp((s) => s.setErrorMessage);
  const notice = useApp((s) => s.noticeMessage);
  const showNotice = useApp((s) => s.showNotice);
  if (!message && !notice) return null;

  return (
    <>
      {message ? (
        <Toast
          tone="error"
          testId="app-error"
          role="alert"
          text={message}
          onDismiss={() => setErrorMessage(null)}
        />
      ) : null}
      {notice ? (
        <Toast
          tone="notice"
          testId="app-notice"
          role="status"
          text={notice}
          onDismiss={() => showNotice(null)}
        />
      ) : null}
    </>
  );
}

function Toast({
  tone,
  testId,
  role,
  text,
  onDismiss
}: {
  tone: "error" | "notice";
  testId: string;
  role: "alert" | "status";
  text: string;
  onDismiss: () => void;
}) {
  const isError = tone === "error";
  return (
    <div
      role={role}
      data-testid={testId}
      className="md-toast md-ui-scale pointer-events-auto flex items-start gap-2.5 rounded-xl border border-[#e7e7e7] bg-white px-3 py-2.5 text-[13px] leading-5 text-[#2b2b2b] shadow-[0_8px_24px_rgb(16_24_40_/_16%)]"
    >
      <span
        className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
          isError ? "bg-[#fef3f2] text-[#b42318]" : "bg-[#ecfdf3] text-[#1f7a46]"
        }`}
        aria-hidden
      >
        {isError ? <CircleAlert size={14} /> : <CircleCheck size={14} />}
      </span>
      <span className="min-w-0 flex-1 pt-0.5">{text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        title="Dismiss"
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#6e6e6e] hover:bg-[#f2f2f2] hover:text-[#2b2b2b]"
      >
        <X size={14} />
      </button>
    </div>
  );
}
