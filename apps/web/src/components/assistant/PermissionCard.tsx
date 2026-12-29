"use client";

import { t } from "@mdword/agent";
import { Check, ShieldAlert, X } from "lucide-react";
import type { PermissionItem } from "@/lib/assistant/thread";
import { useAssistant } from "@/lib/assistant/store";

export function PermissionStep({ item }: { item: PermissionItem }) {
  const cancelled = item.status === "cancelled";
  return (
    <div data-testid="assistant-permission-step" data-status={item.status} className="flex items-center gap-1.5 text-[11px] text-[#6e6e6e]">
      {cancelled ? <X size={12} className="shrink-0" aria-hidden /> : <Check size={12} className="shrink-0" aria-hidden />}
      <span className="min-w-0 truncate">
        {cancelled ? t("permission.cancelled") : t("permission.selected", { option: item.selectedName ?? item.title })}
      </span>
    </div>
  );
}

export function PermissionCard({ item }: { item: PermissionItem }) {
  const resolvePermission = useAssistant((s) => s.resolvePermission);

  return (
    <div
      data-testid="assistant-permission-card"
      role="group"
      aria-label={t("permission.card.title")}
      className="space-y-2 rounded-lg border border-[#e7e7e7] bg-white p-2.5 text-[12px]"
    >
      <div className="flex items-start gap-2">
        <ShieldAlert size={15} className="mt-0.5 shrink-0 text-[#b54708]" aria-hidden />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6e6e6e]">{t("permission.card.title")}</div>
          <p className="break-words text-[#2b2b2b]">{item.title}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {item.options.map((option) => {
          const allow = option.kind === "allow_once" || option.kind === "allow_always";
          return (
            <button
              key={option.optionId}
              type="button"
              data-testid={`assistant-permission-${option.kind}`}
              className={
                allow
                  ? "rounded-md bg-accent px-2.5 py-1 text-[12px] font-medium text-white hover:opacity-90"
                  : "rounded-md border border-[#d6d6d6] bg-white px-2.5 py-1 text-[12px] font-medium text-[#404040] hover:bg-[#f2f2f2]"
              }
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
