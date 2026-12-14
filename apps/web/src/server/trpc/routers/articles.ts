import { z } from "zod";
import { router, publicProcedure } from "../trpc";
import { db, articles, readLaterLinks } from "@pulso/db";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { getMeiliClient, ARTICLES_INDEX } from "@pulso/shared/src/meilisearch";
import { urlKey } from "@pulso/shared/src/url-key";
import { pageTitle, titleFromUrl } from "@pulso/shared/src/page-title";
import { READ_LATER_FORMAT, type ReadLaterExport } from "@pulso/shared/src/read-later-io";
import { TRPCError } from "@trpc/server";

// URL keys of everything in "Leer después": standalone links and queued feed articles.
async function readLaterUrlKeys(excludeArticleId?: number): Promise<Set<string>> {
  const [links, queued] = await Promise.all([
    db.select({ url: readLaterLinks.url }).from(readLaterLinks),
    db.select({ id: articles.id, url: articles.link }).from(articles).where(isNotNull(articles.readLaterAt)),
  ]);
  return new Set([...links, ...queued.filter((a) => a.id !== excludeArticleId)].map((r) => urlKey(r.url)));
}

const alreadyQueued = () => new TRPCError({ code: "CONFLICT", message: "Esta página ya está en Leer después" });

// Best-effort page title lookup. Anti-bot challenge pages (Cloudflare's "Just a
// moment...") and HTTP errors are not the real page: in that case return a
// title derived from the URL and flag it as pending, so the worker retries it
// with a real browser (see apps/worker/src/jobs/resolveLinkTitles.ts).
// shortcut: no SSRF guard for private IPs, add one if exposed beyond a trusted network.
async function fetchTitle(url: string): Promise<{ title: string; titlePending: boolean }> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      headers: { "user-agent": BROWSER_USER_AGENT, "accept-language": "es-ES,es;q=0.9,en;q=0.8" },
    });
    const result = pageTitle(res.status, (await res.text()).slice(0, 200_000));
    if (result.ok) return { title: result.title, titlePending: false };
  } catch {
    // network error / timeout: fall through
  }
  return { title: titleFromUrl(url), titlePending: true };
}

// Plain "Mozilla/5.0" is rejected outright by many CDNs; look like desktop Chrome.
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export const articlesRouter = router({
  listUnread: publicProcedure
    .input(z.object({
      categoryId: z.number().optional(),
      feedId: z.number().optional(),
      cursor: z.object({ id: z.number(), publishedAt: z.date().nullable() }).optional(),
      limit: z.number().min(1).max(100).default(30),
    }))
    .query(async ({ input }) => {
      const conditions = [eq(articles.read, false)];
      if (input.categoryId) conditions.push(eq(articles.categoryId, input.categoryId));
      if (input.feedId) conditions.push(eq(articles.feedId, input.feedId));
      if (input.cursor) {
        const { id, publishedAt } = input.cursor;
        // Keyset on (publishedAt DESC, title ASC, id ASC); cursor title looked up by id.
        const after = or(
          sql`${articles.title} > (SELECT title FROM articles WHERE id = ${id})`,
          and(sql`${articles.title} = (SELECT title FROM articles WHERE id = ${id})`, gt(articles.id, id))
        )!;
        if (publishedAt === null) {
          conditions.push(and(isNull(articles.publishedAt), after)!);
        } else {
          conditions.push(
            or(
              lt(articles.publishedAt, publishedAt),
              and(eq(articles.publishedAt, publishedAt), after),
              isNull(articles.publishedAt)
            )!
          );
        }
      }

      const items = await db.select().from(articles)
        .where(and(...conditions))
        .orderBy(sql`${articles.publishedAt} DESC NULLS LAST`, asc(articles.title), asc(articles.id))
        .limit(input.limit + 1);

      const hasMore = items.length > input.limit;
      const page = hasMore ? items.slice(0, -1) : items;
      const last = page[page.length - 1];
      return {
        items: page,
        nextCursor: hasMore ? { id: last.id, publishedAt: last.publishedAt } : null,
      };
    }),

  toggleReadLater: publicProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    const [article] = await db.select({ link: articles.link, readLaterAt: articles.readLaterAt })
      .from(articles).where(eq(articles.id, input.id));
    if (!article) throw new TRPCError({ code: "NOT_FOUND" });
    // Adding (not removing): the same page may already be queued as a link or via another feed.
    if (!article.readLaterAt && (await readLaterUrlKeys(input.id)).has(urlKey(article.link))) throw alreadyQueued();
    const [row] = await db.update(articles)
      .set({ readLaterAt: sql`CASE WHEN ${articles.readLaterAt} IS NULL THEN now() ELSE NULL END` })
      .where(eq(articles.id, input.id)).returning({ readLaterAt: articles.readLaterAt });
    return row;
  }),

  listReadLater: publicProcedure.query(() =>
    db.select().from(articles).where(isNotNull(articles.readLaterAt)).orderBy(desc(articles.readLaterAt))),

  readLaterCount: publicProcedure.query(async () => {
    const [a] = await db.select({ n: sql<number>`count(*)::int` }).from(articles).where(isNotNull(articles.readLaterAt));
    const [l] = await db.select({ n: sql<number>`count(*)::int` }).from(readLaterLinks);
    return a.n + l.n;
  }),

  listLinks: publicProcedure.query(() => db.select().from(readLaterLinks).orderBy(desc(readLaterLinks.createdAt))),

  addLink: publicProcedure.input(z.object({ url: z.string().url().max(2048) })).mutation(async ({ input }) => {
    const u = new URL(input.url);
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Solo URLs http(s)");
    if ((await readLaterUrlKeys()).has(urlKey(input.url))) throw alreadyQueued();
    const { title, titlePending } = await fetchTitle(input.url);
    const inserted = await db.insert(readLaterLinks).values({ url: input.url, title, titlePending }).onConflictDoNothing().returning({ id: readLaterLinks.id });
    if (!inserted.length) throw alreadyQueued(); // lost a race with a concurrent add
  }),

  removeLink: publicProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    await db.delete(readLaterLinks).where(eq(readLaterLinks.id, input.id));
  }),

  // Everything in "Leer después" (standalone links and queued feed articles) as portable URLs.
  exportReadLater: publicProcedure.query(async (): Promise<ReadLaterExport> => {
    const [links, queued] = await Promise.all([
      db.select().from(readLaterLinks),
      db.select({ url: articles.link, title: articles.title, addedAt: articles.readLaterAt })
        .from(articles).where(isNotNull(articles.readLaterAt)),
    ]);
    const items = [
      ...links.map((l) => ({ url: l.url, title: l.titlePending ? null : l.title, addedAt: l.createdAt })),
      ...queued.map((a) => ({ url: a.url, title: a.title, addedAt: a.addedAt! })),
    ].sort((a, b) => b.addedAt.getTime() - a.addedAt.getTime());
    return {
      format: READ_LATER_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      items: items.map((i) => ({ ...i, addedAt: i.addedAt.toISOString() })),
    };
  }),

  // Imports pages as standalone links. Pages already in the list (or repeated in the
  // file) are skipped. Titles are not fetched here: items without one get a URL-derived
  // placeholder flagged as pending, and the worker resolves the real title.
  importReadLater: publicProcedure
    .input(z.object({
      items: z.array(z.object({
        url: z.string().url().max(2048),
        title: z.string().max(1000).nullish(),
        addedAt: z.iso.datetime({ offset: true }).nullish(),
      })).max(5000),
    }))
    .mutation(async ({ input }) => {
      const seen = await readLaterUrlKeys();
      const rows: (typeof readLaterLinks.$inferInsert)[] = [];
      for (const item of input.items) {
        const protocol = new URL(item.url).protocol;
        if (protocol !== "http:" && protocol !== "https:") continue;
        const key = urlKey(item.url);
        if (seen.has(key)) continue;
        seen.add(key);
        const title = item.title?.trim();
        rows.push({
          url: item.url,
          title: title || titleFromUrl(item.url),
          titlePending: !title,
          ...(item.addedAt ? { createdAt: new Date(item.addedAt) } : {}),
        });
      }
      const inserted = rows.length
        ? await db.insert(readLaterLinks).values(rows).onConflictDoNothing().returning({ id: readLaterLinks.id })
        : [];
      return { added: inserted.length, skipped: input.items.length - inserted.length };
    }),

  getById: publicProcedure.input(z.object({ id: z.number() })).query(async ({ input }) => {
    const [row] = await db.select().from(articles).where(eq(articles.id, input.id));
    return row;
  }),

  markRead: publicProcedure.input(z.object({ ids: z.array(z.number()).min(1) })).mutation(async ({ input }) => {
    const updated = await db.update(articles).set({ read: true, readAt: new Date() }).where(inArray(articles.id, input.ids)).returning();
    if (updated.length > 0) {
      try {
        // Meilisearch's addDocuments upserts by primary key, so this
        // re-indexes the same doc ids with the now-accurate `read: true`
        // field — otherwise search.ts's read=false post-filter would keep
        // showing these as unread in search results indefinitely.
        await getMeiliClient().index(ARTICLES_INDEX).addDocuments(updated);
      } catch (err) {
        console.error("Failed to reindex read articles in Meilisearch:", err);
      }
    }
    return { updated: input.ids.length };
  }),

  markUnread: publicProcedure.input(z.object({ id: z.number() })).mutation(async ({ input }) => {
    const updated = await db.update(articles).set({ read: false, readAt: null }).where(eq(articles.id, input.id)).returning();
    if (updated.length > 0) {
      try {
        await getMeiliClient().index(ARTICLES_INDEX).addDocuments(updated);
      } catch (err) {
        console.error("Failed to reindex unread article in Meilisearch:", err);
      }
    }
    return { updated: updated.length };
  }),

  markCategoryRead: publicProcedure.input(z.object({ categoryId: z.number() })).mutation(async ({ input }) => {
    const updated = await db.update(articles).set({ read: true, readAt: new Date() })
      .where(and(eq(articles.categoryId, input.categoryId), eq(articles.read, false))).returning();
    if (updated.length > 0) {
      try {
        await getMeiliClient().index(ARTICLES_INDEX).addDocuments(updated);
      } catch (err) {
        console.error("Failed to reindex read articles in Meilisearch:", err);
      }
    }
    return { updated: updated.length };
  }),

  markFeedRead: publicProcedure
    .input(z.object({ feedId: z.number(), olderThanDays: z.number().positive().optional() }))
    .mutation(async ({ input }) => {
      const conditions = [eq(articles.feedId, input.feedId), eq(articles.read, false)];
      if (input.olderThanDays) {
        // Sin fecha de publicación no se puede saber su antigüedad: se excluyen.
        conditions.push(lt(articles.publishedAt, new Date(Date.now() - input.olderThanDays * 86_400_000)));
      }
      const updated = await db.update(articles).set({ read: true, readAt: new Date() }).where(and(...conditions)).returning();
      if (updated.length > 0) {
        try {
          await getMeiliClient().index(ARTICLES_INDEX).addDocuments(updated);
        } catch (err) {
          console.error("Failed to reindex read articles in Meilisearch:", err);
        }
      }
      return { updated: updated.length };
    }),

  markAllRead: publicProcedure
    .input(z.object({
      olderThanDays: z.number().positive().optional(),
      categoryId: z.number().optional(),
      feedId: z.number().optional(),
    }))
    .mutation(async ({ input }) => {
      const conditions = [eq(articles.read, false)];
      if (input.categoryId) conditions.push(eq(articles.categoryId, input.categoryId));
      if (input.feedId) conditions.push(eq(articles.feedId, input.feedId));
      if (input.olderThanDays) {
        // Sin fecha de publicación no se puede saber su antigüedad: se excluyen.
        conditions.push(lt(articles.publishedAt, new Date(Date.now() - input.olderThanDays * 86_400_000)));
      }
      const updated = await db.update(articles).set({ read: true, readAt: new Date() }).where(and(...conditions)).returning();
      if (updated.length > 0) {
        try {
          await getMeiliClient().index(ARTICLES_INDEX).addDocuments(updated);
        } catch (err) {
          console.error("Failed to reindex read articles in Meilisearch:", err);
        }
      }
      return { updated: updated.length };
    }),

  // Deshace los "marcar leídas" masivos: todas las leídas que sigan en BD vuelven a no leídas.
  restoreAllUnread: publicProcedure.mutation(async () => {
    const updated = await db.update(articles).set({ read: false, readAt: null }).where(eq(articles.read, true)).returning();
    for (let i = 0; i < updated.length; i += 1000) {
      try {
        await getMeiliClient().index(ARTICLES_INDEX).addDocuments(updated.slice(i, i + 1000));
      } catch (err) {
        console.error("Failed to reindex restored articles in Meilisearch:", err);
      }
    }
    return { updated: updated.length };
  }),

  unreadCounts: publicProcedure.query(async () => {
    const rows = await db.select({ feedId: articles.feedId }).from(articles).where(eq(articles.read, false));
    const counts: Record<number, number> = {};
    for (const r of rows) if (r.feedId) counts[r.feedId] = (counts[r.feedId] ?? 0) + 1;
    return counts;
  }),
});
