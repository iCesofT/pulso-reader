import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, publicProcedure } from "../trpc";
import { bookmarkFromUrlInput } from "@pulso/shared/src/zod-schemas";
import { toCsv, parseCsv } from "@pulso/shared/src/csv";
import { categoryIdsByName } from "../category-by-name";
import { db, bookmarks, scrapeJobs, articles, categories } from "@pulso/db";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { normalizeTags } from "@pulso/shared/src/tags";
import { urlKey } from "@pulso/shared/src/url-key";
import { getMeiliClient, BOOKMARKS_INDEX } from "@pulso/shared/src/meilisearch";

// URL keys of every saved page, plus those queued for scraping (not yet a bookmark).
async function savedUrlKeys(): Promise<Set<string>> {
  const [saved, queued] = await Promise.all([
    db.select({ url: bookmarks.url }).from(bookmarks),
    db.select({ url: scrapeJobs.url }).from(scrapeJobs).where(eq(scrapeJobs.status, "pending")),
  ]);
  return new Set([...saved, ...queued].map((r) => urlKey(r.url)));
}

async function assertNotSaved(url: string) {
  if ((await savedUrlKeys()).has(urlKey(url))) {
    throw new TRPCError({ code: "CONFLICT", message: "Esta página ya está guardada" });
  }
}

export const bookmarksRouter = router({
  list: publicProcedure
    .input(z.object({ categoryId: z.number().optional(), cursor: z.number().optional(), tag: z.string().optional(), limit: z.number().default(30) }))
    .query(async ({ input }) => {
      const conditions = [];
      if (input.categoryId) conditions.push(eq(bookmarks.categoryId, input.categoryId));
      if (input.tag) conditions.push(sql`${bookmarks.tags} @> ARRAY[${input.tag}]::text[]`);
      if (input.cursor) conditions.push(lt(bookmarks.id, input.cursor));
      const items = await db.select().from(bookmarks)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(desc(bookmarks.id))
        .limit(input.limit + 1);
      const hasMore = items.length > input.limit;
      const page = hasMore ? items.slice(0, -1) : items;
      return { items: page, nextCursor: hasMore ? page[page.length - 1].id : null };
    }),

  count: publicProcedure.query(async () => {
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(bookmarks);
    return row.n;
  }),

  listTags: publicProcedure.query(async () => {
    const rows = await db.execute(sql`select distinct unnest(tags) as tag from bookmarks order by tag`);
    return rows.map((r) => r.tag as string);
  }),

  setTags: publicProcedure
    .input(z.object({ id: z.number(), tags: z.array(z.string()).max(20) }))
    .mutation(async ({ input }) => {
      const tags = normalizeTags(input.tags);
      const [row] = await db.update(bookmarks).set({ tags }).where(eq(bookmarks.id, input.id)).returning();
      if (!row) throw new TRPCError({ code: "NOT_FOUND" });
      try {
        await getMeiliClient().index(BOOKMARKS_INDEX).updateDocuments([row]);
      } catch (err) {
        console.error("Failed to reindex bookmark tags in Meilisearch:", err);
      }
      return { id: row.id, tags };
    }),

  getById: publicProcedure.input(z.object({ id: z.number() })).query(async ({ input }) => {
    const [row] = await db.select().from(bookmarks).where(eq(bookmarks.id, input.id));
    return row;
  }),

  saveFromArticle: publicProcedure
    .input(z.object({ articleId: z.number(), categoryId: z.number().nullable().optional() }))
    .mutation(async ({ input }) => {
      const [article] = await db.select().from(articles).where(eq(articles.id, input.articleId));
      if (!article) throw new Error("Article not found");
      await assertNotSaved(article.link);
      await db.update(articles).set({ bookmarked: true, readLaterAt: null }).where(eq(articles.id, article.id));
      const [job] = await db.insert(scrapeJobs).values({
        url: article.link,
        articleId: article.id,
        categoryId: input.categoryId ?? article.categoryId ?? null,
      }).returning();
      return job;
    }),

  unsaveFromArticle: publicProcedure
    .input(z.object({ articleId: z.number() }))
    .mutation(async ({ input }) => {
      const [article] = await db.select().from(articles).where(eq(articles.id, input.articleId));
      if (!article) throw new Error("Article not found");
      const removed = await db.delete(bookmarks).where(eq(bookmarks.url, article.link)).returning({ id: bookmarks.id });
      await db.delete(scrapeJobs).where(and(eq(scrapeJobs.url, article.link), eq(scrapeJobs.status, "pending")));
      await db.update(articles).set({ bookmarked: false }).where(eq(articles.id, article.id));
      try {
        if (removed.length) await getMeiliClient().index(BOOKMARKS_INDEX).deleteDocuments(removed.map((r) => r.id));
      } catch (err) {
        console.error("Failed to remove deleted bookmark from Meilisearch:", err);
      }
      return { articleId: article.id };
    }),

  saveFromUrl: publicProcedure.input(bookmarkFromUrlInput).mutation(async ({ input }) => {
    await assertNotSaved(input.url);
    const [job] = await db.insert(scrapeJobs).values({
      url: input.url,
      categoryId: input.categoryId ?? null,
      tags: normalizeTags(input.tags ?? []),
    }).returning();
    return job;
  }),

  exportCsv: publicProcedure.query(async () => {
    const rows = await db.select({ url: bookmarks.url, title: bookmarks.title, category: categories.name, excerpt: bookmarks.excerpt, siteName: bookmarks.siteName, createdAt: bookmarks.createdAt, tags: bookmarks.tags })
      .from(bookmarks).leftJoin(categories, eq(bookmarks.categoryId, categories.id)).orderBy(desc(bookmarks.id));
    return toCsv(["url", "title", "category", "excerpt", "site_name", "created_at", "tags"], rows.map((r) => [r.url, r.title, r.category, r.excerpt, r.siteName, r.createdAt, r.tags.join(";")]));
  }),

  // Re-scrapes each URL via the worker; only url, category and tags columns are used.
  importCsv: publicProcedure.input(z.object({ csv: z.string().max(5_000_000) })).mutation(async ({ input }) => {
    const rows = parseCsv(input.csv);
    const have = await savedUrlKeys();
    const cats = await categoryIdsByName(rows.map((r) => r.category));
    const values = [];
    const skipped: string[] = [];
    for (const [i, r] of rows.entries()) {
      if (!z.string().url().safeParse(r.url).success || have.has(urlKey(r.url))) { skipped.push(`línea ${i + 2}: ${r.url || "(sin url)"}`); continue; }
      have.add(urlKey(r.url));
      values.push({ url: r.url, categoryId: cats.get(r.category?.toLowerCase()) ?? null, tags: normalizeTags((r.tags ?? "").split(";")) });
    }
    if (values.length) await db.insert(scrapeJobs).values(values);
    return { created: values.length, skipped };
  }),

  delete: publicProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    await db.delete(bookmarks).where(eq(bookmarks.id, input.id));
    try {
      await getMeiliClient().index(BOOKMARKS_INDEX).deleteDocuments([input.id]);
    } catch (err) {
      console.error("Failed to remove deleted bookmark from Meilisearch:", err);
    }
    return { id: input.id };
  }),
});
