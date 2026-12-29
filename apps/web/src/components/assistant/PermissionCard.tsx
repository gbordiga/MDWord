"use client";

import { t } from "@mdword/agent";
import { Check, ShieldAlert, X } from "lucide-react";
import type { PermissionItem } from "@/lib/assistant/thread";
import { useAssistant } from "@/lib/assistant/store";

export function PermissionStep({ item }: { item: PermissionItem }) {
  const cancelled = item.status === "cancelled";
  const label = cancelled
    ? (item.selectedName ?? t("permission.cancelled"))
    : t("permission.selected", { option: item.selectedName ?? item.title });
  return (
    <div data-testid="assistant-permission-step" data-status={item.status} className="flex items-center gap-1.5 text-[11px] text-[#6e6e6e]">
      {cancelled ? <X size={12} className="shrink-0" aria-hidden /> : <Check size={12} className="shrink-0" aria-hidden />}
      <span className="min-w-0 truncate" title={item.command ? `${label} ${item.command}` : label}>
        {label}
      </span>
      {cancelled && item.selectedName && item.command ? (
        <code className="max-w-[50%] shrink-0 truncate rounded bg-[#f2f2f2] px-1 font-mono text-[10px] text-[#404040]" title={item.command}>
          {item.command}
        </code>
      ) : null}
    </div>
  );
}

const OPTION_ORDER: Record<PermissionItem["options"][number]["kind"], number> = {
  allow_once: 0,
  allow_always: 1,
  reject_once: 2,
  reject_always: 3
};

export function PermissionCard({ item }: { item: PermissionItem }) {
  const resolvePermission = useAssistant((s) => s.resolvePermission);
  const options = [...item.options].sort((a, b) => OPTION_ORDER[a.kind] - OPTION_ORDER[b.kind]);

  return (
    <div
      data-testid="assistant-permission-card"
      role="group"
      aria-label={t("permission.card.title")}
      className="space-y-2.5 rounded-lg border border-[#e7e7e7] bg-white p-2.5 text-[12px]"
    >
      <div className="flex items-start gap-2">
        <ShieldAlert size={15} className="mt-0.5 shrink-0 text-[#b54708]" aria-hidden />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6e6e6e]">{t("permission.card.title")}</div>
          <p className="break-words text-[#2b2b2b]">{item.title}</p>
          {item.command ? (
            <pre className="overflow-x-auto rounded border border-[#e7e7e7] bg-[#f7f7f7] px-2 py-1 font-mono text-[11px] text-[#2b2b2b]">
              {item.command}
            </pre>
          ) : null}
          {item.reason ? (
            <p className="text-[11px] text-[#b54708]">{t("permission.needsApproval", { reason: item.reason })}</p>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const btnClass =
            option.kind === "allow_once"
              ? "rounded-md bg-accent px-2.5 py-1 text-left text-[12px] font-medium text-white hover:opacity-90"
              : option.kind === "allow_always"
                ? "rounded-md border border-accent/30 bg-[#eef2ff] px-2.5 py-1 text-left text-[12px] font-medium text-accent hover:bg-[#e0e7ff]"
                : "rounded-md border border-[#d6d6d6] bg-white px-2.5 py-1 text-left text-[12px] font-medium text-[#404040] hover:bg-[#f2f2f2]";
          return (
            <button
              key={option.optionId}
              type="button"
              data-testid={`assistant-permission-${option.kind}`}
              className={btnClass}
              onClick={() => resolvePermission(item.id, { outcome: "selected", optionId: option.optionId })}
            >
              {option.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
