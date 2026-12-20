"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Editor } from "@tiptap/react";
import { visualProjection } from "@mdword/editor";
import { diffWords, revertChangeHunk, sourceLineCount, type ChangeHunk } from "@mdword/shared";
import { useApp } from "@/lib/store";
import {
  CHANGE_BAR_GAP,
  CHANGE_BAR_HIT,
  CHANGE_BAR_STROKE,
  CHANGE_MARK,
  alignVisualBlocks,
  anchorHunk,
  assistantHunkIds,
  clipChangeSpan,
  displayLineForSourceLine,
  documentChangeHunks,
  placeChangePeekY,
  visualIndexesForBlocks,
  type VisualBlock
} from "@/lib/changeBars";
import { getSourceView } from "@/lib/sourceView";

type Surface = "document" | "source";

type PlacedMark = {
  hunk: ChangeHunk;
  top: number;
  height: number;
  left: number;
  highlight: { top: number; left: number; width: number; height: number }[];
};

const KIND_LABEL = {
  add: "Added",
  modify: "Modified",
  delete: "Deleted"
} as const;

function blockElement(editor: Editor, index: number): HTMLElement | null {
  const doc = editor.state.doc;
  if (index < 0 || index >= doc.childCount) return null;
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  const dom = editor.view.nodeDOM(pos);
  if (dom instanceof HTMLElement) return dom;
  const child = editor.view.dom.children[index];
  return child instanceof HTMLElement ? child : null;
}

function relativeRect(root: DOMRect, rect: DOMRect) {
  return {
    top: rect.top - root.top,
    left: rect.left - root.left,
    width: rect.width,
    height: rect.height
  };
}

function isEmptyAstParagraph(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const record = node as { type?: unknown; children?: unknown };
  if (record.type !== "paragraph") return false;
  const children = Array.isArray(record.children) ? record.children : [];
  return children.every((child) => {
    if (!child || typeof child !== "object") return false;
    const childRecord = child as { type?: unknown; value?: unknown };
    return childRecord.type === "text" && typeof childRecord.value === "string" && childRecord.value.trim() === "";
  });
}

function editorVisualBlocks(editor: Editor): VisualBlock[] {
  const blocks: VisualBlock[] = [];
  editor.state.doc.forEach((node) => {
    let emptyParagraph = node.type.name === "paragraph" && node.textContent.trim() === "";
    if (emptyParagraph) {
      node.forEach((child) => {
        if (!child.isText) emptyParagraph = false;
      });
    }
    blocks.push({ emptyParagraph });
  });
  return blocks;
}

/** Place the bar beside the page, left of the overview marks and the scrollbar. */
function changeBarLeft(
  scrollRight: number,
  rootLeft: number,
  scrollbar: number,
  preferred: number
): number {
  const dotsLeft = scrollRight - rootLeft - scrollbar - 4 - CHANGE_MARK;
  const maxLeft = dotsLeft - 4 - CHANGE_BAR_HIT;
  return Math.max(CHANGE_BAR_GAP, Math.min(preferred, maxLeft));
}

function useHunks(): { hunks: ChangeHunk[]; assistantIds: Set<string>; visible: boolean } {
  const show = useApp((s) => s.showChangeBars);
  const source = useApp((s) => s.model.source);
  const baseline = useApp((s) => s.lastSavedContent);
  const tabId = useApp((s) => s.activeTabId);
  const hunks = useMemo(() => documentChangeHunks(baseline, source), [baseline, source]);
  const assistantIds = useMemo(() => assistantHunkIds(tabId, source, hunks), [tabId, source, hunks]);
  return { hunks, assistantIds, visible: show && hunks.length > 0 };
}

function ChangePeek({
  hunk,
  index,
  total,
  anchor,
  maxHeight,
  onClose,
  onStep,
  onRevert
}: {
  hunk: ChangeHunk;
  index: number;
  total: number;
  anchor: { top: number; left: number };
  maxHeight: number;
  onClose: () => void;
  onStep: (delta: number) => void;
  onRevert: () => void;
}) {
  const words = useMemo(() => diffWords(hunk.beforeText, hunk.afterText), [hunk.beforeText, hunk.afterText]);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onPointer = (event: MouseEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [onClose]);

  const copyPrevious = async () => {
    try {
      await navigator.clipboard.writeText(hunk.beforeText);
      useApp.getState().showNotice("Previous text copied.");
    } catch {
      useApp.getState().setErrorMessage("Could not copy the previous text.");
    }
  };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={`${KIND_LABEL[hunk.kind]} change`}
      data-testid="change-peek"
      className="md-change-ui pointer-events-auto absolute z-30 flex w-[min(520px,calc(100%-24px))] flex-col overflow-hidden rounded-lg border border-[#e7e7e7] bg-white p-3.5 shadow-page"
      style={{
        top: Math.max(8, anchor.top),
        left: Math.max(8, anchor.left),
        maxHeight: Math.max(0, maxHeight)
      }}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-[#2b2b2b]">
          {KIND_LABEL[hunk.kind]}
          <span className="ml-2 font-mono text-[11px] font-normal tabular-nums text-[#6e6e6e]">
            {hunk.added > 0 ? `+${hunk.added}` : ""}
            {hunk.added > 0 && hunk.removed > 0 ? " " : ""}
            {hunk.removed > 0 ? `−${hunk.removed}` : ""}
          </span>
        </p>
        <span className="text-[11px] tabular-nums text-[#6e6e6e]">
          {index + 1} / {total}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words rounded-md bg-[#f6f6f6] px-3 py-2.5 font-mono text-[13px] leading-5 text-[#2b2b2b]">
        {words.length === 0 ? (
          <span className="text-[#6e6e6e]">No text in this change.</span>
        ) : (
          words.map((word, wordIndex) => (
            <span
              key={`${word.kind}-${wordIndex}`}
              className={
                word.kind === "add"
                  ? "bg-[#ecfdf3] text-[#05603a]"
                  : word.kind === "remove"
                    ? "bg-[#fef3f2] text-[#912018] line-through"
                    : undefined
              }
            >
              {word.text}
            </span>
          ))
        )}
      </div>
      <div className="mt-2 flex shrink-0 flex-wrap items-center gap-1">
        <button
          type="button"
          data-testid="change-prev"
          disabled={index <= 0}
          onClick={() => onStep(-1)}
          className="inline-flex h-8 items-center rounded-md px-2 text-[13px] text-[#2b2b2b] hover:bg-[#eeeeee] disabled:opacity-40"
        >
          Previous
        </button>
        <button
          type="button"
          data-testid="change-next"
          disabled={index >= total - 1}
          onClick={() => onStep(1)}
          className="inline-flex h-8 items-center rounded-md px-2 text-[13px] text-[#2b2b2b] hover:bg-[#eeeeee] disabled:opacity-40"
        >
          Next
        </button>
        <button
          type="button"
          data-testid="change-copy"
          disabled={!hunk.beforeText}
          onClick={() => void copyPrevious()}
          className="inline-flex h-8 items-center rounded-md px-2 text-[13px] text-[#2b2b2b] hover:bg-[#eeeeee] disabled:opacity-40"
        >
          Copy previous
        </button>
        <button
          type="button"
          data-testid="change-revert"
          onClick={onRevert}
          className="ml-auto inline-flex h-8 items-center rounded-md bg-[#2b2b2b] px-2.5 text-[13px] font-medium text-white hover:opacity-90"
        >
          Revert
        </button>
      </div>
    </div>
  );
}

export function ChangeBars({
  surface,
  rootRef,
  scrollRef,
  editor,
  revision = 0
}: {
  surface: Surface;
  rootRef: RefObject<HTMLElement | null>;
  scrollRef: RefObject<HTMLElement | null>;
  editor?: Editor | null;
  revision?: number;
}) {
  const { hunks, assistantIds, visible } = useHunks();
  const model = useApp((s) => s.model);
  const [marks, setMarks] = useState<PlacedMark[]>([]);
  const [scrollMarks, setScrollMarks] = useState<{ id: string; top: number; kind: ChangeHunk["kind"] }[]>([]);
  const [scrollRail, setScrollRail] = useState({ left: 0, top: 0, height: 0 });
  const [clip, setClip] = useState({ top: 0, left: 0, width: 0, height: 0 });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const activeIndex = hunks.findIndex((hunk) => hunk.id === activeId);
  const projection = useMemo(
    () => (visible && surface === "document" ? visualProjection(model.ast) : null),
    [visible, surface, model.ast]
  );

  useLayoutEffect(() => {
    if (!visible) {
      setMarks([]);
      setScrollMarks([]);
      return;
    }
    const root = rootRef.current;
    const scroll = scrollRef.current;
    if (!root || !scroll) return;

    const lineTotal = sourceLineCount(model.source);
    const projectedBlocks =
      surface === "document" && projection
        ? (projection.ast.children ?? []).map((node) => ({ emptyParagraph: isEmptyAstParagraph(node) }))
        : null;
    let alignedDoc: Editor["state"]["doc"] | null = null;
    let aligned: number[] | null = null;
    const mapMarkdown = (start: number, end: number): number[] => {
      if (!projection) return [];
      const projected = visualIndexesForBlocks(projection.origins, start, end);
      const map = aligned;
      if (!map) return projected;
      return [...new Set(projected.map((index) => map[index] ?? index))];
    };

    const measure = () => {
      if (surface === "document" && editor && projection && projectedBlocks && alignedDoc !== editor.state.doc) {
        alignedDoc = editor.state.doc;
        aligned =
          alignedDoc.childCount !== projection.origins.length
            ? alignVisualBlocks(editorVisualBlocks(editor), projectedBlocks)
            : null;
      }
      const rootBox = root.getBoundingClientRect();
      const sourceScroll = surface === "source" ? getSourceView()?.scrollDOM : null;
      const scroller = sourceScroll ?? scroll;
      const scrollBox = scroller.getBoundingClientRect();
      const scrollbar = Math.max(0, scroller.offsetWidth - scroller.clientWidth);
      const next: PlacedMark[] = [];
      setClip({
        top: scrollBox.top - rootBox.top,
        left: scrollBox.left - rootBox.left,
        width: scroller.clientWidth,
        height: scroller.clientHeight
      });

      for (const hunk of hunks) {
        if (surface === "source") {
          const view = getSourceView();
          if (!view) continue;
          const display = view.state.doc.toString();
          const startLine = displayLineForSourceLine(model.source, display, hunk.afterLine);
          const endLine =
            hunk.afterLineCount === 0
              ? startLine
              : displayLineForSourceLine(model.source, display, hunk.afterLine + hunk.afterLineCount - 1);
          const start = view.state.doc.line(Math.min(view.state.doc.lines, startLine + 1));
          const end = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(startLine, endLine) + 1));
          const startBlock = view.lineBlockAt(start.from);
          const endBlock = view.lineBlockAt(end.from);
          const top = scrollBox.top - rootBox.top + startBlock.top - view.scrollDOM.scrollTop;
          const height = hunk.afterLineCount === 0 ? 0 : Math.max(8, endBlock.bottom - startBlock.top);
          const gutters = view.scrollDOM.querySelector(".cm-gutters")?.getBoundingClientRect();
          const left = Math.max(CHANGE_BAR_GAP, (gutters?.right ?? scrollBox.left) - rootBox.left + 2);
          const highlightLeft = left + CHANGE_BAR_HIT;
          next.push({
            hunk,
            top,
            height,
            left,
            highlight: [
              {
                top,
                left: highlightLeft,
                width: Math.max(0, scrollBox.right - scrollbar - CHANGE_MARK - 10 - (rootBox.left + highlightLeft)),
                height: Math.max(8, height)
              }
            ]
          });
          continue;
        }

        const anchor = anchorHunk(model.head, model.body, model.blockSpans, hunk);
        const page = root.querySelector("[data-testid='page-canvas']");
        const pageBox = page?.getBoundingClientRect();
        const left = changeBarLeft(
          scrollBox.right,
          rootBox.left,
          scrollbar,
          (pageBox?.right ?? scrollBox.right) - rootBox.left + CHANGE_BAR_GAP
        );
        if (anchor.kind === "frontmatter") {
          const front = root.querySelector("[data-testid='frontmatter-inline']");
          const box = (front ?? page)?.getBoundingClientRect();
          if (!box) continue;
          const rect = relativeRect(rootBox, box);
          next.push({
            hunk,
            top: rect.top,
            height: Math.max(10, Math.min(rect.height, 28)),
            left,
            highlight: [rect]
          });
          continue;
        }

        const indexes =
          anchor.kind === "blocks" && editor
            ? mapMarkdown(anchor.start, anchor.end)
            : [];
        const elements = editor
          ? indexes.map((index) => blockElement(editor, index)).filter((node): node is HTMLElement => Boolean(node))
          : [];
        if (anchor.kind === "between" || elements.length === 0) {
          const markdownIndex = anchor.kind === "between" ? anchor.block : 0;
          const mapped = editor ? mapMarkdown(markdownIndex, markdownIndex)[0] : undefined;
          const blockIndex = mapped ?? markdownIndex;
          const before = editor && blockIndex > 0 ? blockElement(editor, blockIndex - 1) : null;
          const after = editor ? blockElement(editor, Math.min(blockIndex, (editor.state.doc.childCount || 1) - 1)) : null;
          const beforeBox = before?.getBoundingClientRect();
          const afterBox = after?.getBoundingClientRect();
          const top = beforeBox
            ? beforeBox.bottom - rootBox.top
            : afterBox
              ? afterBox.top - rootBox.top
              : (pageBox?.top ?? scrollBox.top) - rootBox.top + 24;
          next.push({ hunk, top, height: 0, left, highlight: [] });
          continue;
        }
        const boxes = elements.map((element) => element.getBoundingClientRect());
        const top = Math.min(...boxes.map((box) => box.top)) - rootBox.top;
        const bottom = Math.max(...boxes.map((box) => box.bottom)) - rootBox.top;
        next.push({
          hunk,
          top,
          height: Math.max(10, bottom - top),
          left,
          highlight: boxes.map((box) => relativeRect(rootBox, box))
        });
      }

      setMarks(next);
      setScrollMarks(
        hunks.map((hunk) => ({
          id: hunk.id,
          kind: hunk.kind,
          top: (hunk.afterLine / Math.max(1, lineTotal - 1)) * Math.max(0, scroller.clientHeight - 16)
        }))
      );
      setScrollRail({
        left: scrollBox.right - rootBox.left - scrollbar - 4 - CHANGE_MARK,
        top: scrollBox.top - rootBox.top + 8,
        height: Math.max(0, scroller.clientHeight - 16)
      });
    };

    measure();
    const onScroll = () => measure();
    scroll.addEventListener("scroll", onScroll, { passive: true });
    const sourceScroll = surface === "source" ? getSourceView()?.scrollDOM : null;
    sourceScroll?.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    const observer = new ResizeObserver(onScroll);
    observer.observe(scroll);
    observer.observe(root);
    return () => {
      scroll.removeEventListener("scroll", onScroll);
      sourceScroll?.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      observer.disconnect();
    };
  }, [visible, hunks, model, projection, surface, editor, rootRef, scrollRef, revision]);

  useEffect(() => {
    if (activeId && !hunks.some((hunk) => hunk.id === activeId)) setActiveId(null);
  }, [activeId, hunks]);

  if (!visible) return null;

  const activeMark = marks.find((mark) => mark.hunk.id === activeId) ?? null;
  const peekY = activeMark ? placeChangePeekY(activeMark.top - clip.top, clip.height) : null;
  const litId = activeId ?? hoverId;

  const openHunk = (hunk: ChangeHunk) => {
    useApp.getState().flushPendingEdits();
    setActiveId(hunk.id);
  };

  const jump = (delta: number) => {
    const next = hunks[activeIndex + delta];
    if (!next) return;
    setActiveId(next.id);
    const mark = marks.find((item) => item.hunk.id === next.id);
    const scroll = surface === "source" ? getSourceView()?.scrollDOM : scrollRef.current;
    if (mark && scroll) scroll.scrollTop += mark.top - clip.top - 48;
  };

  const revert = () => {
    const hunk = hunks[activeIndex];
    if (!hunk) return;
    const state = useApp.getState();
    state.flushPendingEdits();
    const current = useApp.getState().model.source;
    const latest = documentChangeHunks(useApp.getState().lastSavedContent, current).find((item) => item.id === hunk.id) ?? hunk;
    state.commitChange(revertChangeHunk(current, latest));
    setActiveId(null);
  };

  return (
    <div
      className="md-change-ui pointer-events-none absolute z-20 overflow-hidden"
      data-testid={`change-bars-${surface}`}
      style={{ top: clip.top, left: clip.left, width: clip.width, height: clip.height }}
    >
      {marks.map((mark) => {
        const lit = litId === mark.hunk.id;
        const rawHeight = mark.hunk.kind === "delete" ? 10 : Math.max(mark.height, 8);
        const rawTop = mark.hunk.kind === "delete" ? mark.top - 4 : mark.top;
        const shown = clipChangeSpan(rawTop, rawHeight, clip.top, clip.top + clip.height);
        if (!shown) return null;
        return (
          <div key={mark.hunk.id}>
            {lit
              ? mark.highlight.map((box, index) => {
                  const highlight = clipChangeSpan(box.top, box.height, clip.top, clip.top + clip.height);
                  if (!highlight) return null;
                  return (
                    <div
                      key={`${mark.hunk.id}-hl-${index}`}
                      className="absolute rounded-sm bg-[#2563eb14]"
                      style={{
                        top: highlight.top - clip.top,
                        left: box.left - clip.left,
                        width: box.width,
                        height: highlight.height
                      }}
                    />
                  );
                })
              : null}
            <button
              type="button"
              data-testid="change-bar"
              data-change-kind={mark.hunk.kind}
              data-assistant-change={assistantIds.has(mark.hunk.id) ? "true" : undefined}
              aria-label={`${KIND_LABEL[mark.hunk.kind]} change`}
              title={`${KIND_LABEL[mark.hunk.kind]} · +${mark.hunk.added} −${mark.hunk.removed}`}
              className="pointer-events-auto absolute"
              style={{
                top: shown.top - clip.top,
                left: mark.left - clip.left,
                width: CHANGE_BAR_HIT,
                height: shown.height
              }}
              onMouseEnter={() => setHoverId(mark.hunk.id)}
              onMouseLeave={() => setHoverId((current) => (current === mark.hunk.id ? null : current))}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                openHunk(mark.hunk);
              }}
            >
              {mark.hunk.kind === "delete" ? (
                <span
                  className="absolute left-1 top-0 block h-0 w-0 border-y-[6px] border-r-[9px] border-y-transparent border-r-[#b42318]"
                  aria-hidden
                />
              ) : (
                <span
                  className={`absolute top-0 block rounded-full ${
                    surface === "source" ? "left-0.5" : "right-1"
                  } ${
                    mark.hunk.kind === "add" ? "bg-[#1f7a46]" : "bg-[#2563eb]"
                  } ${assistantIds.has(mark.hunk.id) ? "outline outline-1 outline-offset-1 outline-[#2563eb]" : ""}`}
                  style={{ height: shown.height, width: CHANGE_BAR_STROKE }}
                  aria-hidden
                />
              )}
            </button>
          </div>
        );
      })}
      <div
        className="pointer-events-none absolute w-2"
        style={{ left: scrollRail.left - clip.left, top: scrollRail.top - clip.top, height: scrollRail.height }}
        data-testid={`change-scroll-${surface}`}
      >
        {scrollMarks.map((mark) => (
          <button
            key={mark.id}
            type="button"
            data-testid="change-scroll-mark"
            aria-label="Go to change"
            className={`pointer-events-auto absolute left-0 h-2 w-2 rounded-full ${
              mark.kind === "add" ? "bg-[#1f7a46]" : mark.kind === "delete" ? "bg-[#b42318]" : "bg-[#2563eb]"
            }`}
            style={{ top: mark.top }}
            onClick={(event) => {
              event.stopPropagation();
              const hunk = hunks.find((item) => item.id === mark.id);
              if (!hunk) return;
              const placed = marks.find((item) => item.hunk.id === hunk.id);
              const scroller = surface === "source" ? getSourceView()?.scrollDOM : scrollRef.current;
              if (placed && scroller && (placed.top < clip.top || placed.top > clip.top + clip.height - 24)) {
                scroller.scrollTop += placed.top - clip.top - 48;
              }
              openHunk(hunk);
            }}
          />
        ))}
      </div>
      {activeMark && peekY && activeIndex >= 0 ? (
        <ChangePeek
          hunk={activeMark.hunk}
          index={activeIndex}
          total={hunks.length}
          maxHeight={peekY.maxHeight}
          anchor={{
            top: peekY.top,
            left:
              surface === "source"
                ? Math.min(activeMark.left - clip.left + CHANGE_BAR_HIT + 8, Math.max(8, clip.width - 536))
                : Math.max(8, activeMark.left - clip.left - 528)
          }}
          onClose={() => setActiveId(null)}
          onStep={jump}
          onRevert={revert}
        />
      ) : null}
    </div>
  );
}
