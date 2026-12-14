import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { feedsRouter, insertNewArticles } from "./feeds";
import { db, feeds, articles, categories } from "@pulso/db";
import { eq } from "drizzle-orm";
import * as feedParser from "@pulso/shared/src/feed-parser";

const SAMPLE_ITEMS = [
  { guid: "1", link: "https://x/1", title: "One", author: null, contentHtml: "<p>1</p>", publishedAt: new Date() },
  { guid: "2", link: "https://x/2", title: "Two", author: null, contentHtml: "<p>2</p>", publishedAt: new Date() },
];

describe("feedsRouter", () => {
  // create() resolves the feed URL and sniffs its language over the network; keep tests offline.
  beforeEach(() => {
    vi.spyOn(feedParser, "discoverFeedUrl").mockImplementation(async (url) => url);
    vi.spyOn(feedParser, "detectFeedLanguage").mockResolvedValue(null);
  });
  // Articles are deduplicated by link/title across feeds, so tests sharing
  // SAMPLE_ITEMS must not see each other's rows.
  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete(articles);
    await db.delete(feeds);
    await db.delete(categories);
  });

  it("creates a feed and imports its articles without duplicates", async () => {
    vi.spyOn(feedParser, "fetchAndParseFeed").mockResolvedValue(SAMPLE_ITEMS);
    const caller = feedsRouter.createCaller({});
    const feed = await caller.create({ name: "Test Feed", url: "https://x/rss", categoryId: null });
    const list = await caller.list();
    expect(list.find((f) => f.id === feed.id)).toBeTruthy();

    const rows = await db.select().from(articles).where(eq(articles.feedId, feed.id));
    expect(rows).toHaveLength(2);

    // re-polling the SAME feed with the same items must not create duplicates
    await insertNewArticles(feed.id, null);
    const rowsAfter = await db.select().from(articles).where(eq(articles.feedId, feed.id));
    expect(rowsAfter).toHaveLength(2);
  });

  it("deletes a feed and removes non-bookmarked articles but keeps bookmarked ones", async () => {
    vi.spyOn(feedParser, "fetchAndParseFeed").mockResolvedValue(SAMPLE_ITEMS);
    const caller = feedsRouter.createCaller({});
    const feed = await caller.create({ name: "ToDelete", url: "https://z/rss", categoryId: null });
    const feedArticles = await db.select().from(articles).where(eq(articles.feedId, feed.id));
    expect(feedArticles).toHaveLength(2);
    const [bookmarkedArticle, otherArticle] = feedArticles;
    await db.update(articles).set({ bookmarked: true }).where(eq(articles.id, bookmarkedArticle.id));

    await caller.delete({ id: feed.id });

    const remaining = await db.select().from(articles);
    const stillThere = remaining.find((a) => a.id === bookmarkedArticle.id);
    expect(stillThere).toBeTruthy();
    expect(stillThere!.feedId).toBeNull();

    const deletedOne = remaining.find((a) => a.id === otherArticle.id);
    expect(deletedOne).toBeUndefined();
  });
});
