"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

interface Source { key: string; kind: string; title: string; url: string }
interface Msg { role: "user" | "assistant"; content: string; sources?: Source[]; error?: string }

// Turns the model's [n] / [n, m] citations into links to the matching source.
function withCitations(text: string, sources: Source[] = []) {
  return text.split(/(\[\d+(?:\s*,\s*\d+)*\])/g).map((part, i) => {
    const nums = part.match(/^\[([\d\s,]+)\]$/)?.[1].split(",").map((n) => Number(n.trim()));
    if (!nums || !nums.every((n) => sources[n - 1]?.url)) return part;
    return (
      <span key={i}>
        [{nums.map((n, j) => (
          <span key={n}>
            {j > 0 && ", "}
            <a href={sources[n - 1].url} target="_blank" rel="noreferrer" title={sources[n - 1].title}
              className="font-medium text-primary underline underline-offset-2">{n}</a>
          </span>
        ))}]
      </span>
    );
  });
}

export default function ChatPage() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const patchLast = (f: (m: Msg) => Msg) => setMsgs((p) => [...p.slice(0, -1), f(p[p.length - 1])]);
  const scroll = () => bottom.current?.scrollIntoView({ block: "end" });

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    const history = [...msgs, { role: "user" as const, content: text }];
    setMsgs([...history, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.map(({ role, content }) => ({ role, content })) }),
      });
      if (!res.body) throw new Error("Sin respuesta");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop()!;
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.sources) patchLast((m) => ({ ...m, sources: ev.sources }));
          if (ev.token) patchLast((m) => ({ ...m, content: m.content + ev.token }));
          if (ev.error) patchLast((m) => ({ ...m, error: ev.error }));
        }
        scroll();
      }
    } catch (err) {
      patchLast((m) => ({ ...m, error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-screen flex-col">
      <div className="flex-1 space-y-6 overflow-y-auto p-6">
        {msgs.length === 0 && (
          <p className="text-muted-foreground">Pregunta por cualquier tema: busco en tus noticias, «leer después» y guardados.</p>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "ml-auto max-w-[80%] rounded-lg bg-muted px-4 py-2" : "max-w-3xl space-y-2"}>
            <div className="whitespace-pre-wrap text-sm">{m.content ? withCitations(m.content, m.sources) : (busy && i === msgs.length - 1 && !m.error ? "…" : "")}</div>
            {m.error && <p className="text-sm text-[var(--rojo)]">{m.error}</p>}
            {m.sources && m.sources.length > 0 && (
              <ol className="space-y-0.5 border-t pt-2 text-xs text-muted-foreground">
                {m.sources.map((s, n) => (
                  <li key={s.key}>
                    [{n + 1}] <span className="rounded bg-muted px-1">{s.kind}</span>{" "}
                    <a href={s.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">{s.title}</a>
                    <br />
                    <a href={s.url} target="_blank" rel="noreferrer" className="ml-6 break-all text-[11px] underline-offset-2 hover:underline">{s.url}</a>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <form className="flex gap-2 border-t p-4" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea
          className="min-h-10 flex-1 resize-none rounded-md border bg-background px-3 py-2 text-sm"
          rows={2}
          placeholder="Pregunta sobre tus noticias…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
        />
        <Button type="submit" disabled={busy || !input.trim()}>Enviar</Button>
        {msgs.length > 0 && <Button type="button" variant="outline" disabled={busy} onClick={() => setMsgs([])}>Nueva</Button>}
      </form>
    </div>
  );
}
