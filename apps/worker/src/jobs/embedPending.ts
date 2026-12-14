import { db, articles, bookmarks } from "@pulso/db";
import { eq, isNull } from "drizzle-orm";
import { getOllamaConfig } from "@pulso/shared/src/ollama";
import { embed, stripHtml } from "@pulso/shared/src/embeddings";

const BATCH = 16;
// Same re-entrancy guard rationale as processScrapeJobs.
let running = false;

export async function embedPending(): Promise<number> {
  if (running) return 0;
  running = true;
  let done = 0;
  try {
    if (!(await getOllamaConfig()).enabled) return 0;
    // drain the whole backlog, one batch at a time
    for (let n = 1; n > 0; ) {
      n = await embedBatch();
      done += n;
    }
  } finally {
    running = false;
  }
  return done;
}

async function embedBatch(): Promise<number> {
  let done = 0;
  {
    const arts = await db.select({ id: articles.id, title: articles.title, summary: articles.summaryHtml })
      .from(articles).where(isNull(articles.embedding)).limit(BATCH);
    if (arts.length) {
      const vecs = await embed(arts.map((a) => `${a.title}\n${stripHtml(a.summary)}`), "doc");
      await Promise.all(arts.map((a, i) => db.update(articles).set({ embedding: vecs[i] }).where(eq(articles.id, a.id))));
      done += arts.length;
    }

    const bms = await db.select({ id: bookmarks.id, title: bookmarks.title, text: bookmarks.contentText, excerpt: bookmarks.excerpt })
      .from(bookmarks).where(isNull(bookmarks.embedding)).limit(BATCH);
    if (bms.length) {
      const vecs = await embed(bms.map((b) => `${b.title}\n${b.text ?? b.excerpt ?? ""}`), "doc");
      await Promise.all(bms.map((b, i) => db.update(bookmarks).set({ embedding: vecs[i] }).where(eq(bookmarks.id, b.id))));
      done += bms.length;
    }
  }
  return done;
}
