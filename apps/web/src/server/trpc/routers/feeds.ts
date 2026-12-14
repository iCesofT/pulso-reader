import { z } from "zod";
import { router, publicProcedure } from "../trpc";
import { feedInput } from "@pulso/shared/src/zod-schemas";
import { fetchAndParseFeed, resolveGuid, discoverFeedUrl, detectFeedLanguage } from "@pulso/shared/src/feed-parser";
import { getMeiliClient, ARTICLES_INDEX } from "@pulso/shared/src/meilisearch";
import { makeSeen } from "@pulso/shared/src/dedupe";
import { toCsv, parseCsv } from "@pulso/shared/src/csv";
import { categoryIdsByName } from "../category-by-name";
import { db, feeds, articles, languages, categories } from "@pulso/db";
import { eq, and, inArray, desc } from "drizzle-orm";

export async function insertNewArticles(feedId: number, categoryId: number | null) {
  const feedRow = (await db.select().from(feeds).where(eq(feeds.id, feedId)))[0];
  const lang = (await db.select().from(languages).where(eq(languages.code, feedRow.language)))[0];
  if (!lang?.enabled) return 0; // only download enabled languages
  const items = await fetchAndParseFeed(feedRow.url);
  const existing = await db.select({ guid: articles.guid }).from(articles).where(eq(articles.feedId, feedId));
  const existingGuids = new Set(existing.map((e) => e.guid));

  const seen = makeSeen(await db.select({ link: articles.link, title: articles.title }).from(articles));
  const newRows: (typeof articles.$inferSelect)[] = [];
  for (const item of items) {
    const guid = resolveGuid(item);
    if (existingGuids.has(guid) || seen.has(item)) continue;
    const [row] = await db.insert(articles).values({
      feedId,
      guid,
      link: item.link,
      title: item.title,
      author: item.author,
      summaryHtml: item.contentHtml,
      publishedAt: item.publishedAt,
      categoryId,
    }).onConflictDoNothing().returning();
    if (row) { newRows.push(row); seen.add(item); }
  }

  if (newRows.length > 0) {
    try {
      await getMeiliClient().index(ARTICLES_INDEX).addDocuments(newRows);
    } catch (err) {
      console.error("Failed to index new articles:", err);
    }
  }

  return newRows.length;
}

/** Delete stored duplicates (same link or normalized title), keeping bookmarked first, then oldest. Bookmarked rows are never deleted. */
export async function removeDuplicateArticles() {
  const rows = await db.select({ id: articles.id, link: articles.link, title: articles.title, bookmarked: articles.bookmarked })
    .from(articles).orderBy(desc(articles.bookmarked), articles.id);
  const seen = makeSeen([]);
  const dupIds: number[] = [];
  for (const r of rows) {
    if (!seen.has(r)) seen.add(r);
    else if (!r.bookmarked) dupIds.push(r.id);
  }
  for (let i = 0; i < dupIds.length; i += 1000) await db.delete(articles).where(inArray(articles.id, dupIds.slice(i, i + 1000)));
  if (dupIds.length > 0) {
    try {
      await getMeiliClient().index(ARTICLES_INDEX).deleteDocuments(dupIds);
    } catch (err) {
      console.error("Failed to remove duplicate articles from Meilisearch:", err);
    }
  }
  return dupIds.length;
}

export const feedsRouter = router({
  list: publicProcedure.query(() => db.select().from(feeds).orderBy(feeds.name)),

  create: publicProcedure.input(feedInput).mutation(async ({ input }) => {
    const feedUrl = await discoverFeedUrl(input.url); // validates and resolves page URL -> feed URL
    const detected = input.language ? null : await detectFeedLanguage(feedUrl);
    const known = detected ? (await db.select().from(languages).where(eq(languages.code, detected)))[0] : null;
    const [feed] = await db.insert(feeds).values({
      name: input.name,
      url: feedUrl,
      categoryId: input.categoryId,
      language: input.language ?? (known ? known.code : "es"),
    }).returning();
    await insertNewArticles(feed.id, input.categoryId);
    return feed;
  }),

  update: publicProcedure
    .input(z.object({ id: z.number(), name: z.string().min(1), url: z.string().url(), categoryId: z.number().nullable(), language: z.string().min(2).max(10) }))
    .mutation(async ({ input }) => {
      const url = await discoverFeedUrl(input.url);
      return db.transaction(async (tx) => {
        const [row] = await tx.update(feeds)
          .set({ name: input.name, url, categoryId: input.categoryId, language: input.language })
          .where(eq(feeds.id, input.id))
          .returning();
        // articles copy the feed's category; keep existing ones in sync
        await tx.update(articles).set({ categoryId: input.categoryId }).where(eq(articles.feedId, input.id));
        return row;
      });
    }),

  // Manual poll of all active feeds (same selection as the worker). Sequential: shortcut, slow with many feeds.
  refresh: publicProcedure
    .input(z.object({ categoryId: z.number().optional(), feedId: z.number().optional() }).optional())
    .mutation(async ({ input }) => {
    const active = await db.select({ id: feeds.id, categoryId: feeds.categoryId, errorCount: feeds.errorCount })
      .from(feeds).innerJoin(languages, eq(feeds.language, languages.code))
      .where(and(
        eq(feeds.active, true), eq(languages.enabled, true),
        input?.categoryId ? eq(feeds.categoryId, input.categoryId) : undefined,
        input?.feedId ? eq(feeds.id, input.feedId) : undefined,
      ));
    let added = 0, failed = 0;
    for (const f of active) {
      try {
        added += await insertNewArticles(f.id, f.categoryId);
        await db.update(feeds).set({ lastFetchedAt: new Date(), errorCount: 0, lastError: null }).where(eq(feeds.id, f.id));
      } catch (err) {
        failed++;
        await db.update(feeds).set({ errorCount: f.errorCount + 1, lastError: err instanceof Error ? err.message : String(err) }).where(eq(feeds.id, f.id));
      }
    }
    const removed = await removeDuplicateArticles();
    return { feeds: active.length, added, failed, removed };
  }),

  exportCsv: publicProcedure.query(async () => {
    const rows = await db.select({ name: feeds.name, url: feeds.url, category: categories.name, language: feeds.language, active: feeds.active })
      .from(feeds).leftJoin(categories, eq(feeds.categoryId, categories.id)).orderBy(feeds.name);
    return toCsv(["name", "url", "category", "language", "active"], rows.map((r) => [r.name, r.url, r.category, r.language, r.active]));
  }),

  // No network discovery here: URLs are taken as-is; the worker polls them later.
  importCsv: publicProcedure.input(z.object({ csv: z.string().max(5_000_000) })).mutation(async ({ input }) => {
    const rows = parseCsv(input.csv);
    const known = new Set((await db.select({ code: languages.code }).from(languages)).map((l) => l.code));
    const urls = new Set((await db.select({ url: feeds.url }).from(feeds)).map((f) => f.url));
    const cats = await categoryIdsByName(rows.map((r) => r.category));
    let created = 0;
    const skipped: string[] = [];
    for (const [i, r] of rows.entries()) {
      const ok = r.name && z.string().url().safeParse(r.url).success && !urls.has(r.url);
      if (!ok) { skipped.push(`línea ${i + 2}: ${r.url || "(sin url)"}`); continue; }
      urls.add(r.url);
      await db.insert(feeds).values({
        name: r.name,
        url: r.url,
        categoryId: cats.get(r.category?.toLowerCase()) ?? null,
        language: known.has(r.language) ? r.language : "es",
        active: !["false", "0", "no"].includes((r.active ?? "").toLowerCase()),
      });
      created++;
    }
    return { created, skipped };
  }),

  setActive: publicProcedure
    .input(z.object({ id: z.number(), active: z.boolean() }))
    .mutation(async ({ input }) => {
      const [row] = await db.update(feeds).set({ active: input.active }).where(eq(feeds.id, input.id)).returning();
      return row;
    }),

  delete: publicProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    let deletedArticleIds: number[] = [];
    await db.transaction(async (tx) => {
      const deleted = await tx.delete(articles)
        .where(and(eq(articles.feedId, input.id), eq(articles.bookmarked, false)))
        .returning({ id: articles.id });
      deletedArticleIds = deleted.map((a) => a.id);
      await tx.update(articles).set({ feedId: null }).where(and(eq(articles.feedId, input.id), eq(articles.bookmarked, true)));
      await tx.delete(feeds).where(eq(feeds.id, input.id));
    });
    if (deletedArticleIds.length > 0) {
      try {
        await getMeiliClient().index(ARTICLES_INDEX).deleteDocuments(deletedArticleIds);
      } catch (err) {
        console.error("Failed to remove deleted feed's articles from Meilisearch:", err);
      }
    }
    return { id: input.id };
  }),
});
