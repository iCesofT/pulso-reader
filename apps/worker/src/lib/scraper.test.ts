import { describe, it, expect } from "vitest";
import { extractFromHtml, detectBlockedPage } from "./scraper";

const SAMPLE_HTML = `
<html><head><title>Ignored</title></head>
<body>
  <article>
    <h1>Real Title</h1>
    <p>Some paragraph of real article content that is long enough to be picked up by readability heuristics repeated for length.</p>
    <img src="https://example.com/photo.jpg" />
  </article>
</body></html>`;

describe("extractFromHtml", () => {
  it("extracts title, html, text and lead image from raw page html", () => {
    const result = extractFromHtml(SAMPLE_HTML, "https://example.com/article");
    expect(result.title).toContain("Real Title");
    expect(result.contentHtml).toContain("<img");
    expect(result.contentText).toContain("Some paragraph");
    expect(result.leadImageUrl).toBe("https://example.com/photo.jpg");
  });
});

describe("detectBlockedPage", () => {
  const CF_BLOCK = `<html><head><title>Attention Required! | Cloudflare</title></head>
<body><div id="cf-error-details"><h2>Why have I been blocked?</h2>
<p>This website is using a security service to protect itself from online attacks.</p>
<span>Cloudflare Ray ID: 8abc</span></div></body></html>`;

  it("flags the Cloudflare 'Why have I been blocked?' page", () => {
    expect(detectBlockedPage(403, CF_BLOCK, "Attention Required! | Cloudflare")).toMatch(/anti-bot.*Cloudflare/);
  });

  it("flags the block page even if served with HTTP 200", () => {
    expect(detectBlockedPage(200, CF_BLOCK, "Attention Required! | Cloudflare")).not.toBeNull();
  });

  it("flags the Cloudflare JS challenge", () => {
    const html = `<html><head><title>Just a moment...</title></head><body><script>window._cf_chl_opt={}</script></body></html>`;
    expect(detectBlockedPage(503, html, "Just a moment...")).toMatch(/Cloudflare/);
  });

  it("flags plain HTTP errors", () => {
    expect(detectBlockedPage(404, "<html><body>Not found</body></html>", "Not found")).toBe("El sitio respondió HTTP 404");
  });

  it("accepts normal pages", () => {
    expect(detectBlockedPage(200, SAMPLE_HTML, "Ignored")).toBeNull();
  });

  it("accepts normal Cloudflare-protected pages that load the challenge-platform script (e.g. Medium)", () => {
    const html = `<html><head><title>Article</title><script src="https://medium.com/cdn-cgi/challenge-platform/scripts/precursor/main.js?ray=abc"></script></head><body><article><h1>Article</h1><p>Body</p></article></body></html>`;
    expect(detectBlockedPage(200, html, "Article")).toBeNull();
  });
});
