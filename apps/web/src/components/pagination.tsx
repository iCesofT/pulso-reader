import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function Pagination({
  page, pages, onPage,
}: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  const arrow = (disabled: boolean) =>
    cn(
      "rounded p-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
      disabled ? "text-[var(--arena)] cursor-not-allowed" : "text-[var(--verde-azulado)] hover:bg-[var(--verde-azulado-claro)]"
    );
  return (
    <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
      <button type="button" aria-label="Página anterior" disabled={page <= 1} onClick={() => onPage(page - 1)} className={arrow(page <= 1)}>
        <ChevronLeft className="size-4" />
      </button>
      <span>{page} / {pages}</span>
      <button type="button" aria-label="Página siguiente" disabled={page >= pages} onClick={() => onPage(page + 1)} className={arrow(page >= pages)}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}
