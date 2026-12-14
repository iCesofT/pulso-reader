"use client";
import { useEffect, useRef } from "react";
import { trpc } from "@/lib/trpc";

export function useScrollReadTracking(containerRef: React.RefObject<HTMLElement | null>, itemIds: number[], onMarked?: (id: number) => void) {
  const onMarkedRef = useRef(onMarked);
  useEffect(() => {
    onMarkedRef.current = onMarked;
  });
  const markRead = trpc.articles.markRead.useMutation();
  // Keep the latest mutation in a ref so `flush` (called from effect cleanups that
  // may have been set up on an earlier render) always uses the current mutate fn
  // without needing `markRead` in any dependency array.
  const markReadRef = useRef(markRead);
  useEffect(() => {
    markReadRef.current = markRead;
  });

  const pending = useRef<Set<number>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const observedIds = useRef<Set<number>>(new Set());

  const flush = () => {
    if (pending.current.size === 0) return;
    const ids = Array.from(pending.current);
    pending.current.clear();
    markReadRef.current.mutate({ ids });
  };

  // Create one IntersectionObserver for the lifetime of the container. This is
  // intentionally NOT re-created when `itemIds` changes (e.g. on every infinite-scroll
  // page load): tearing it down and recreating it on each page load would cause
  // IntersectionObserver's "initial callback on observe()" behavior to re-fire for
  // every already-off-screen (already-read) article every time, sending redundant
  // markRead calls for the same ids on each subsequent page load.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observedIdsSet = observedIds.current;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const rect = entry.boundingClientRect;
          const rootRect = entry.rootBounds;
          // scrolled past: bottom edge of item is above the top of the scroll container
          if (rootRect && rect.bottom < rootRect.top && !entry.isIntersecting) {
            const id = Number((entry.target as HTMLElement).dataset.articleId);
            if (Number.isFinite(id)) {
              pending.current.add(id);
              onMarkedRef.current?.(id);
            }
          }
        }
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(flush, 2000);
      },
      { root: container, threshold: 0 }
    );
    observerRef.current = observer;

    return () => {
      observer.disconnect();
      observerRef.current = null;
      observedIdsSet.clear();
      if (timer.current) clearTimeout(timer.current);
      flush();
    };
  }, [containerRef]);

  // Attach the (already-created) observer to newly-rendered [data-article-id] nodes
  // whenever the item list changes, without disturbing nodes already being observed.
  useEffect(() => {
    const container = containerRef.current;
    const observer = observerRef.current;
    if (!container || !observer) return;

    const nodes = container.querySelectorAll<HTMLElement>("[data-article-id]");
    nodes.forEach((n) => {
      const id = Number(n.dataset.articleId);
      if (!Number.isFinite(id) || observedIds.current.has(id)) return;
      observedIds.current.add(id);
      observer.observe(n);
    });
  }, [containerRef, itemIds.join(",")]);
}
