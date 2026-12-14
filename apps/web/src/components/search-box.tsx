"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { trpc } from "@/lib/trpc";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type Scope = "all" | "unread" | "saved";

const SCOPE_LABELS: Record<Scope, string> = {
  all: "Todo",
  unread: "No leídas",
  saved: "Guardadas",
};

export function SearchBox({ defaultScope = "all" }: { defaultScope?: Scope }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope>(defaultScope);
  const { data } = trpc.search.query.useQuery({ q, scope }, { enabled: q.length > 1 });

  function openArticle(id: number) {
    setQ("");
    router.push(`/?articleId=${id}`);
  }

  function openBookmark(id: number) {
    setQ("");
    router.push(`/saved?bookmarkId=${id}`);
  }

  return (
    <div className="relative px-2 w-full">
      <div className="flex gap-1 mb-1">
        {(Object.keys(SCOPE_LABELS) as Scope[]).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setScope(s)}
            className={cn(
              "text-xs px-2 py-0.5 rounded border border-[var(--violeta-activo)]",
              scope === s ? "bg-[var(--violeta-activo)] text-white font-medium" : "text-[var(--lavanda-niebla)] hover:text-white"
            )}
          >
            {SCOPE_LABELS[s]}
          </button>
        ))}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--verde-azulado)]" />
        <Input className="bg-white pl-8 text-foreground" placeholder="Buscar..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {q.length > 1 && data && (
        <div className="absolute z-10 mt-1 w-full bg-card text-foreground border rounded shadow-lg max-h-80 overflow-y-auto text-sm">
          {data.articles.length === 0 && data.bookmarks.length === 0 && (
            <div className="p-3 text-muted-foreground">Sin resultados</div>
          )}
          {data.articles.map((a) => (
            <button
              key={`a-${a.id}`}
              type="button"
              onClick={() => openArticle(a.id)}
              className="w-full text-left px-3 py-2 border-b hover:bg-accent"
            >
              <span className="text-xs text-muted-foreground">No leída</span> · {a.title}
            </button>
          ))}
          {data.bookmarks.map((b) => (
            <button
              key={`b-${b.id}`}
              type="button"
              onClick={() => openBookmark(b.id)}
              className="w-full text-left px-3 py-2 border-b hover:bg-accent"
            >
              <span className="text-xs text-muted-foreground">Guardada</span> · {b.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
