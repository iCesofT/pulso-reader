import { z } from "zod";
import { getOllamaConfig } from "@pulso/shared/src/ollama";
import { retrieve } from "@/server/chat/retrieve";

export const dynamic = "force-dynamic";

const body = z.object({
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) })).min(1).max(40),
});

const SYSTEM =
  "Eres un asistente que responde sobre las noticias y páginas guardadas del usuario. " +
  "Responde SOLO con la información de las FUENTES numeradas; cita cada dato con [n]. " +
  "Si las fuentes no contienen la respuesta, dilo claramente en vez de inventar. " +
  "Responde en el idioma de la pregunta, de forma concisa.";

// Streams NDJSON: first {"sources":[...]}, then {"token":"..."} lines, or {"error":"..."}.
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Petición inválida" }, { status: 400 });
  const { messages } = parsed.data;

  const cfg = await getOllamaConfig();
  if (!cfg.enabled) return Response.json({ error: "Ollama está deshabilitado en Ajustes" }, { status: 400 });

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        // last two user turns: lets follow-ups like "¿y en Europa?" keep their topic
        const q = messages.filter((m) => m.role === "user").slice(-2).map((m) => m.content).join("\n");
        const sources = await retrieve(q);
        send({ sources: sources.map(({ key, kind, title, url }) => ({ key, kind, title, url })) });

        const context = sources.length
          ? sources.map((s, i) => `[${i + 1}] (${s.kind}) ${s.title}\n${s.text}`).join("\n\n")
          : "(sin resultados)";
        const res = await fetch(`${cfg.baseUrl}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: cfg.model,
            stream: true,
            options: { num_ctx: 8192 },
            messages: [{ role: "system", content: `${SYSTEM}\n\nFUENTES:\n${context}` }, ...messages],
          }),
          signal: req.signal,
        });
        if (!res.ok || !res.body) throw new Error(`Ollama chat: ${res.status} ${await res.text()}`);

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
            const token = JSON.parse(line).message?.content;
            if (token) send({ token });
          }
        }
      } catch (err) {
        send({ error: err instanceof Error ? err.message : String(err) });
      } finally {
        ctrl.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson" } });
}
