import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from "vitest";
import { articlesRouter } from "./articles";
import { db, articles, feeds, readLaterLinks } from "@pulso/db";
import { eq } from "drizzle-orm";

describe("articlesRouter", () => {
  afterAll(async () => {
    await db.delete(articles);
    await db.delete(feeds);
  });

  it("paginates unread articles newest-first via a compound keyset cursor, with no duplicates or gaps", async () => {
    const [feed] = await db.insert(feeds).values({ name: "F", url: "https://f" }).returning();

    // Explicit, unambiguous publishedAt values. B and C share the same
    // publishedAt to exercise the tie-break branch (eq(publishedAt) AND
    // title/id after the cursor). G1 and G2 both have publishedAt: null - the
    // query forces `NULLS LAST` in the ORDER BY, so nulls sort after every
    // dated article, tie-broken among themselves by title ASC, then id ASC.
    // Inserted out of chronological order so id does NOT correlate with
    // publishedAt rank - this is what the old single-column `lt(id, cursor)`
    // cursor got wrong.
    const [a] = await db.insert(articles).values({
      feedId: feed.id, guid: "gA", link: "https://f/A", title: "Article A (newest)",
      publishedAt: new Date("2026-01-05T00:00:00Z"),
    }).returning();
    const [c] = await db.insert(articles).values({
      feedId: feed.id, guid: "gC", link: "https://f/C", title: "Article C (tie, inserted first)",
      publishedAt: new Date("2026-01-03T00:00:00Z"),
    }).returning();
    const [b] = await db.insert(articles).values({
      feedId: feed.id, guid: "gB", link: "https://f/B", title: "Article B (tie, inserted second)",
      publishedAt: new Date("2026-01-03T00:00:00Z"),
    }).returning();
    const [d] = await db.insert(articles).values({
      feedId: feed.id, guid: "gD", link: "https://f/D", title: "Article D (oldest dated)",
      publishedAt: new Date("2026-01-01T00:00:00Z"),
    }).returning();
    const [g1] = await db.insert(articles).values({
      feedId: feed.id, guid: "gG1", link: "https://f/G1", title: "Article G1 (null date, inserted first)",
      publishedAt: null,
    }).returning();
    const [g2] = await db.insert(articles).values({
      feedId: feed.id, guid: "gG2", link: "https://f/G2", title: "Article G2 (null date, inserted second)",
      publishedAt: null,
    }).returning();

    // True order under `publishedAt DESC NULLS LAST, title ASC, id ASC`:
    // A (Jan 5) > B (Jan 3, title "Article B" < "Article C") > C > D (Jan 1) > G1 (null, "…G1" < "…G2") > G2
    const expectedOrder = [a.id, b.id, c.id, d.id, g1.id, g2.id];

    const caller = articlesRouter.createCaller({});

    // limit: 5 makes page 1 span the exact boundary the null-ordering bug was
    // found on: item 4 (D) has a real date, item 5 (G2) is the first
    // null-dated article - both returned within the SAME page.
    const page1 = await caller.listUnread({ limit: 5, feedId: feed.id });
    expect(page1.items.map((i) => i.id)).toEqual(expectedOrder.slice(0, 5)); // [A, B, C, D, G1]
    expect(page1.nextCursor).toEqual({ id: g1.id, publishedAt: null });

    // Page 2 starts from a null cursor (G1) and must correctly continue
    // delivering the remaining null-dated article (G2) via the isNull
    // branch, ordered by title, with no early termination.
    const page2 = await caller.listUnread({ limit: 5, feedId: feed.id, cursor: page1.nextCursor! });
    expect(page2.items.map((i) => i.id)).toEqual(expectedOrder.slice(5, 6)); // [G2]
    expect(page2.nextCursor).toBeNull();

    const allIds = [...page1.items, ...page2.items].map((i) => i.id);
    expect(allIds).toEqual(expectedOrder);
    expect(new Set(allIds).size).toBe(expectedOrder.length);
  });

  it("surfaces null-publishedAt articles in a later page even when a page boundary lands inside the real-dated block (non-null cursor)", async () => {
    const [feed] = await db.insert(feeds).values({ name: "F3", url: "https://f3" }).returning();

    // 4 real-dated articles with distinct dates, plus 2 null-dated ones.
    // True order (publishedAt DESC NULLS LAST, title ASC, id ASC): A2, B2, C2, D2, G1, G2.
    // With limit: 2, page boundaries land at [A2,B2] | [C2,D2] | [G1,G2] - the
    // second page's cursor (D2) is real-dated, yet the third page must still
    // surface the null-dated articles. Before the isNull(publishedAt) disjunct
    // was added to the non-null cursor branch, this page came back empty and
    // nextCursor was null, silently dropping G1/G2 forever.
    const [a2] = await db.insert(articles).values({
      feedId: feed.id, guid: "hA2", link: "https://f3/A2", title: "A2",
      publishedAt: new Date("2026-01-05T00:00:00Z"),
    }).returning();
    const [b2] = await db.insert(articles).values({
      feedId: feed.id, guid: "hB2", link: "https://f3/B2", title: "B2",
      publishedAt: new Date("2026-01-04T00:00:00Z"),
    }).returning();
    const [c2] = await db.insert(articles).values({
      feedId: feed.id, guid: "hC2", link: "https://f3/C2", title: "C2",
      publishedAt: new Date("2026-01-03T00:00:00Z"),
    }).returning();
    const [d2] = await db.insert(articles).values({
      feedId: feed.id, guid: "hD2", link: "https://f3/D2", title: "D2",
      publishedAt: new Date("2026-01-02T00:00:00Z"),
    }).returning();
    const [g1] = await db.insert(articles).values({
      feedId: feed.id, guid: "hG1", link: "https://f3/G1", title: "G1 (null, inserted first)",
      publishedAt: null,
    }).returning();
    const [g2] = await db.insert(articles).values({
      feedId: feed.id, guid: "hG2", link: "https://f3/G2", title: "G2 (null, inserted second)",
      publishedAt: null,
    }).returning();

    const expectedOrder = [a2.id, b2.id, c2.id, d2.id, g1.id, g2.id];
    const caller = articlesRouter.createCaller({});

    const page1 = await caller.listUnread({ limit: 2, feedId: feed.id });
    expect(page1.items.map((i) => i.id)).toEqual(expectedOrder.slice(0, 2)); // [A2, B2]
    expect(page1.nextCursor?.publishedAt).not.toBeNull();

    const page2 = await caller.listUnread({ limit: 2, feedId: feed.id, cursor: page1.nextCursor! });
    expect(page2.items.map((i) => i.id)).toEqual(expectedOrder.slice(2, 4)); // [C2, D2]
    expect(page2.nextCursor).not.toBeNull();
    expect(page2.nextCursor?.publishedAt).not.toBeNull(); // cursor is still real-dated (D2)

    const page3 = await caller.listUnread({ limit: 2, feedId: feed.id, cursor: page2.nextCursor! });
    expect(page3.items.map((i) => i.id)).toEqual(expectedOrder.slice(4, 6)); // [G1, G2] - must NOT be dropped
    expect(page3.nextCursor).toBeNull();

    const allIds = [...page1.items, ...page2.items, ...page3.items].map((i) => i.id);
    expect(allIds).toEqual(expectedOrder);
    expect(new Set(allIds).size).toBe(expectedOrder.length);
  });

  it("resolves a page boundary landing exactly on one of two same-publishedAt articles via the tie-break sub-clause", async () => {
    const [feed] = await db.insert(feeds).values({ name: "F4", url: "https://f4" }).returning();

    // C and B share the exact same publishedAt. C is inserted first (lower
    // id), B second, yet B sorts first under the title ASC tie-break.
    // limit: 1 makes B - a tied-date article - the LAST (only) item of page
    // 1, so its nextCursor is {id: B.id, publishedAt: sharedDate}: a cursor
    // whose date exactly matches another still-unread row. This drives the
    // `and(eq(articles.publishedAt, publishedAt), after)` (title/id after the cursor)
    // sub-clause against a real, non-empty match - previously untested. Page
    // 2 must land on C (not repeat B, not skip past the tied date entirely).
    const sharedDate = new Date("2026-02-01T00:00:00Z");
    const [c] = await db.insert(articles).values({
      feedId: feed.id, guid: "tC", link: "https://f4/C", title: "C (tie, inserted first)",
      publishedAt: sharedDate,
    }).returning();
    const [b] = await db.insert(articles).values({
      feedId: feed.id, guid: "tB", link: "https://f4/B", title: "B (tie, inserted second, higher id)",
      publishedAt: sharedDate,
    }).returning();

    const caller = articlesRouter.createCaller({});

    const page1 = await caller.listUnread({ limit: 1, feedId: feed.id });
    expect(page1.items.map((i) => i.id)).toEqual([b.id]);
    expect(page1.nextCursor).toEqual({ id: b.id, publishedAt: sharedDate });

    const page2 = await caller.listUnread({ limit: 1, feedId: feed.id, cursor: page1.nextCursor! });
    expect(page2.items.map((i) => i.id)).toEqual([c.id]); // must land on C, not repeat B or skip it
    expect(page2.nextCursor).toBeNull();
  });

  it("marks a batch of articles as read", async () => {
    const [feed] = await db.insert(feeds).values({ name: "F2", url: "https://f2" }).returning();
    const [a1] = await db.insert(articles).values({ feedId: feed.id, guid: "x1", link: "https://f2/1", title: "X1" }).returning();
    const caller = articlesRouter.createCaller({});
    await caller.markRead({ ids: [a1.id] });
    const [row] = await db.select().from(articles).where(eq(articles.id, a1.id));
    expect(row.read).toBe(true);
    expect(row.readAt).toBeInstanceOf(Date);
  });
});

describe("read later duplicates", () => {
  const caller = () => articlesRouter.createCaller({});
  beforeEach(() => {
    // addLink looks up the page title; keep tests offline.
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await db.delete(readLaterLinks);
    await db.delete(articles);
    await db.delete(feeds);
  });

  it("addLink rejects a page already in the list, even with a trivially different URL", async () => {
    await caller().addLink({ url: "https://example.com/p" });
    await expect(caller().addLink({ url: "http://www.example.com/p/?utm_source=x" })).rejects.toThrow("ya está en Leer después");
    expect(await db.select().from(readLaterLinks)).toHaveLength(1);
  });

  it("addLink stores the og:title of the page", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      `<html><head><title>Raw | Site</title><meta property="og:title" content="Clean &amp; nice"></head></html>`, { status: 200 })));
    await caller().addLink({ url: "https://example.com/og" });
    const [row] = await db.select().from(readLaterLinks);
    expect(row.title).toBe("Clean & nice");
    expect(row.titlePending).toBe(false);
  });

  it("addLink does not store an anti-bot challenge title; derives one from the URL instead", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      `<html><head><title>Just a moment...</title></head><body><script>window._cf_chl_opt={}</script></body></html>`, { status: 403 })));
    await caller().addLink({ url: "https://medium.com/javarevisited/spring-boot-flowable-bpmn-2-0-6369ba34c26b" });
    const [row] = await db.select().from(readLaterLinks);
    expect(row.title).toBe("Spring boot flowable bpmn 2 0");
    expect(row.titlePending).toBe(true); // the worker will retry with a real browser
  });

  it("addLink rejects a page already queued as a feed article", async () => {
    const [feed] = await db.insert(feeds).values({ name: "RL", url: "https://rl" }).returning();
    await db.insert(articles).values({ feedId: feed.id, guid: "rl1", link: "https://example.com/n", title: "N", readLaterAt: new Date() });
    await expect(caller().addLink({ url: "https://example.com/n#x" })).rejects.toThrow("ya está en Leer después");
  });

  it("toggleReadLater rejects adding an article whose page is already queued, but still allows removing", async () => {
    const [feed] = await db.insert(feeds).values({ name: "RL2", url: "https://rl2" }).returning();
    await caller().addLink({ url: "https://example.com/m" });
    const [a] = await db.insert(articles).values({ feedId: feed.id, guid: "rl2", link: "https://example.com/m/", title: "M" }).returning();
    await expect(caller().toggleReadLater({ id: a.id })).rejects.toThrow("ya está en Leer después");

    const [b] = await db.insert(articles).values({ feedId: feed.id, guid: "rl3", link: "https://example.com/other", title: "O" }).returning();
    expect((await caller().toggleReadLater({ id: b.id }))?.readLaterAt).not.toBeNull();
    expect((await caller().toggleReadLater({ id: b.id }))?.readLaterAt).toBeNull();
  });
});

describe("read later export/import", () => {
  const caller = () => articlesRouter.createCaller({});
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await db.delete(readLaterLinks);
    await db.delete(articles);
    await db.delete(feeds);
  });

  it("exports links and queued articles newest-first, hiding placeholder titles", async () => {
    const [feed] = await db.insert(feeds).values({ name: "EX", url: "https://ex" }).returning();
    await db.insert(articles).values({ feedId: feed.id, guid: "ex1", link: "https://example.com/art", title: "Art", readLaterAt: new Date("2026-01-03T00:00:00Z") });
    await db.insert(articles).values({ feedId: feed.id, guid: "ex2", link: "https://example.com/not-queued", title: "No" });
    await db.insert(readLaterLinks).values([
      { url: "https://example.com/a", title: "A", createdAt: new Date("2026-01-02T00:00:00Z") },
      { url: "https://example.com/b", title: "B guess", titlePending: true, createdAt: new Date("2026-01-01T00:00:00Z") },
    ]);
    const out = await caller().exportReadLater();
    expect(out.format).toBe("pulso-reader/read-later");
    expect(out.items).toEqual([
      { url: "https://example.com/art", title: "Art", addedAt: "2026-01-03T00:00:00.000Z" },
      { url: "https://example.com/a", title: "A", addedAt: "2026-01-02T00:00:00.000Z" },
      { url: "https://example.com/b", title: null, addedAt: "2026-01-01T00:00:00.000Z" },
    ]);
  });

  it("imports new pages, skipping ones already queued or repeated in the file", async () => {
    await caller().addLink({ url: "https://example.com/old" });
    const r = await caller().importReadLater({ items: [
      { url: "https://www.example.com/old/" },
      { url: "https://example.com/new", title: "New", addedAt: "2025-05-05T00:00:00.000Z" },
      { url: "https://example.com/new?utm_source=x" },
      { url: "https://example.com/untitled-page" },
    ] });
    expect(r).toEqual({ added: 2, skipped: 2 });
    const rows = await db.select().from(readLaterLinks);
    const byUrl = Object.fromEntries(rows.map((l) => [l.url, l]));
    expect(byUrl["https://example.com/new"].title).toBe("New");
    expect(byUrl["https://example.com/new"].titlePending).toBe(false);
    expect(byUrl["https://example.com/new"].createdAt.toISOString()).toBe("2025-05-05T00:00:00.000Z");
    expect(byUrl["https://example.com/untitled-page"].titlePending).toBe(true); // worker resolves it
  });

  it("round-trips an export through import", async () => {
    await db.insert(readLaterLinks).values({ url: "https://example.com/rt", title: "RT" });
    const exported = await caller().exportReadLater();
    await db.delete(readLaterLinks);
    expect(await caller().importReadLater({ items: exported.items })).toEqual({ added: 1, skipped: 0 });
    const [row] = await db.select().from(readLaterLinks);
    expect(row.title).toBe("RT");
  });
});
