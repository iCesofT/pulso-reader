import { db, feeds, articles, languages } from "@pulso/db";
import { eq, and } from "drizzle-orm";
import { fetchAndParseFeed, resolveGuid } from "@pulso/shared/src/feed-parser";
import { makeSeen } from "@pulso/shared/src/dedupe";
import { getMeiliClient, ARTICLES_INDEX } from "@pulso/shared/src/meilisearch";

export async function pollFeeds(): Promise<void> {
  const activeFeeds = await db
    .select({ id: feeds.id, url: feeds.url, categoryId: feeds.categoryId, errorCount: feeds.errorCount })
    .from(feeds)
    .innerJoin(languages, eq(feeds.language, languages.code))
    .where(and(eq(feeds.active, true), eq(languages.enabled, true)));
  const newRows: (typeof articles.$inferSelect)[] = [];
  const seen = makeSeen(await db.select({ link: articles.link, title: articles.title }).from(articles));
  for (const feed of activeFeeds) {
    try {
      const items = await fetchAndParseFeed(feed.url);
      const existing = await db.select({ guid: articles.guid }).from(articles).where(eq(articles.feedId, feed.id));
      const existingGuids = new Set(existing.map((e) => e.guid));
      for (const item of items) {
        const guid = resolveGuid(item);
        if (existingGuids.has(guid) || seen.has(item)) continue;
        const inserted = await db.insert(articles).values({
          feedId: feed.id, guid, link: item.link, title: item.title, author: item.author,
          summaryHtml: item.contentHtml, publishedAt: item.publishedAt, categoryId: feed.categoryId,
        }).onConflictDoNothing().returning();
        newRows.push(...inserted);
        if (inserted.length) seen.add(item);
      }
      await db.update(feeds).set({ lastFetchedAt: new Date(), errorCount: 0, lastError: null }).where(eq(feeds.id, feed.id));
    } catch (err) {
      await db.update(feeds).set({
        errorCount: feed.errorCount + 1,
        lastError: err instanceof Error ? err.message : String(err),
      }).where(eq(feeds.id, feed.id));
    }
  }
  if (newRows.length > 0) {
    try {
      await getMeiliClient().index(ARTICLES_INDEX).addDocuments(newRows);
    } catch (err) {
      console.error("Failed to index new articles:", err);
    }
  }
}
