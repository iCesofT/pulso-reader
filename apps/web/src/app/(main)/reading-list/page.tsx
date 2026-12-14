"use client";
import { useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import { parseReadLaterImport } from "@pulso/shared/src/read-later-io";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ArticleDetail } from "@/components/article-detail";
import { timeAgo } from "@/lib/time-ago";

export default function ReadingListPage() {
  const [openId, setOpenId] = useState<number | null>(null);
  const utils = trpc.useUtils();
  const { data: items = [] } = trpc.articles.listReadLater.useQuery();
  const { data: feeds = [] } = trpc.feeds.list.useQuery();
  const feedName = (id: number | null) => feeds.find((f) => f.id === id)?.name ?? "";
  const done = () => utils.articles.invalidate();
  const remove = trpc.articles.toggleReadLater.useMutation({ onSuccess: done });
  // While the worker is still resolving a placeholder title, poll so the real one shows up.
  const { data: links = [] } = trpc.articles.listLinks.useQuery(undefined, {
    refetchInterval: (q) => (q.state.data?.some((l) => l.titlePending) ? 15_000 : false),
  });
  const [url, setUrl] = useState("");
  const addLink = trpc.articles.addLink.useMutation({ onSuccess: () => { setUrl(""); done(); } });
  const removeLink = trpc.articles.removeLink.useMutation({ onSuccess: done });
  const fileInput = useRef<HTMLInputElement>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const importItems = trpc.articles.importReadLater.useMutation({
    onSuccess: (r) => {
      setImportMsg(`Importadas ${r.added} páginas${r.skipped ? ` (${r.skipped} ya estaban o repetidas)` : ""}.`);
      done();
    },
    onError: (e) => setImportMsg(`No se pudo importar: ${e.message}`),
  });
  const onImportFile = async (file: File) => {
    setImportMsg(null);
    const items = parseReadLaterImport(await file.text());
    if (!items.length) return setImportMsg("El fichero no contiene ninguna URL http(s).");
    importItems.mutate({ items });
  };
  const exportList = async () => {
    const data = await utils.articles.exportReadLater.fetch();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `leer-despues-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  };
  const save = trpc.bookmarks.saveFromArticle.useMutation({
    onSuccess: done,
    onError: (e) => alert(`No se pudo guardar: ${e.message}`),
  });

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center gap-2">
        <h1 className="flex-1 text-xl font-semibold">Leer después</h1>
        <Button size="sm" variant="outline" onClick={exportList} disabled={items.length === 0 && links.length === 0}>Exportar</Button>
        <Button size="sm" variant="outline" onClick={() => fileInput.current?.click()} disabled={importItems.isPending}>
          {importItems.isPending ? "Importando…" : "Importar"}
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,.txt,.md,.html,.htm,application/json,text/plain,text/html"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void onImportFile(file);
          }}
        />
      </div>
      {importMsg && <p className="text-sm text-muted-foreground">{importMsg}</p>}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addLink.mutate({ url }); }}>
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://... (añadir página para leer después)" required />
        <Button type="submit" disabled={addLink.isPending}>Añadir</Button>
      </form>
      {addLink.error && <p className="text-sm text-destructive">{addLink.error.message}</p>}
      <div>
        {links.map((l) => (
          <div key={`l${l.id}`} className="flex items-center gap-3 border-b px-2 py-2">
            <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex-1 truncate text-sm font-medium hover:underline" title={l.titlePending ? "Obteniendo el título de la página…" : undefined}>
              {l.title ?? l.url}
              {l.titlePending && <span className="ml-2 text-xs font-normal text-muted-foreground">(obteniendo título…)</span>}
            </a>
            <span className="w-12 shrink-0 text-right text-xs text-muted-foreground">{timeAgo(l.createdAt)}</span>
            <Button size="sm" variant="outline" disabled={removeLink.isPending} onClick={() => removeLink.mutate({ id: l.id })}>Quitar</Button>
          </div>
        ))}
        {items.map((a) => (
          <div key={a.id} className="flex items-center gap-3 border-b px-2 py-2">
            <span className="w-32 shrink-0 truncate text-xs text-muted-foreground">{feedName(a.feedId)}</span>
            <button type="button" className="flex-1 truncate text-left text-sm font-medium hover:underline" onClick={() => setOpenId(a.id)}>
              {a.title}
            </button>
            <span className="w-12 shrink-0 text-right text-xs text-muted-foreground">{a.readLaterAt ? timeAgo(a.readLaterAt) : ""}</span>
            <Button size="sm" variant="outline" disabled={remove.isPending} onClick={() => remove.mutate({ id: a.id })}>Quitar</Button>
            <Button size="sm" disabled={a.bookmarked || save.isPending} onClick={() => save.mutate({ articleId: a.id })}>Guardar</Button>
          </div>
        ))}
      </div>
      {items.length === 0 && links.length === 0 && <p className="text-muted-foreground">Nada pendiente de leer.</p>}
      {openId && <ArticleDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
