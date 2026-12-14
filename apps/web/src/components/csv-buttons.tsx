"use client";
import { useRef } from "react";
import { Button } from "@/components/ui/button";

type Result = { created: number; skipped: string[] };

export function CsvButtons({ filename, fetchCsv, importCsv }: {
  filename: string;
  fetchCsv: () => Promise<string>;
  importCsv: (csv: string) => Promise<Result>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const download = async () => {
    const url = URL.createObjectURL(new Blob(["﻿" + (await fetchCsv())], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    a.click();
    URL.revokeObjectURL(url);
  };
  const upload = async (file: File) => {
    try {
      const r = await importCsv(await file.text());
      alert(`Importados: ${r.created}. Omitidos: ${r.skipped.length}${r.skipped.length ? "\n" + r.skipped.slice(0, 10).join("\n") : ""}`);
    } catch (e) {
      alert(`No se pudo importar: ${e instanceof Error ? e.message : e}`);
    }
  };
  return (
    <div className="flex gap-2">
      <Button variant="outline" size="sm" onClick={download}>Exportar CSV</Button>
      <Button variant="outline" size="sm" onClick={() => input.current?.click()}>Importar CSV</Button>
      <input ref={input} type="file" accept=".csv,text/csv" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
    </div>
  );
}
