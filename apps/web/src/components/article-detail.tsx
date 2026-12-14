"use client";
import DOMPurify from "isomorphic-dompurify";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export function ArticleDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const utils = trpc.useUtils();
  const { data: article } = trpc.articles.getById.useQuery({ id });
  const markRead = trpc.articles.markRead.useMutation({
    onSuccess: () => utils.articles.invalidate(),
  });
  const saveArticle = trpc.bookmarks.saveFromArticle.useMutation({
    onSuccess: () => utils.articles.invalidate(),
    onError: (e) => alert(`No se pudo guardar: ${e.message}`),
  });

  const toggleReadLater = trpc.articles.toggleReadLater.useMutation({
    onSuccess: () => utils.articles.invalidate(),
    onError: (e) => alert(`No se pudo añadir a Leer después: ${e.message}`),
  });

  // Marcar como leída al cerrar, no al abrir.
  const close = () => {
    if (article && !article.read) markRead.mutate({ ids: [article.id] });
    onClose();
  };

  if (!article) return null;

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="h-[85vh] grid-rows-[auto_auto_1fr_auto] overflow-hidden sm:max-w-3xl">
        <DialogTitle className="pr-8 text-base leading-snug">{article.title}</DialogTitle>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={article.readLaterAt ? "default" : "outline"}
            disabled={toggleReadLater.isPending}
            onClick={() => toggleReadLater.mutate({ id: article.id })}
          >
            {article.readLaterAt ? "En lista ✓" : "Leer después"}
          </Button>
          <Button
            size="sm"
            variant={article.bookmarked ? "default" : "outline"}
            disabled={article.bookmarked || saveArticle.isPending}
            onClick={() => saveArticle.mutate({ articleId: article.id })}
          >
            {article.bookmarked ? "Guardado ✓" : "Guardar"}
          </Button>
        </div>
        <div
          className="prose prose-sm max-w-none overflow-hidden [mask-image:linear-gradient(to_bottom,black_85%,transparent)]"
          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(article.summaryHtml ?? "") }}
        />
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={close}>Cerrar</Button>
          <Button size="sm" render={<a href={article.link} target="_blank" rel="noopener noreferrer" />}>
            Ir a la noticia
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
