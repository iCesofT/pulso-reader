"use client";
import DOMPurify from "isomorphic-dompurify";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { TagInput } from "@/components/tag-input";

export function BookmarkDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { data: bookmark } = trpc.bookmarks.getById.useQuery({ id });
  const utils = trpc.useUtils();
  const { data: knownTags = [] } = trpc.bookmarks.listTags.useQuery();
  const setTags = trpc.bookmarks.setTags.useMutation({
    onSuccess: () => {
      utils.bookmarks.getById.invalidate({ id });
      utils.bookmarks.list.invalidate();
      utils.bookmarks.listTags.invalidate();
    },
  });
  const remove = trpc.bookmarks.delete.useMutation({
    onSuccess: () => { utils.bookmarks.list.invalidate(); utils.bookmarks.count.invalidate(); onClose(); },
  });

  if (!bookmark) return null;

  return (
    <div className="fixed inset-0 bg-black/40 flex justify-end z-50" onClick={onClose}>
      <div className="w-full max-w-2xl bg-background h-full overflow-y-auto p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-start">
          <h2 className="text-lg font-semibold">{bookmark.title}</h2>
          <div className="flex gap-2">
            <Button variant="destructive" size="sm" onClick={() => remove.mutate({ id })}>Borrar</Button>
            <Button variant="ghost" size="sm" onClick={onClose}>Cerrar</Button>
          </div>
        </div>
        <a href={bookmark.url} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline">{bookmark.url}</a>
        <TagInput value={bookmark.tags} suggestions={knownTags} onChange={(tags) => setTags.mutate({ id, tags })} />
        <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(bookmark.contentHtml ?? "") }} />
      </div>
    </div>
  );
}
