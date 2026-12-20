"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/** Horizontal ribbon strip with hidden native scrollbars and edge buttons when it overflows. */
export function RibbonScroller({
  children,
  className,
  testId
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const node = scrollerRef.current;
    if (!node) return;
    const max = node.scrollWidth - node.clientWidth;
    setOverflow({
      left: node.scrollLeft > 2,
      right: max - node.scrollLeft > 2
    });
  }, []);

  useEffect(() => {
    const node = scrollerRef.current;
    if (!node) return;
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
    node.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const onWheel = (event: WheelEvent) => {
      if (node.scrollWidth <= node.clientWidth) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      event.preventDefault();
      node.scrollLeft += event.deltaY;
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    const mutations = new MutationObserver(() => {
      observer.disconnect();
      observer.observe(node);
      for (const child of node.children) observer.observe(child);
      update();
    });
    mutations.observe(node, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      mutations.disconnect();
      node.removeEventListener("scroll", update);
      node.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", update);
    };
  }, [update]);

  const scrollBy = (direction: -1 | 1) => {
    const node = scrollerRef.current;
    if (!node) return;
    node.scrollBy({ left: direction * Math.max(120, node.clientWidth * 0.6), behavior: "smooth" });
  };

  return (
    <div className="relative min-w-0 w-full overflow-x-hidden" data-testid={testId}>
      {overflow.left ? (
        <button
          type="button"
          aria-label="Scroll ribbon left"
          className="ribbon-scroll-btn ribbon-scroll-left absolute inset-y-0 left-0 z-10 flex w-7 items-center justify-center"
          onClick={() => scrollBy(-1)}
        >
          <ChevronLeft size={16} />
        </button>
      ) : null}
      <div
        ref={scrollerRef}
        className={`flex min-w-0 items-center overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 ${className ?? ""}`}
      >
        {children}
      </div>
      {overflow.right ? (
        <button
          type="button"
          aria-label="Scroll ribbon right"
          className="ribbon-scroll-btn ribbon-scroll-right absolute inset-y-0 right-0 z-10 flex w-7 items-center justify-center"
          onClick={() => scrollBy(1)}
        >
          <ChevronRight size={16} />
        </button>
      ) : null}
    </div>
  );
}
