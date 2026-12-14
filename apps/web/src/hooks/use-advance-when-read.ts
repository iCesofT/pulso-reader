"use client";
import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { trpc } from "@/lib/trpc";

// Tras un "marcar leídas" masivo: si la vista actual (categoría o fuente) ya no tiene
// pendientes, salta a la siguiente con pendientes en el orden del sidebar (dando la
// vuelta). En una fuente, solo busca entre las fuentes de su misma categoría. Si no
// hay ninguna, se queda donde está.
export function useAdvanceWhenRead() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const utils = trpc.useUtils();

  return useCallback(async () => {
    if (pathname !== "/") return;
    const feedId = Number(params.get("feedId")) || undefined;
    const categoryId = Number(params.get("categoryId")) || undefined;
    if (!feedId && !categoryId) return;

    const [counts, feeds, categories] = await Promise.all([
      utils.articles.unreadCounts.fetch(undefined, { staleTime: 0 }),
      utils.feeds.list.ensureData(),
      utils.categories.list.ensureData(),
    ]);
    const unread = (id: number) => counts[id] ?? 0;
    const nextAfter = <T,>(list: T[], index: number, pending: (x: T) => boolean) => {
      for (let i = 1; i < list.length; i++) {
        const x = list[(index + i) % list.length];
        if (pending(x)) return x;
      }
      return undefined;
    };

    if (feedId) {
      if (unread(feedId) > 0) return;
      const current = feeds.find((f) => f.id === feedId);
      if (!current) return;
      const siblings = feeds.filter((f) => f.categoryId === current.categoryId);
      const next = nextAfter(siblings, siblings.indexOf(current), (f) => unread(f.id) > 0);
      if (next) router.push(`/?feedId=${next.id}`);
      return;
    }

    const catUnread = (id: number) => feeds.filter((f) => f.categoryId === id).reduce((s, f) => s + unread(f.id), 0);
    if (catUnread(categoryId!) > 0) return;
    const index = categories.findIndex((c) => c.id === categoryId);
    if (index === -1) return;
    const next = nextAfter(categories, index, (c) => catUnread(c.id) > 0);
    if (next) router.push(`/?categoryId=${next.id}`);
  }, [pathname, params, router, utils]);
}
