import { describe, it, expect, vi, afterAll } from "vitest";
import { pollFeeds } from "./pollFeeds";
import { db, feeds, articles, languages } from "@pulso/db";
import { eq } from "drizzle-orm";
import * as feedParser from "@pulso/shared/src/feed-parser";

const SAMPLE_ITEMS = [
  { guid: "1", link: "https://x/1", title: "One", author: null, contentHtml: "<p>1</p>", publishedAt: new Date() },
];

describe("pollFeeds", () => {
  afterAll(async () => {
    await db.delete(articles);
    await db.delete(feeds);
    await db.delete(languages).where(eq(languages.code, "de"));
  });

  it("skips feeds whose language is disabled and polls feeds with enabled languages", async () => {
    vi.spyOn(feedParser, "fetchAndParseFeed").mockResolvedValue(SAMPLE_ITEMS);
    await db.insert(languages).values({ code: "de", name: "Deutsch", enabled: false });

    const [enabledFeed] = await db.insert(feeds).values({ name: "EN Feed", url: "https://en/rss", language: "en" }).returning();
    const [disabledFeed] = await db.insert(feeds).values({ name: "DE Feed", url: "https://de/rss", language: "de" }).returning();

    await pollFeeds();

    const enabledArticles = await db.select().from(articles).where(eq(articles.feedId, enabledFeed.id));
    const disabledArticles = await db.select().from(articles).where(eq(articles.feedId, disabledFeed.id));
    expect(enabledArticles).toHaveLength(1);
    expect(disabledArticles).toHaveLength(0);
  });
});

describe("pollFeeds dedupe", () => {
  it("does not insert an article already existing from another feed", async () => {
    vi.spyOn(feedParser, "fetchAndParseFeed").mockResolvedValue([
      { guid: "z1", link: "https://other/z", title: "  Same  News ", author: null, contentHtml: "", publishedAt: new Date() },
    ]);
    const [a] = await db.insert(feeds).values({ name: "A", url: "https://a/rss", language: "en" }).returning();
    await db.insert(articles).values({ feedId: a.id, guid: "orig", link: "https://a/z", title: "same news" });
    const [b] = await db.insert(feeds).values({ name: "B", url: "https://b/rss", language: "en" }).returning();
    await pollFeeds();
    expect(await db.select().from(articles).where(eq(articles.feedId, b.id))).toHaveLength(0);
    await db.delete(articles); await db.delete(feeds);
  });
});
