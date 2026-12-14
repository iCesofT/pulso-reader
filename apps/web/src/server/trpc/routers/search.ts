import { z } from "zod";
import { router, publicProcedure } from "../trpc";
import { getMeiliClient, ARTICLES_INDEX, BOOKMARKS_INDEX } from "@pulso/shared/src/meilisearch";
import { db, articles, bookmarks } from "@pulso/db";
import { inArray, eq, and } from "drizzle-orm";

export const searchRouter = router({
  query: publicProcedure
    .input(z.object({ q: z.string().min(1), scope: z.enum(["unread", "saved", "all"]) }))
    .query(async ({ input }) => {
      const client = getMeiliClient();
      const result = { articles: [] as (typeof articles.$inferSelect)[], bookmarks: [] as (typeof bookmarks.$inferSelect)[] };

      if (input.scope === "unread" || input.scope === "all") {
        const hits = await client.index(ARTICLES_INDEX).search(input.q, { limit: 50 });
        const ids = hits.hits.map((h: any) => h.id);
        if (ids.length > 0) {
          result.articles = await db.select().from(articles).where(and(inArray(articles.id, ids), eq(articles.read, false)));
        }
      }
      if (input.scope === "saved" || input.scope === "all") {
        const hits = await client.index(BOOKMARKS_INDEX).search(input.q, { limit: 50 });
        const ids = hits.hits.map((h: any) => h.id);
        if (ids.length > 0) {
          result.bookmarks = await db.select().from(bookmarks).where(inArray(bookmarks.id, ids));
        }
      }
      return result;
    }),
});
