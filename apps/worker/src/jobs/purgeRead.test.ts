import { describe, it, expect, afterAll } from "vitest";
import { purgeRead } from "./purgeRead";
import { db, articles, feeds, settings } from "@pulso/db";
import { eq } from "drizzle-orm";

describe("purgeRead", () => {
  afterAll(async () => {
    await db.delete(articles);
    await db.delete(feeds);
    await db.delete(settings);
  });

  it("deletes read, non-bookmarked articles older than the configured threshold", async () => {
    await db.insert(settings).values({ key: "purge_read_after_hours", value: "1" });
    const [feed] = await db.insert(feeds).values({ name: "F", url: "https://f" }).returning();
    const old = new Date(Date.now() - 2 * 3600 * 1000);
    const [oldRead] = await db.insert(articles).values({ feedId: feed.id, guid: "a", link: "https://f/a", title: "Old", read: true, readAt: old }).returning();
    const [recentRead] = await db.insert(articles).values({ feedId: feed.id, guid: "b", link: "https://f/b", title: "Recent", read: true, readAt: new Date() }).returning();
    const [oldBookmarked] = await db.insert(articles).values({ feedId: feed.id, guid: "c", link: "https://f/c", title: "Kept", read: true, readAt: old, bookmarked: true }).returning();

    const deletedCount = await purgeRead();
    expect(deletedCount).toBe(1);

    const remaining = await db.select().from(articles);
    const ids = remaining.map((a) => a.id);
    expect(ids).not.toContain(oldRead.id);
    expect(ids).toContain(recentRead.id);
    expect(ids).toContain(oldBookmarked.id);
  });
});
