"use client";

import { useEffect, useState } from "react";
import { Download, RotateCcw, X } from "lucide-react";
import { useApp } from "@/lib/store";
import { updateNotice } from "@/lib/updateNotice";
import { Spinner } from "./Spinner";

const ICON_CLASS: Record<string, string> = {
  progress: "bg-[#eef4ff] text-accent",
  ready: "bg-[#eef4ff] text-accent",
  error: "bg-[#fef3f2] text-[#b42318]"
};

/**
 * Desktop update toast: download progress, then a restart action. Dismissing it
 * is safe — `autoInstallOnAppQuit` installs the update on the next quit anyway.
 */
export function UpdateBanner() {
  const status = useApp((s) => s.updateStatus);
  const installUpdate = useApp((s) => s.installUpdate);
  const checkForUpdates = useApp((s) => s.checkForUpdates);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const notice = updateNotice(status);

  // A new version brings the toast back.
  useEffect(() => {
    if (status?.state === "downloaded") setDismissed(null);
  }, [status]);

  if (!notice) return null;
  const key = status?.state === "error" ? "error" : status?.state ?? "";
  if (dismissed === key) return null;

  const action = notice.action;
  return (
    <div
      role="status"
      data-testid="update-banner"
      data-update-state={status?.state}
      className="md-toast md-ui-scale pointer-events-auto flex flex-col gap-2 rounded-xl border border-[#e7e7e7] bg-white px-3 py-2.5 text-[13px] leading-5 text-[#2b2b2b] shadow-[0_8px_24px_rgb(16_24_40_/_16%)]"
    >
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${ICON_CLASS[notice.tone]}`}
          aria-hidden
        >
          {notice.tone === "progress" && status?.state !== "none" ? (
            <Spinner size={14} />
          ) : (
            <Download size={14} />
          )}
        </span>
        <span className="min-w-0 flex-1 pt-0.5">{notice.text}</span>
        <button
          type="button"
          onClick={() => setDismissed(key)}
          aria-label="Dismiss update notice"
          title="Dismiss"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#6e6e6e] hover:bg-[#f2f2f2] hover:text-[#2b2b2b]"
        >
          <X size={14} />
        </button>
      </div>
      {action === "restart" ? (
        <button
          type="button"
          data-testid="update-restart"
          disabled={installing}
          onClick={() => {
            setInstalling(true);
            void installUpdate().finally(() => setInstalling(false));
          }}
          className="ml-8 inline-flex h-7 w-fit items-center gap-1 rounded-md bg-accent px-2 text-[12px] font-medium text-white hover:opacity-90 disabled:opacity-60"
        >
          {installing ? <Spinner size={12} /> : <RotateCcw size={12} />}
          Restart to update
        </button>
      ) : null}
      {action === "retry" ? (
        <button
          type="button"
          data-testid="update-retry"
          onClick={() => void checkForUpdates()}
          className="ml-8 inline-flex h-7 w-fit items-center rounded-md border border-[#fecaca] px-2 text-[12px] font-medium text-[#b42318] hover:bg-[#fef3f2]"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}
