"use client";
import { useState, useEffect } from "react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

export default function SettingsPage() {
  const utils = trpc.useUtils();
  const { data } = trpc.settings.get.useQuery();
  const update = trpc.settings.update.useMutation({ onSuccess: () => utils.settings.get.invalidate() });
  const [form, setForm] = useState<Record<string, string>>({});

  useEffect(() => { if (data) setForm(data); }, [data]);
  if (!data) return null;

  const save = (key: string) => update.mutate({ key: key as any, value: form[key] });

  return (
    <main className="p-6 max-w-lg space-y-6">
      <h1 className="text-xl font-semibold">Ajustes</h1>

      <section className="space-y-2">
        <label className="text-sm font-medium">Purgar leídas después de (horas)</label>
        <div className="flex gap-2">
          <Input type="number" value={form.purge_read_after_hours ?? ""} onChange={(e) => setForm({ ...form, purge_read_after_hours: e.target.value })} />
          <Button onClick={() => save("purge_read_after_hours")}>Guardar</Button>
        </div>
      </section>

      <section className="space-y-2">
        <label className="text-sm font-medium">Intervalo de polling de fuentes (minutos)</label>
        <div className="flex gap-2">
          <Input type="number" value={form.feed_poll_interval_minutes ?? ""} onChange={(e) => setForm({ ...form, feed_poll_interval_minutes: e.target.value })} />
          <Button onClick={() => save("feed_poll_interval_minutes")}>Guardar</Button>
        </div>
      </section>

      <section className="space-y-2 border-t pt-4">
        <div className="flex items-center justify-between">
          <label className="text-sm font-medium">Ollama habilitado (tags, embeddings y chat)</label>
          <Switch
            checked={form.ollama_enabled === "true"}
            onCheckedChange={(v) => { setForm({ ...form, ollama_enabled: String(v) }); update.mutate({ key: "ollama_enabled", value: String(v) }); }}
          />
        </div>
        <Input placeholder="Ollama base URL" value={form.ollama_base_url ?? ""} onChange={(e) => setForm({ ...form, ollama_base_url: e.target.value })} onBlur={() => save("ollama_base_url")} />
        <Input placeholder="Modelo" value={form.ollama_model ?? ""} onChange={(e) => setForm({ ...form, ollama_model: e.target.value })} onBlur={() => save("ollama_model")} />
        <Input placeholder="Modelo de embeddings (768 dim: nomic-embed-text-v2-moe, nomic-embed-text…)" value={form.ollama_embed_model ?? ""} onChange={(e) => setForm({ ...form, ollama_embed_model: e.target.value })} onBlur={() => save("ollama_embed_model")} />
      </section>
    </main>
  );
}
