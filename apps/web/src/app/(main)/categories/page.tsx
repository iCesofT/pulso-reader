"use client";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function CategoriesPage() {
  const utils = trpc.useUtils();
  const { data: categories = [] } = trpc.categories.list.useQuery();
  const create = trpc.categories.create.useMutation({ onSuccess: () => utils.categories.list.invalidate() });
  const rename = trpc.categories.rename.useMutation({ onSuccess: () => utils.categories.list.invalidate() });
  const remove = trpc.categories.delete.useMutation({
    onSuccess: () => {
      utils.categories.list.invalidate();
      // deleting a category sets category_id to null on any feeds/articles/
      // bookmarks/scrape jobs that referenced it — refresh feeds so the
      // sidebar/feeds page reflect the now-uncategorized state.
      utils.feeds.list.invalidate();
    },
    onError: (e) => alert(`No se pudo borrar la categoría: ${e.message}`),
  });
  const [name, setName] = useState("");

  return (
    <main className="p-6 max-w-2xl space-y-4">
      <h1 className="text-xl font-semibold">Categorías</h1>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          create.mutate({ name });
          setName("");
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nueva categoría" />
        <Button type="submit">Añadir</Button>
      </form>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Nombre</TableHead><TableHead /></TableRow>
        </TableHeader>
        <TableBody>
          {categories.map((c) => (
            <TableRow key={c.id}>
              <TableCell>
                <Input
                  defaultValue={c.name}
                  onBlur={(e) => e.target.value !== c.name && rename.mutate({ id: c.id, name: e.target.value })}
                />
              </TableCell>
              <TableCell>
                <Button variant="destructive" size="sm" onClick={() => remove.mutate({ id: c.id })}>
                  Borrar
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </main>
  );
}
