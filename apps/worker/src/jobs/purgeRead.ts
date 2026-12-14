import { db, articles } from "@pulso/db";
import { and, eq, isNull, lt, sql } from "drizzle-orm";
import { getSetting } from "@pulso/shared/src/settings";
import { getMeiliClient, ARTICLES_INDEX } from "@pulso/shared/src/meilisearch";

export async function purgeRead(): Promise<number> {
  const hours = Number(await getSetting("purge_read_after_hours"));
  const threshold = new Date(Date.now() - hours * 3600 * 1000);
  const deleted = await db.delete(articles)
    .where(and(eq(articles.read, true), eq(articles.bookmarked, false), isNull(articles.readLaterAt), lt(articles.readAt, threshold)))
    .returning({ id: articles.id });
  if (deleted.length > 0) {
    try {
      await getMeiliClient().index(ARTICLES_INDEX).deleteDocuments(deleted.map((d) => d.id));
    } catch (err) {
      console.error("Failed to remove purged articles from Meilisearch:", err);
    }
  }
  return deleted.length;
}
