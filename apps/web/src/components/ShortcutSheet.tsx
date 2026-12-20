"use client";

import { Dialog } from "./Dialog";
import { formatShortcut, shortcutSheet } from "@/lib/shortcuts";

export function ShortcutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows = shortcutSheet();
  const groups = [...new Set(rows.map((row) => row.group))];
  return (
    <Dialog open={open} title="Keyboard shortcuts" onClose={onClose} testId="shortcut-sheet">
      <div className="flex flex-col gap-4">
        {groups.map((group) => (
          <section key={group}>
            <h3 className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-[#6e6e6e]">{group}</h3>
            <dl className="divide-y divide-[#f0f0f0]">
              {rows
                .filter((row) => row.group === group)
                .map((row) => (
                  <div key={`${row.label}-${formatShortcut(row.keys)}`} className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
                    <dt className="text-[#2b2b2b]">{row.label}</dt>
                    <dd className="shrink-0 font-medium text-[#404040]">{formatShortcut(row.keys)}</dd>
                  </div>
                ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
