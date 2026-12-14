"use client";
import { useMemo, useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SortHead, type SortDir } from "@/components/sort-head";
import { CsvButtons } from "@/components/csv-buttons";
import { Pagination } from "@/components/pagination";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function FeedsPage() {
  const utils = trpc.useUtils();
  const { data: feeds = [] } = trpc.feeds.list.useQuery();
  const { data: categories = [] } = trpc.categories.list.useQuery();
  const { data: languages = [] } = trpc.languages.list.useQuery();
  const enabledLanguages = languages.filter((l) => l.enabled);
  const create = trpc.feeds.create.useMutation({
    onSuccess: () => utils.feeds.list.invalidate(),
    onError: (e) => alert(`No se pudo crear la fuente: ${e.message}`),
  });
  const setActive = trpc.feeds.setActive.useMutation({ onSuccess: () => utils.feeds.list.invalidate() });
  const remove = trpc.feeds.delete.useMutation({ onSuccess: () => utils.feeds.list.invalidate() });
  const importCsv = trpc.feeds.importCsv.useMutation({ onSuccess: () => utils.feeds.list.invalidate() });
  const refresh = trpc.feeds.refresh.useMutation({
    onSuccess: () => { utils.feeds.list.invalidate(); utils.articles.invalidate(); },
    onError: (e) => alert(`No se pudo refrescar: ${e.message}`),
  });
  const restoreUnread = trpc.articles.restoreAllUnread.useMutation();
  const [restoring, setRestoring] = useState(false);
  async function restoreAll() {
    if (!confirm("¿Marcar TODAS las noticias como no leídas y volver a descargar las de todas las fuentes?")) return;
    setRestoring(true);
    try {
      const r = await restoreUnread.mutateAsync();
      const d = await refresh.mutateAsync();
      alert(`${r.updated} noticias restauradas como no leídas, ${d.added} descargadas de nuevo.`);
    } catch (e) {
      alert(`No se pudo recuperar: ${e instanceof Error ? e.message : e}`);
    } finally {
      setRestoring(false);
    }
  }
  const update = trpc.feeds.update.useMutation({
    onSuccess: () => utils.feeds.list.invalidate(),
    onError: (e) => alert(`No se pudo actualizar la fuente: ${e.message}`),
  });

  const [sortKey, setSortKey] = useState<"name" | "url" | "language">("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;
  const sorted = useMemo(() => {
    const k = sortKey;
    const out = [...feeds].sort((a, b) => a[k].localeCompare(b[k]));
    return sortDir === "asc" ? out : out.reverse();
  }, [feeds, sortKey, sortDir]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const visible = sorted.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const sortBy = (k: typeof sortKey) => {
    if (k === sortKey) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortKey(k); setSortDir("asc"); }
  };
  const head = (k: typeof sortKey, label: string) => (
    <SortHead label={label} active={sortKey === k} dir={sortDir} onSort={() => sortBy(k)} />
  );

  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [language, setLanguage] = useState<string>("");

  return (
    <main className="p-6 max-w-3xl space-y-4">
      <div className="flex justify-between items-center">
        <h1 className="text-xl font-semibold">Fuentes RSS</h1>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
            {refresh.isPending ? "Refrescando…" : "Refrescar fuentes"}
          </Button>
          <Button type="button" variant="outline" disabled={restoring || refresh.isPending} onClick={restoreAll}>
            {restoring ? "Recuperando…" : "Recuperar noticias"}
          </Button>
          <CsvButtons
            filename="fuentes.csv"
            fetchCsv={() => utils.feeds.exportCsv.fetch()}
            importCsv={(csv) => importCsv.mutateAsync({ csv })}
          />
        </div>
      </div>
      <form
        className="flex gap-2 flex-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(
            { name, url, categoryId: categoryId ? Number(categoryId) : null, language: language || undefined },
            { onSuccess: () => { setName(""); setUrl(""); setCategoryId(""); setLanguage(""); } },
          );
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre" required />
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="URL del feed" required />
        <select className="border rounded px-2" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">Sin categoría</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="border rounded px-2" value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="">Idioma: auto</option>
          {enabledLanguages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
        <Button type="submit" disabled={create.isPending}>{create.isPending ? "Comprobando..." : "Añadir"}</Button>
      </form>
      <Table>
        <TableHeader>
          <TableRow>{head("name", "Nombre")}{head("url", "URL")}<TableHead>Categoría</TableHead>{head("language", "Idioma")}<TableHead>Activa</TableHead><TableHead /></TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((f) => (
            <TableRow key={f.id}>
              <TableCell>
                <Input
                  defaultValue={f.name}
                  className="h-8"
                  onBlur={(e) => {
                    const value = e.target.value.trim();
                    if (value && value !== f.name) {
                      update.mutate({ id: f.id, name: value, url: f.url, categoryId: f.categoryId, language: f.language });
                    }
                  }}
                />
                {f.lastError && <span className="ml-2 text-[var(--rojo)] text-xs">error</span>}
              </TableCell>
              <TableCell className="text-xs text-muted-foreground">
                <Input
                  defaultValue={f.url}
                  className="h-8"
                  onBlur={(e) => {
                    const value = e.target.value.trim();
                    if (value && value !== f.url) {
                      update.mutate({ id: f.id, name: f.name, url: value, categoryId: f.categoryId, language: f.language });
                    }
                  }}
                />
              </TableCell>
              <TableCell>
                <select
                  className="border rounded px-2 h-8"
                  value={f.categoryId ?? ""}
                  onChange={(e) => update.mutate({ id: f.id, name: f.name, url: f.url, categoryId: e.target.value ? Number(e.target.value) : null, language: f.language })}
                >
                  <option value="">Sin categoría</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </TableCell>
              <TableCell>
                <select
                  className="border rounded px-2 h-8"
                  value={f.language}
                  onChange={(e) => update.mutate({ id: f.id, name: f.name, url: f.url, categoryId: f.categoryId, language: e.target.value })}
                >
                  {languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                </select>
              </TableCell>
              <TableCell>
                <Switch checked={f.active} onCheckedChange={(v) => setActive.mutate({ id: f.id, active: v })} />
              </TableCell>
              <TableCell>
                <Button variant="destructive" size="sm" onClick={() => confirm("¿Borrar fuente? Se eliminarán sus noticias no guardadas.") && remove.mutate({ id: f.id })}>
                  Borrar
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pagination page={current} pages={pages} onPage={setPage} />
    </main>
  );
}
