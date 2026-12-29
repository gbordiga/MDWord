"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Group, Panel, Separator, useDefaultLayout, usePanelRef } from "react-resizable-panels";
import { useIsMobileChrome } from "@/hooks/useMediaQuery";
import { useApp } from "@/lib/store";
import { composedUiScale } from "@/lib/uiScale";
import { LeftSidebar } from "./LeftSidebar";
import { assistantSupported } from "@/lib/assistant/store";
import dynamic from "next/dynamic";

// Loaded when the panel is first opened: it brings the Markdown renderer with it.
const AssistantPanel = dynamic(() => import("./assistant/AssistantPanel").then((m) => m.AssistantPanel), { ssr: false });

function ResizeHandle({ label }: { label: string }) {
  return (
    <Separator
      aria-label={label}
      className="relative w-1.5 shrink-0 cursor-col-resize bg-transparent after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-[#e7e7e7] hover:after:bg-[#9a9a9a] active:after:bg-accent data-[active]:after:bg-accent"
    />
  );
}

export function WorkspaceSplit({
  leftOpen,
  rightOpen,
  children
}: {
  leftOpen: boolean;
  rightOpen: boolean;
  children: ReactNode;
}) {
  const compact = useIsMobileChrome();
  const uiScale = useApp((s) => composedUiScale(s.uiScale, s.chromeScale));
  const showLeft = leftOpen && !compact;
  const showRight = rightOpen && !compact && assistantSupported();
  const leftPanel = usePanelRef();
  const rightPanel = usePanelRef();
  const previousScale = useRef(uiScale);
  const panelIds = [
    ...(showLeft ? ["mdword-left"] : []),
    "mdword-editor",
    ...(showRight ? ["mdword-right"] : [])
  ];
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: "mdword-sidebars",
    panelIds
  });
  const leftMin = 12 * uiScale;
  const leftMax = Math.min(48, 40 * uiScale);
  const rightMin = 14 * uiScale;
  const rightMax = Math.min(50, 42 * uiScale);

  useLayoutEffect(() => {
    const previous = previousScale.current;
    previousScale.current = uiScale;
    if (previous === uiScale || previous <= 0) return;
    const ratio = uiScale / previous;
    const resize = (panel: typeof leftPanel.current, min: number, max: number) => {
      if (!panel) return;
      const next = Math.min(max, Math.max(min, panel.getSize().asPercentage * ratio));
      panel.resize(`${next}%`);
    };
    resize(leftPanel.current, leftMin, leftMax);
    resize(rightPanel.current, rightMin, rightMax);
  }, [uiScale, leftMin, leftMax, rightMin, rightMax, leftPanel, rightPanel]);

  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-1">
      <Group
        id="mdword-sidebars"
        orientation="horizontal"
        defaultLayout={defaultLayout}
        onLayoutChanged={onLayoutChanged}
        className="flex h-full min-h-0 min-w-0 flex-1"
      >
        {showLeft ? (
          <>
            <Panel id="mdword-left" panelRef={leftPanel} defaultSize="20%" minSize={`${leftMin}%`} maxSize={`${leftMax}%`} className="min-h-0 min-w-0">
              <LeftSidebar className="h-full w-full" />
            </Panel>
            <ResizeHandle label="Resize left sidebar" />
          </>
        ) : null}
        <Panel
          id="mdword-editor"
          defaultSize={showLeft || showRight ? "60%" : "100%"}
          minSize="30%"
          className="min-h-0 min-w-0"
          style={{ overflow: "hidden" }}
        >
          {children}
        </Panel>
        {showRight ? (
          <>
            <ResizeHandle label="Resize assistant sidebar" />
            <Panel id="mdword-right" panelRef={rightPanel} defaultSize="22%" minSize={`${rightMin}%`} maxSize={`${rightMax}%`} className="min-h-0 min-w-0">
              <AssistantPanel className="h-full w-full" />
            </Panel>
          </>
        ) : null}
      </Group>
    </div>
  );
}
