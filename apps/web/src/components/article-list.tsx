"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { ArticleListItem } from "./article-list-item";
import { useScrollReadTracking } from "@/hooks/use-scroll-read";
import { useAdvanceWhenRead } from "@/hooks/use-advance-when-read";

export function ArticleList({
  feedId, categoryId, onOpen,
}: { feedId?: number; categoryId?: number; onOpen: (id: number) => void }) {
  const utils = trpc.useUtils();
  const advanceWhenRead = useAdvanceWhenRead();
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } = trpc.articles.listUnread.useInfiniteQuery(
    { feedId, categoryId, limit: 30 },
    { getNextPageParam: (last) => last.nextCursor ?? undefined }
  );
  const saveArticle = trpc.bookmarks.saveFromArticle.useMutation({
    onSuccess: () => utils.articles.listUnread.invalidate(),
    onError: (e) => alert(`No se pudo guardar: ${e.message}`),
  });
  const unsaveArticle = trpc.bookmarks.unsaveFromArticle.useMutation({
    onSuccess: () => { utils.articles.invalidate(); utils.bookmarks.count.invalidate(); },
  });
  const toggleReadLater = trpc.articles.toggleReadLater.useMutation({
    onSuccess: () => utils.articles.invalidate(),
    onError: (e) => alert(`No se pudo añadir a Leer después: ${e.message}`),
  });
  const markFeedRead = trpc.articles.markFeedRead.useMutation({
    onSuccess: async () => { await utils.articles.invalidate(); await advanceWhenRead(); },
  });
  const { data: feeds } = trpc.feeds.list.useQuery();
  const feedNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const feed of feeds ?? []) map.set(feed.id, feed.name);
    return map;
  }, [feeds]);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage) fetchNextPage();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Articles marked read stay listed (greyed) until the list unmounts (page's `key`
  // changes on category/feed switch). `kept` snapshots every article ever loaded,
  // since refetches drop read ones; `readIds` overrides the read state locally.
  const [kept, setKept] = useState<Map<number, NonNullable<typeof data>["pages"][number]["items"][number]>>(new Map());
  const [readIds, setReadIds] = useState<Set<number>>(new Set());
  const keptRef = useRef(kept);
  keptRef.current = kept;
  useEffect(() => {
    const fresh = data?.pages.flatMap((p) => p.items) ?? [];
    // Kept articles missing from a refetch were marked read elsewhere (bulk "mark read" menus).
    const freshIds = new Set(fresh.map((a) => a.id));
    setReadIds((prev) => {
      let next: Set<number> | null = null;
      for (const id of keptRef.current.keys()) {
        if (!freshIds.has(id) && !prev.has(id)) (next ??= new Set(prev)).add(id);
      }
      return next ?? prev;
    });
    setKept((prev) => {
      if (fresh.every((a) => prev.has(a.id))) return prev;
      const next = new Map(prev);
      for (const a of fresh) next.set(a.id, a);
      return next;
    });
  }, [data]);
  const items = useMemo(
    () => [...kept.values()].sort((a, b) =>
      (b.publishedAt?.getTime() ?? -Infinity) - (a.publishedAt?.getTime() ?? -Infinity) || b.id - a.id),
    [kept]
  );
  const setRead = useCallback((id: number, read: boolean) =>
    setReadIds((prev) => {
      const next = new Set(prev);
      if (read) next.add(id); else next.delete(id);
      return next;
    }), []);
  const markCategoryRead = trpc.articles.markCategoryRead.useMutation({
    onSuccess: async () => { await utils.articles.invalidate(); await advanceWhenRead(); },
  });
  const markRead = trpc.articles.markRead.useMutation();
  const markUnread = trpc.articles.markUnread.useMutation();

  useScrollReadTracking(
    containerRef,
    items.map((a) => a.id),
    (id) => setRead(id, true)
  );

  return (
    <div className="h-full flex flex-col">
      {feedId != null && (
        <div className="shrink-0 flex items-center gap-2 border-b bg-background p-2 text-sm">
          <span className="text-muted-foreground">Marcar como leídas:</span>
          {([["Todas", undefined], ["Más de 1 día", 1], ["Más de 1 semana", 7]] as const).map(([label, days]) => (
            <Button key={label} size="sm" variant="outline" disabled={markFeedRead.isPending}
              onClick={() => markFeedRead.mutate({ feedId, olderThanDays: days })}>
              {label}
            </Button>
          ))}
        </div>
      )}
    <div id="article-list-scroll" ref={containerRef} className="flex-1 min-h-0 overflow-y-auto">
      {items.map((a) => (
        <div key={a.id} data-article-id={a.id}>
          <ArticleListItem
            feedName={(a.feedId != null && feedNameById.get(a.feedId)) || String(a.feedId ?? "")}
            title={a.title}
            url={a.link}
            publishedAt={a.publishedAt}
            bookmarked={a.bookmarked}
            readLater={a.readLaterAt != null}
            read={readIds.has(a.id)}
            onToggleRead={() => {
              const read = !readIds.has(a.id);
              setRead(a.id, read);
              if (read) markRead.mutate({ ids: [a.id] }); else markUnread.mutate({ id: a.id });
            }}
            isSaving={saveArticle.isPending || unsaveArticle.isPending}
            onClick={() => { setRead(a.id, true); onOpen(a.id); }}
            onSave={() => a.bookmarked ? unsaveArticle.mutate({ articleId: a.id }) : saveArticle.mutate({ articleId: a.id })}
            onToggleReadLater={() => toggleReadLater.mutate({ id: a.id })}
          />
        </div>
      ))}
      <div ref={sentinelRef} className="h-4" />
      {items.length === 0 && <p className="p-6 text-muted-foreground">Sin noticias pendientes.</p>}
    </div>
    {(feedId != null || categoryId != null) && (
      <div className="shrink-0 border-t bg-background p-2 flex justify-center">
        <Button size="sm" disabled={markCategoryRead.isPending || markFeedRead.isPending}
          onClick={() => feedId != null ? markFeedRead.mutate({ feedId }) : markCategoryRead.mutate({ categoryId: categoryId! })}>
          Marcar todas como leídas
        </Button>
      </div>
    )}
    </div>
  );
}
