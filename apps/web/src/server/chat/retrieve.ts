import { sql } from "drizzle-orm";
import { db } from "@pulso/db";
import { embed, stripHtml, toVectorLiteral } from "@pulso/shared/src/embeddings";
import { getMeiliClient, ARTICLES_INDEX, BOOKMARKS_INDEX } from "@pulso/shared/src/meilisearch";

export interface Source {
  key: string;
  kind: "noticia" | "leer después" | "guardado";
  title: string;
  url: string;
  text: string;
}

const K = 8; // sources returned
const POOL = 15; // candidates per retriever
const RRF = 60;

async function vectorSearch(q: string): Promise<Source[]> {
  const [vec] = await embed([q], "query");
  const v = toVectorLiteral(vec);
  const arts = await db.execute(sql`
    select id, title, link, summary_html, read_later_at from articles
    where embedding is not null order by embedding <=> ${v}::vector limit ${POOL}`);
  const bms = await db.execute(sql`
    select id, title, url, content_text, excerpt from bookmarks
    where embedding is not null order by embedding <=> ${v}::vector limit ${POOL}`);
  return [...arts.map(articleSource), ...bms.map(bookmarkSource)];
}

const articleSource = (r: any): Source => ({
  key: `a${r.id}`,
  kind: (r.readLaterAt ?? r.read_later_at) ? "leer después" : "noticia",
  title: r.title,
  url: r.link,
  text: stripHtml(r.summaryHtml ?? r.summary_html).slice(0, 1200),
});
const bookmarkSource = (r: any): Source => ({
  key: `b${r.id}`,
  kind: "guardado",
  title: r.title,
  url: r.url,
  text: (r.contentText ?? r.content_text ?? r.excerpt ?? "").slice(0, 1500),
});

async function keywordSearch(q: string): Promise<Source[]> {
  try {
    const m = getMeiliClient();
    const [a, b] = await Promise.all([
      m.index(ARTICLES_INDEX).search(q, { limit: POOL }),
      m.index(BOOKMARKS_INDEX).search(q, { limit: POOL }),
    ]);
    return [...a.hits.map(articleSource), ...b.hits.map(bookmarkSource)];
  } catch (err) {
    console.error("keyword search failed:", err);
    return [];
  }
}

// Reciprocal-rank fusion of semantic (pgvector) and keyword (Meilisearch) rankings.
// Articles and bookmarks of the same URL collapse into one source (bookmark wins: it has full text).
export async function retrieve(q: string): Promise<Source[]> {
  const [sem, kw] = await Promise.all([vectorSearch(q), keywordSearch(q)]);
  const score = new Map<string, number>();
  const byKey = new Map<string, Source>();
  for (const list of [sem, kw]) {
    // per-kind rank so articles and bookmarks compete fairly
    const rank = { a: 0, b: 0 } as Record<string, number>;
    for (const s of list) {
      const t = s.key[0];
      score.set(s.key, (score.get(s.key) ?? 0) + 1 / (RRF + ++rank[t]));
      byKey.set(s.key, s);
    }
  }
  const byUrl = new Map<string, { s: Source; sc: number }>();
  for (const [key, sc] of score) {
    const s = byKey.get(key)!;
    const prev = byUrl.get(s.url);
    if (!prev) byUrl.set(s.url, { s, sc });
    else byUrl.set(s.url, { s: s.key[0] === "b" ? s : prev.s, sc: prev.sc + sc });
  }
  return [...byUrl.values()].sort((x, y) => y.sc - x.sc).slice(0, K).map((x) => x.s);
}
