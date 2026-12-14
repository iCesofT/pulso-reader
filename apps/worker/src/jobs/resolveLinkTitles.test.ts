import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../lib/scraper", () => ({ fetchPageTitles: vi.fn() }));

import { resolveLinkTitles, MAX_ATTEMPTS } from "./resolveLinkTitles";
import { fetchPageTitles } from "../lib/scraper";
import { db, readLaterLinks } from "@pulso/db";
import { eq } from "drizzle-orm";

describe("resolveLinkTitles", () => {
  afterEach(async () => {
    vi.mocked(fetchPageTitles).mockReset();
    await db.delete(readLaterLinks);
  });

  it("replaces the placeholder title of pending links with the real one", async () => {
    const [link] = await db.insert(readLaterLinks).values({ url: "https://m/a-1", title: "A", titlePending: true }).returning();
    await db.insert(readLaterLinks).values({ url: "https://m/done", title: "Done" });
    vi.mocked(fetchPageTitles).mockResolvedValue(new Map([["https://m/a-1", { ok: true, title: "Real title" }]]));

    await resolveLinkTitles();

    expect(fetchPageTitles).toHaveBeenCalledWith(["https://m/a-1"]); // non-pending links are not refetched
    const [row] = await db.select().from(readLaterLinks).where(eq(readLaterLinks.id, link.id));
    expect(row).toMatchObject({ title: "Real title", titlePending: false });
  });

  it("keeps the placeholder and stops retrying after MAX_ATTEMPTS failures", async () => {
    const [link] = await db.insert(readLaterLinks).values({ url: "https://m/b", title: "B", titlePending: true }).returning();
    vi.mocked(fetchPageTitles).mockImplementation(async (urls) =>
      new Map(urls.map((u) => [u, { ok: false as const, reason: "Bloqueado" }])));

    for (let i = 0; i < MAX_ATTEMPTS + 1; i++) await resolveLinkTitles();

    expect(fetchPageTitles).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    const [row] = await db.select().from(readLaterLinks).where(eq(readLaterLinks.id, link.id));
    expect(row).toMatchObject({ title: "B", titlePending: false, titleAttempts: MAX_ATTEMPTS });
  });

  it("does nothing (no browser launched) when no link is pending", async () => {
    await resolveLinkTitles();
    expect(fetchPageTitles).not.toHaveBeenCalled();
  });
});
