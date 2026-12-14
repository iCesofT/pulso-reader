"use client";
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function LanguagesPage() {
  const utils = trpc.useUtils();
  const { data: languages = [] } = trpc.languages.list.useQuery();
  const create = trpc.languages.create.useMutation({
    onSuccess: () => utils.languages.list.invalidate(),
    onError: (e) => alert(`No se pudo crear el idioma: ${e.message}`),
  });
  const setEnabled = trpc.languages.setEnabled.useMutation({ onSuccess: () => utils.languages.list.invalidate() });

  const [code, setCode] = useState("");
  const [name, setName] = useState("");

  return (
    <main className="p-6 max-w-lg space-y-4">
      <h1 className="text-xl font-semibold">Idiomas</h1>
      <p className="text-sm text-muted-foreground">Solo se descargan noticias de fuentes cuyo idioma esté habilitado.</p>
      <form
        className="flex gap-2 flex-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate({ code, name });
          setCode(""); setName("");
        }}
      >
        <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Código (ej. fr)" className="w-32" required />
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre" required />
        <Button type="submit" disabled={create.isPending}>Añadir</Button>
      </form>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Código</TableHead><TableHead>Nombre</TableHead><TableHead>Habilitado</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {languages.map((l) => (
            <TableRow key={l.code}>
              <TableCell>{l.code}</TableCell>
              <TableCell>{l.name}</TableCell>
              <TableCell>
                <Switch checked={l.enabled} onCheckedChange={(v) => setEnabled.mutate({ code: l.code, enabled: v })} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </main>
  );
}
