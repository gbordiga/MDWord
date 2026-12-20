"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createSourceEditor, setSource } from "@mdword/source-editor";
import { useApp } from "@/lib/store";
import { registerSourceView } from "@/lib/sourceView";
import { getTabViewPosition, setTabViewPosition } from "@/lib/tabScroll";
import { Spinner } from "./Spinner";
import { ChangeBars } from "./ChangeBars";

export function SourcePane() {
  const parentRef = useRef<HTMLDivElement | null>(null);
  const changeRootRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<ReturnType<typeof createSourceEditor> | null>(null);
  const fromSourceRef = useRef(false);
  const model = useApp((s) => s.model);
  const applySource = useApp((s) => s.applySource);
  const activeTabId = useApp((s) => s.activeTabId);
  const syncGeneration = useApp((s) => s.syncGeneration);
  const lastSync = useRef(syncGeneration);
  const prevTabIdRef = useRef<string | null>(null);
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const restoringScrollRef = useRef(false);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    if (!parentRef.current || viewRef.current) return;
    const view = createSourceEditor({
      parent: parentRef.current,
      doc: model.source,
      onChange: (value) => {
        fromSourceRef.current = true;
        applySource(value);
      }
    });
    viewRef.current = view;
    registerSourceView(view);
    const onScroll = () => {
      if (restoringScrollRef.current) return;
      setTabViewPosition(activeTabIdRef.current, { sourceScrollTop: view.scrollDOM.scrollTop });
    };
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    setReady(true);
    return () => {
      view.scrollDOM.removeEventListener("scroll", onScroll);
      registerSourceView(null);
      viewRef.current?.destroy();
      viewRef.current = null;
      prevTabIdRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (fromSourceRef.current) {
      fromSourceRef.current = false;
      return;
    }
    const prevTabId = prevTabIdRef.current;
    const tabChanged = prevTabId !== null && prevTabId !== activeTabId;
    const shouldRestore = prevTabId !== activeTabId;
    const currentScrollTop = view.scrollDOM.scrollTop;
    if (tabChanged) {
      const main = view.state.selection.main;
      setTabViewPosition(prevTabId, {
        sourceScrollTop: currentScrollTop,
        sourceSelection: { anchor: main.anchor, head: main.head }
      });
    }
    if (shouldRestore) {
      prevTabIdRef.current = activeTabId;
    }
    lastSync.current = syncGeneration;
    useApp.getState().flushPendingEdits();
    restoringScrollRef.current = true;
    setSource(view, useApp.getState().model.source);
    const saved = getTabViewPosition(activeTabId);
    if (shouldRestore && saved?.sourceSelection) {
      const maxLen = view.state.doc.length;
      const anchor = Math.max(0, Math.min(saved.sourceSelection.anchor, maxLen));
      const head = Math.max(0, Math.min(saved.sourceSelection.head, maxLen));
      view.dispatch({ selection: { anchor, head } });
    }
    const targetScroll = shouldRestore ? (saved?.sourceScrollTop ?? 0) : currentScrollTop;
    requestAnimationFrame(() => {
      view.scrollDOM.scrollTop = targetScroll;
      restoringScrollRef.current = false;
    });
  }, [activeTabId, syncGeneration, model]);

  useEffect(() => {
    useApp.getState().finishBusy(["open", "workspace"]);
  }, [syncGeneration]);

  return (
    <div ref={changeRootRef} className="md-source-pane relative h-full min-h-0 min-w-0 overflow-hidden bg-white">
      {!ready ? (
        <div
          className="absolute inset-0 z-10 flex items-center justify-center"
          data-testid="source-loading"
          role="status"
        >
          <Spinner size={24} />
        </div>
      ) : null}
      <div ref={parentRef} className="h-full min-h-0 min-w-0 overflow-hidden" data-testid="source-editor" />
      <ChangeBars surface="source" rootRef={changeRootRef} scrollRef={parentRef} revision={ready ? 1 : 0} />
    </div>
  );
}
