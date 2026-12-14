"use client";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { CheckCheck, RefreshCw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { useAdvanceWhenRead } from "@/hooks/use-advance-when-read";

const TITLES: Record<string, string> = {
  "/reading-list": "Leer después",
  "/saved": "Guardados",
  "/feeds": "Fuentes RSS",
  "/categories": "Categorías",
  "/languages": "Idiomas",
  "/settings": "Ajustes",
};

function Title() {
  const pathname = usePathname();
  const params = useSearchParams();
  const { data: categories = [] } = trpc.categories.list.useQuery();
  const { data: feeds = [] } = trpc.feeds.list.useQuery();
  let title = TITLES[pathname];
  if (!title && pathname === "/") {
    const feedId = Number(params.get("feedId"));
    const categoryId = Number(params.get("categoryId"));
    const feed = feedId ? feeds.find((f) => f.id === feedId) : undefined;
    const cat = categoryId ? categories.find((c) => c.id === categoryId) : undefined;
    title = feed ? `${cat?.name ?? categories.find((c) => c.id === feed.categoryId)?.name ?? "Fuente"} › ${feed.name}` : cat ? cat.name : "Todo";
  }
  return <>{title ?? ""}</>;
}

// Server-side refresh skips articles whose link or normalized title already exist (dedupe).
function RefreshButton() {
  const params = useSearchParams();
  const categoryId = Number(params.get("categoryId")) || undefined;
  const feedId = Number(params.get("feedId")) || undefined;
  const utils = trpc.useUtils();
  const refresh = trpc.feeds.refresh.useMutation({
    onSuccess: () => { utils.feeds.list.invalidate(); utils.articles.invalidate(); },
    onError: (e) => alert(`No se pudo actualizar: ${e.message}`),
  });
  return (
    <Button type="button" variant="outline" size="sm" disabled={refresh.isPending} onClick={() => refresh.mutate({ categoryId, feedId })}
      title={refresh.data ? `Última: ${refresh.data.added} nuevas, ${refresh.data.removed} duplicadas eliminadas, ${refresh.data.failed} fallos` : "Descargar noticias nuevas (sin duplicadas)"}>
      <RefreshCw className={refresh.isPending ? "animate-spin" : ""} />
      {refresh.isPending ? "Actualizando…" : "Actualizar"}
    </Button>
  );
}

const MARK_OPTIONS = [
  { label: "Todas", days: undefined },
  { label: "Más de 1 día", days: 1 },
  { label: "Más de 1 semana", days: 7 },
];

function MarkReadButtons() {
  const params = useSearchParams();
  const categoryId = Number(params.get("categoryId")) || undefined;
  const feedId = Number(params.get("feedId")) || undefined;
  const utils = trpc.useUtils();
  const advanceWhenRead = useAdvanceWhenRead();
  const markAll = trpc.articles.markAllRead.useMutation({
    onSuccess: async () => { await utils.articles.invalidate(); await advanceWhenRead(); },
    onError: (e) => alert(`No se pudo marcar como leídas: ${e.message}`),
  });
  return (
    <div className="flex items-center gap-2">
      <span className="flex items-center gap-1 text-xs font-normal normal-case tracking-normal text-muted-foreground">
        <CheckCheck className="size-4" />
        Marcar leídas:
      </span>
      {MARK_OPTIONS.map(({ label, days }) => (
        <Button key={label} type="button" variant="outline" size="sm" disabled={markAll.isPending}
          className="normal-case tracking-normal"
          onClick={() => markAll.mutate({ olderThanDays: days, categoryId, feedId })}>
          {label}
        </Button>
      ))}
    </div>
  );
}

// Solo en "Todo" y vistas de categoría (no en fuente, guardados, ajustes…).
function Actions() {
  const pathname = usePathname();
  const params = useSearchParams();
  if (pathname !== "/" || params.get("feedId")) return null;
  return <><MarkReadButtons /><RefreshButton /></>;
}

export function SectionHeader() {
  return (
    <header className="shrink-0 flex items-center justify-between border-b bg-background px-6 py-3 text-sm font-semibold uppercase tracking-wide">
      <Suspense fallback={null}><Title /></Suspense>
      <div className="flex items-center gap-2">
        <Suspense fallback={null}><Actions /></Suspense>
      </div>
    </header>
  );
}
