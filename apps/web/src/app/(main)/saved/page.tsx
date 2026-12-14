"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { BookmarkCard } from "@/components/bookmark-card";
import { BookmarkRow } from "@/components/bookmark-row";
import { BookmarkDetail } from "@/components/bookmark-detail";
import { AddUrlDialog } from "@/components/add-url-dialog";
import { CsvButtons } from "@/components/csv-buttons";
import { SearchBox } from "@/components/search-box";

function SavedPageContent() {
  const params = useSearchParams();
  const [view, setView] = useState<"grid" | "list">("grid");
  const [openId, setOpenId] = useState<number | null>(null);
  const [categoryId, setCategoryId] = useState<string>("");
  const [tag, setTag] = useState<string>("");
  const { data: tags = [] } = trpc.bookmarks.listTags.useQuery();
  const { data: categories = [] } = trpc.categories.list.useQuery();
  const { data } = trpc.bookmarks.list.useQuery({ limit: 60, categoryId: categoryId ? Number(categoryId) : undefined, tag: tag || undefined });
  const items = data?.items ?? [];
  const utils = trpc.useUtils();
  const importCsv = trpc.bookmarks.importCsv.useMutation({ onSuccess: () => utils.bookmarks.list.invalidate() });

  // Supports deep-linking straight to a bookmark from search results
  // (/saved?bookmarkId=123) — BookmarkDetail fetches by id independently of
  // the list above, so this works even under a different category filter.
  useEffect(() => {
    const bookmarkId = params.get("bookmarkId");
    if (bookmarkId) setOpenId(Number(bookmarkId));
  }, [params]);

  return (
    <div className="p-6 space-y-4">
      <div className="flex justify-between items-center">
        <h1 className="text-xl font-semibold">Guardados</h1>
        <div className="flex gap-2 items-center">
          <SearchBox defaultScope="saved" />
          <select className="border rounded px-2 h-8 text-sm" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Todas las categorías</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="border rounded px-2 h-8 text-sm" value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">Todos los tags</option>
            {tags.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <Button variant={view === "grid" ? "default" : "outline"} size="sm" onClick={() => setView("grid")}>Tarjetas</Button>
          <Button variant={view === "list" ? "default" : "outline"} size="sm" onClick={() => setView("list")}>Lista</Button>
          <CsvButtons
            filename="guardados.csv"
            fetchCsv={() => utils.bookmarks.exportCsv.fetch()}
            importCsv={(csv) => importCsv.mutateAsync({ csv })}
          />
          <AddUrlDialog />
        </div>
      </div>
      {view === "grid" ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {items.map((b) => (
            <BookmarkCard key={b.id} title={b.title} url={b.url} excerpt={b.excerpt} leadImageUrl={b.leadImageUrl} siteName={b.siteName} tags={b.tags} onClick={() => setOpenId(b.id)} />
          ))}
        </div>
      ) : (
        <div>
          {items.map((b) => <BookmarkRow key={b.id} title={b.title} url={b.url} siteName={b.siteName} createdAt={b.createdAt} onClick={() => setOpenId(b.id)} />)}
        </div>
      )}
      {items.length === 0 && <p className="text-muted-foreground">Nada guardado todavía.</p>}
      {openId && <BookmarkDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

export default function SavedPage() {
  return (
    <Suspense fallback={null}>
      <SavedPageContent />
    </Suspense>
  );
}
