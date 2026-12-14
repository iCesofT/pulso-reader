import { describe, it, expect, afterEach } from "vitest";
import { bookmarksRouter } from "./bookmarks";
import { db, bookmarks, scrapeJobs } from "@pulso/db";

const caller = () => bookmarksRouter.createCaller({});
const mk = (url: string, tags: string[] = []) =>
  db.insert(bookmarks).values({ url, title: url, tags }).returning().then((r) => r[0]);

describe("bookmarks tags", () => {
  afterEach(async () => {
    await db.delete(bookmarks);
    await db.delete(scrapeJobs);
  });

  it("setTags normalizes and dedupes", async () => {
    const b = await mk("https://a/1");
    const r = await caller().setTags({ id: b.id, tags: [" IA ", "ia", "Herramientas"] });
    expect(r.tags).toEqual(["ia", "herramientas"]);
  });

  it("list filters by tag", async () => {
    await mk("https://a/1", ["ia"]);
    await mk("https://a/2", ["otros"]);
    const { items } = await caller().list({ tag: "ia" });
    expect(items.map((i) => i.url)).toEqual(["https://a/1"]);
  });

  it("listTags returns distinct sorted tags", async () => {
    await mk("https://a/1", ["b", "a"]);
    await mk("https://a/2", ["a", "c"]);
    expect(await caller().listTags()).toEqual(["a", "b", "c"]);
  });

  it("saveFromUrl stores normalized tags on the job", async () => {
    await caller().saveFromUrl({ url: "https://a/9", tags: ["Tools"] });
    const [job] = await db.select().from(scrapeJobs);
    expect(job.tags).toEqual(["tools"]);
  });

  it("exportCsv includes tags and importCsv reads them", async () => {
    await mk("https://a/1", ["ia", "herramientas"]);
    const csv = await caller().exportCsv();
    expect(csv.split("\n")[0]).toContain("tags");
    expect(csv).toContain("ia;herramientas");
    await db.delete(bookmarks);
    await caller().importCsv({ csv });
    const [job] = await db.select().from(scrapeJobs);
    expect(job.tags).toEqual(["ia", "herramientas"]);
  });
});

describe("bookmarks duplicates", () => {
  afterEach(async () => {
    await db.delete(bookmarks);
    await db.delete(scrapeJobs);
  });

  it("saveFromUrl rejects a page already saved, even with a trivially different URL", async () => {
    await mk("https://example.com/post/1");
    await expect(caller().saveFromUrl({ url: "http://www.example.com/post/1/?utm_source=x#top" }))
      .rejects.toThrow("ya está guardada");
  });

  it("saveFromUrl rejects a page already queued for scraping", async () => {
    await caller().saveFromUrl({ url: "https://example.com/q" });
    await expect(caller().saveFromUrl({ url: "https://example.com/q/" })).rejects.toThrow("ya está guardada");
    expect(await db.select().from(scrapeJobs)).toHaveLength(1);
  });

  it("importCsv skips pages already saved or queued and duplicates within the file", async () => {
    await mk("https://example.com/a");
    await caller().saveFromUrl({ url: "https://example.com/b" });
    const csv = "url\nhttps://www.example.com/a\nhttps://example.com/b?utm_medium=z\nhttps://example.com/c\nhttp://example.com/c/\n";
    const r = await caller().importCsv({ csv });
    expect(r.created).toBe(1);
    expect(r.skipped).toHaveLength(3);
  });
});
