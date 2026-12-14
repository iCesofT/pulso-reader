import { db, scrapeJobs, bookmarks, articles } from "@pulso/db";
import { eq, sql } from "drizzle-orm";
import { suggestTags } from "@pulso/shared/src/ollama";
import { normalizeTags } from "@pulso/shared/src/tags";
import { urlKey } from "@pulso/shared/src/url-key";
import { scrapeUrl, extractFromHtml, type ScrapedContent } from "../lib/scraper";
import { getMeiliClient, BOOKMARKS_INDEX } from "@pulso/shared/src/meilisearch";

// node-cron does not serialize async executions of the same scheduled task:
// if a batch takes over 60s (routine, since Puppeteer navigation has a 30s
// timeout and jobs are processed sequentially below), the next minute's tick
// starts a second overlapping run over the same still-"pending" jobs, causing
// duplicate bookmarks rows and piling-up Chromium processes. This module-level
// flag is a minimal re-entrancy guard sufficient for this single-worker-process
// deployment (no horizontal scaling of the worker is planned).
let isProcessing = false;

/**
 * When the page can't be scraped (anti-bot block, HTTP error, timeout...) but
 * the job came from a feed article, build the bookmark from the RSS content we
 * already have instead of failing outright. Returns null if there's no usable
 * article content.
 */
async function contentFromArticle(articleId: number | null, url: string): Promise<ScrapedContent | null> {
  if (articleId == null) return null;
  const [article] = await db.select().from(articles).where(eq(articles.id, articleId)).limit(1);
  if (!article?.summaryHtml?.trim()) return null;
  const extracted = extractFromHtml(`<html><body><article>${article.summaryHtml}</article></body></html>`, url);
  const contentText = extracted.contentText.trim() || article.summaryHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return {
    ...extracted,
    title: article.title,
    contentHtml: extracted.contentHtml || article.summaryHtml,
    contentText,
    excerpt: extracted.excerpt || contentText.slice(0, 280),
    siteName: extracted.siteName ?? new URL(url).hostname.replace(/^www\./, ""),
  };
}

export async function processScrapeJobs(): Promise<void> {
  if (isProcessing) return;
  isProcessing = true;
  try {
    const pending = await db.select().from(scrapeJobs).where(eq(scrapeJobs.status, "pending"));
    const saved = pending.length
      ? new Set((await db.select({ url: bookmarks.url }).from(bookmarks)).map((b) => urlKey(b.url)))
      : new Set<string>();
    for (const job of pending) {
      // Last line of defense against duplicates (the web API already rejects them).
      if (saved.has(urlKey(job.url))) {
        await db.update(scrapeJobs).set({ status: "done", error: "Duplicada: la página ya estaba guardada" }).where(eq(scrapeJobs.id, job.id));
        continue;
      }
      try {
        let scraped: ScrapedContent;
        let fallbackNote: string | null = null;
        try {
          scraped = await scrapeUrl(job.url);
        } catch (scrapeErr) {
          const reason = scrapeErr instanceof Error ? scrapeErr.message : String(scrapeErr);
          const fallback = await contentFromArticle(job.articleId, job.url);
          if (!fallback) throw scrapeErr;
          scraped = fallback;
          fallbackNote = `${reason}; se usó el contenido del RSS`;
        }
        const existing = (await db.execute(sql`select distinct unnest(tags) as tag from bookmarks`)).map((r) => r.tag as string);
        const suggested = await suggestTags({ title: scraped.title, text: scraped.contentText, existing });
        const [bookmarkRow] = await db.insert(bookmarks).values({
          sourceArticleId: job.articleId,
          url: job.url,
          title: scraped.title,
          contentHtml: scraped.contentHtml,
          contentText: scraped.contentText,
          excerpt: scraped.excerpt,
          siteName: scraped.siteName,
          faviconUrl: scraped.faviconUrl,
          leadImageUrl: scraped.leadImageUrl,
          categoryId: job.categoryId,
          tags: normalizeTags([...job.tags, ...suggested]),
          scrapedAt: new Date(),
        }).returning();
        saved.add(urlKey(job.url));
        await db.update(scrapeJobs).set({ status: "done", error: fallbackNote }).where(eq(scrapeJobs.id, job.id));
        try {
          await getMeiliClient().index(BOOKMARKS_INDEX).addDocuments([bookmarkRow]);
        } catch (err) {
          console.error("Failed to index new bookmark:", err);
        }
      } catch (err) {
        await db.update(scrapeJobs).set({ status: "failed", error: err instanceof Error ? err.message : String(err) }).where(eq(scrapeJobs.id, job.id));
      }
    }
  } finally {
    isProcessing = false;
  }
}
