import { describe, it, expect } from "vitest";
import { parseFeed, resolveGuid } from "./feed-parser";

const SAMPLE_RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <title>Sample Feed</title>
  <item>
    <title>Hello World</title>
    <link>https://example.com/hello</link>
    <guid>abc-123</guid>
    <description><![CDATA[<p>Body <img src="https://example.com/img.png"/></p>]]></description>
    <pubDate>Mon, 01 Sep 2026 10:00:00 GMT</pubDate>
  </item>
  <item>
    <title>No Guid Item</title>
    <link>https://example.com/no-guid</link>
    <description>Plain text</description>
  </item>
</channel></rss>`;

describe("parseFeed", () => {
  it("parses items with title, link, html content and date", async () => {
    const items = await parseFeed(SAMPLE_RSS);
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe("Hello World");
    expect(items[0].link).toBe("https://example.com/hello");
    expect(items[0].guid).toBe("abc-123");
    expect(items[0].contentHtml).toContain("<img");
    expect(items[0].publishedAt).toBeInstanceOf(Date);
  });
});

describe("resolveGuid", () => {
  it("uses guid when present", () => {
    expect(resolveGuid({ guid: "abc-123", link: "https://x/y", title: "t", author: null, contentHtml: null, publishedAt: null })).toBe("abc-123");
  });

  it("falls back to link when guid is missing", () => {
    expect(resolveGuid({ guid: null, link: "https://example.com/no-guid", title: "t", author: null, contentHtml: null, publishedAt: null })).toBe("https://example.com/no-guid");
  });
});
