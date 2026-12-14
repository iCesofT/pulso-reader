import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../lib/scraper", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/scraper")>()),
  scrapeUrl: vi.fn().mockResolvedValue({
    title: "Tool", contentHtml: "<p>x</p>", contentText: "x", excerpt: "x",
    siteName: "s", faviconUrl: null, leadImageUrl: null,
  }),
}));
vi.mock("@pulso/shared/src/ollama", () => ({ suggestTags: vi.fn() }));
vi.mock("@pulso/shared/src/meilisearch", () => ({
  BOOKMARKS_INDEX: "bookmarks",
  getMeiliClient: () => ({ index: () => ({ addDocuments: vi.fn().mockResolvedValue({}) }) }),
}));

import { processScrapeJobs } from "./processScrapeJobs";
import { suggestTags } from "@pulso/shared/src/ollama";
import { db, bookmarks, scrapeJobs, articles } from "@pulso/db";
import { scrapeUrl, BlockedPageError } from "../lib/scraper";

describe("processScrapeJobs tags", () => {
  afterEach(async () => {
    await db.delete(bookmarks);
    await db.delete(scrapeJobs);
    await db.delete(articles);
  });

  it("merges job tags with LLM suggestions, normalized and deduped", async () => {
    vi.mocked(suggestTags).mockResolvedValue(["ia", "herramientas"]);
    await db.insert(scrapeJobs).values({ url: "https://t/1", tags: ["Herramientas"] });
    await processScrapeJobs();
    const [b] = await db.select().from(bookmarks);
    expect(b.tags).toEqual(["herramientas", "ia"]);
  });

  it("keeps job tags when the LLM suggests nothing", async () => {
    vi.mocked(suggestTags).mockResolvedValue([]);
    await db.insert(scrapeJobs).values({ url: "https://t/2", tags: ["tools"] });
    await processScrapeJobs();
    const [b] = await db.select().from(bookmarks);
    expect(b.tags).toEqual(["tools"]);
  });

  it("marks the job failed (no bookmark) when the page is blocked and there is no feed article", async () => {
    vi.mocked(suggestTags).mockResolvedValue([]);
    vi.mocked(scrapeUrl).mockRejectedValueOnce(new BlockedPageError("Bloqueado por protección anti-bot (Cloudflare)"));
    await db.insert(scrapeJobs).values({ url: "https://t/3" });
    await processScrapeJobs();
    expect(await db.select().from(bookmarks)).toHaveLength(0);
    const [j] = await db.select().from(scrapeJobs);
    expect(j.status).toBe("failed");
    expect(j.error).toMatch(/Cloudflare/);
  });

  it("falls back to the RSS content when the page is blocked and the job has an article", async () => {
    vi.mocked(suggestTags).mockResolvedValue([]);
    vi.mocked(scrapeUrl).mockRejectedValueOnce(new BlockedPageError("Bloqueado por protección anti-bot (Cloudflare)"));
    const [a] = await db.insert(articles).values({
      guid: "g4", link: "https://t/4", title: "Artículo del feed",
      summaryHtml: "<p>Resumen del artículo que venía en el RSS.</p>",
    }).returning();
    await db.insert(scrapeJobs).values({ url: "https://t/4", articleId: a.id });
    await processScrapeJobs();
    const [b] = await db.select().from(bookmarks);
    expect(b.title).toBe("Artículo del feed");
    expect(b.contentText).toContain("Resumen del artículo");
    const [j] = await db.select().from(scrapeJobs);
    expect(j.status).toBe("done");
    expect(j.error).toMatch(/RSS/);
  });
});
