import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { searchRouter } from "./search";
import { getMeiliClient, ARTICLES_INDEX } from "@pulso/shared/src/meilisearch";
import { db, articles, feeds } from "@pulso/db";

describe("searchRouter", () => {
  let feedId: number;

  beforeAll(async () => {
    const [feed] = await db.insert(feeds).values({ name: "F", url: "https://f" }).returning();
    feedId = feed.id;
    const [article] = await db.insert(articles).values({ feedId, guid: "s1", link: "https://f/s1", title: "Searchable Kangaroo Article" }).returning();
    await getMeiliClient().index(ARTICLES_INDEX).addDocuments([article]);
    await new Promise((r) => setTimeout(r, 500)); // allow Meilisearch to index
  });

  afterAll(async () => {
    await db.delete(articles);
    await db.delete(feeds);
  });

  it("finds unread articles matching the query", async () => {
    const caller = searchRouter.createCaller({});
    const result = await caller.query({ q: "Kangaroo", scope: "unread" });
    expect(result.articles.some((a) => a.title.includes("Kangaroo"))).toBe(true);
  });
});
