"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { SearchBox } from "@/components/search-box";
import { useAdvanceWhenRead } from "@/hooks/use-advance-when-read";

const item = "px-2 py-1 rounded border-l-[3px] border-transparent hover:bg-[var(--violeta-activo)]";
const itemActive = "bg-[var(--violeta-activo)] border-[var(--ambar)] font-medium text-white";

export function Sidebar() {
  const pathname = usePathname();
  const nav = (href: string) => cn(item, pathname === href ? itemActive : "text-[var(--lavanda-niebla)] hover:text-white");
  const [collapsed, setCollapsed] = useState(false);
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const { data: categories = [] } = trpc.categories.list.useQuery();
  const { data: feeds = [] } = trpc.feeds.list.useQuery();
  const { data: unreadCounts = {} } = trpc.articles.unreadCounts.useQuery();
  const { data: readLaterCount = 0 } = trpc.articles.readLaterCount.useQuery();
  // Bookmarks are created asynchronously by the worker, so poll to pick them up.
  const { data: savedCount = 0 } = trpc.bookmarks.count.useQuery(undefined, { refetchInterval: 30_000 });
  const utils = trpc.useUtils();
  const advanceWhenRead = useAdvanceWhenRead();
  const markCategoryRead = trpc.articles.markCategoryRead.useMutation({
    onSuccess: async () => { await utils.articles.invalidate(); await advanceWhenRead(); },
  });

  if (collapsed) {
    return (
      <div className="w-12 shrink-0 h-screen flex flex-col items-center py-3 bg-sidebar text-sidebar-foreground">
        <Button variant="ghost" size="icon" className="text-[var(--lavanda-niebla)] hover:bg-[var(--violeta-activo)] hover:text-white" onClick={() => setCollapsed(false)}>»</Button>
      </div>
    );
  }

  return (
    <div className="w-64 shrink-0 h-screen overflow-y-auto py-3 px-2 flex flex-col gap-3 bg-sidebar text-sidebar-foreground">
      <div className="flex items-center justify-between px-2">
        <span className="font-semibold text-white">Pulso Reader</span>
        <Button variant="ghost" size="icon" className="text-[var(--lavanda-niebla)] hover:bg-[var(--violeta-activo)] hover:text-white" onClick={() => setCollapsed(true)}>«</Button>
      </div>
      <SearchBox />
      <nav className="flex flex-col gap-1 text-sm">
        <Link className={nav("/")} href="/">Todo</Link>
        <Link className={cn(nav("/reading-list"), "flex justify-between")} href="/reading-list">
          <span>Leer después</span>
          {readLaterCount > 0 && <span className="text-xs text-[var(--lavanda-niebla)]">{readLaterCount}</span>}
        </Link>
        <Link className={cn(nav("/saved"), "flex justify-between")} href="/saved">
          <span>Guardados</span>
          {savedCount > 0 && <span className="text-xs text-[var(--lavanda-niebla)]">{savedCount}</span>}
        </Link>
        <Link className={nav("/chat")} href="/chat">Preguntar</Link>
      </nav>
      <div className="text-xs uppercase text-[var(--lavanda-niebla)] px-2 mt-2">Categorías</div>
      <nav className="flex flex-col gap-1 text-sm">
        {categories.map((cat) => {
          const catFeeds = feeds.filter((f) => f.categoryId === cat.id);
          const total = catFeeds.reduce((s, f) => s + (unreadCounts[f.id] ?? 0), 0);
          const isClosed = !opened.has(cat.id);
          return (
          <div key={cat.id}>
            <div className="flex items-center rounded hover:bg-[var(--violeta-activo)]">
              <button
                type="button"
                aria-expanded={!isClosed}
                aria-label={isClosed ? "Expandir" : "Colapsar"}
                className="px-2 py-1 text-[var(--lavanda-niebla)] hover:text-white"
                onClick={() => setOpened((prev) => { const n = new Set(prev); if (n.has(cat.id)) n.delete(cat.id); else n.add(cat.id); return n; })}
              >
                {isClosed ? "▸" : "▾"}
              </button>
              <Link href={`/?categoryId=${cat.id}`} className="flex flex-1 justify-between py-1 pr-2 font-medium text-white">
                <span>{cat.name}</span>
                {total > 0 && <span className="text-xs text-[var(--lavanda-niebla)]">{total}</span>}
              </Link>
              <button
                type="button"
                title="Marcar todas como leídas"
                aria-label={`Marcar todas como leídas en ${cat.name}`}
                disabled={total === 0 || markCategoryRead.isPending}
                className="px-2 py-1 text-[var(--lavanda-niebla)] hover:text-white disabled:opacity-30"
                onClick={() => markCategoryRead.mutate({ categoryId: cat.id })}
              >
                ✓
              </button>
            </div>
            {!isClosed && catFeeds.map((f) => (
              <Link key={f.id} href={`/?feedId=${f.id}`} className="flex justify-between px-4 py-1 rounded text-[var(--lavanda-niebla)] hover:bg-[var(--violeta-activo)] hover:text-white">
                <span>{f.lastError && <span className="inline-block size-1.5 rounded-full bg-[var(--rojo)] mr-1.5 align-middle" title="Error" />}{f.name}</span>
                {unreadCounts[f.id] > 0 && <span className="text-xs text-[var(--lavanda-niebla)]">{unreadCounts[f.id]}</span>}
              </Link>
            ))}
          </div>
          );
        })}
        {feeds.filter((f) => f.categoryId === null).length > 0 && (
          <div>
            <div className="px-2 py-1 font-medium text-[var(--lavanda-niebla)]">Sin categoría</div>
            {feeds.filter((f) => f.categoryId === null).map((f) => (
              <Link key={f.id} href={`/?feedId=${f.id}`} className="flex justify-between px-4 py-1 rounded text-[var(--lavanda-niebla)] hover:bg-[var(--violeta-activo)] hover:text-white">
                <span>{f.lastError && <span className="inline-block size-1.5 rounded-full bg-[var(--rojo)] mr-1.5 align-middle" title="Error" />}{f.name}</span>
                {unreadCounts[f.id] > 0 && <span className="text-xs text-[var(--lavanda-niebla)]">{unreadCounts[f.id]}</span>}
              </Link>
            ))}
          </div>
        )}
      </nav>
      <div className="mt-auto flex flex-col gap-1 text-sm border-t border-[var(--violeta-activo)] pt-2">
        <Link className={nav("/feeds")} href="/feeds">Fuentes</Link>
        <Link className={nav("/categories")} href="/categories">Categorías</Link>
        <Link className={nav("/languages")} href="/languages">Idiomas</Link>
        <Link className={nav("/settings")} href="/settings">Ajustes</Link>
      </div>
    </div>
  );
}
