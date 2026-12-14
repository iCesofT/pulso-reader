"use client";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TagInput } from "@/components/tag-input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function AddUrlDialog() {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const utils = trpc.useUtils();
  const { data: knownTags = [] } = trpc.bookmarks.listTags.useQuery();
  const saveFromUrl = trpc.bookmarks.saveFromUrl.useMutation({
    onSuccess: () => { utils.bookmarks.list.invalidate(); setOpen(false); setUrl(""); setTags([]); utils.bookmarks.listTags.invalidate(); },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm">Añadir URL</Button>} />
      <DialogContent>
        <DialogHeader><DialogTitle>Guardar página por URL</DialogTitle></DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => { e.preventDefault(); saveFromUrl.mutate({ url, tags }); }}
        >
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." required />
          <TagInput value={tags} onChange={setTags} suggestions={knownTags} />
          <Button type="submit" disabled={saveFromUrl.isPending}>Guardar</Button>
        </form>
        {saveFromUrl.error && <p className="text-sm text-destructive">{saveFromUrl.error.message}</p>}
      </DialogContent>
    </Dialog>
  );
}
