import { getSetting } from "./settings";
import { getOllamaConfig } from "./ollama";

// Max chars sent per document. Ollama truncates anything beyond the model's context
// (nomic-embed-text-v2-moe: 512 tokens, embeddinggemma: 2k), so this only caps payload size.
const MAX_CHARS = 4000;

export function stripHtml(html: string | null | undefined): string {
  return (html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

// Each model family expects its own task prefix; wrong/missing prefix degrades retrieval.
function withPrefix(model: string, kind: "query" | "doc", text: string): string {
  if (model.startsWith("embeddinggemma")) {
    return kind === "query" ? `task: search result | query: ${text}` : `title: none | text: ${text}`;
  }
  if (model.startsWith("nomic-embed-text")) {
    return `${kind === "query" ? "search_query" : "search_document"}: ${text}`;
  }
  return text;
}

export async function embed(texts: string[], kind: "query" | "doc"): Promise<number[][]> {
  const [cfg, model] = await Promise.all([getOllamaConfig(), getSetting("ollama_embed_model")]);
  const res = await fetch(`${cfg.baseUrl}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, input: texts.map((t) => withPrefix(model, kind, t.slice(0, MAX_CHARS))) }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`Ollama embed failed: ${res.status} ${await res.text()}`);
  const { embeddings } = await res.json();
  if (!Array.isArray(embeddings) || embeddings.some((e: unknown[]) => e.length !== 768)) {
    throw new Error(`Embedding model "${model}" must return 768-dim vectors`);
  }
  return embeddings;
}

export const toVectorLiteral = (v: number[]) => `[${v.join(",")}]`;
