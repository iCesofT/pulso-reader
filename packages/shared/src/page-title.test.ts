import { describe, it, expect } from "vitest";
import { titleFromUrl, pageTitle } from "./page-title";

describe("titleFromUrl", () => {
  it("builds a title from the last slug, dropping Medium-style post ids", () => {
    expect(titleFromUrl("https://medium.com/javarevisited/spring-boot-flowable-bpmn-2-0-6369ba34c26b"))
      .toBe("Spring boot flowable bpmn 2 0");
  });

  it("decodes percent-encoded characters", () => {
    expect(titleFromUrl("https://medium.com/@x/los-est%C3%A1ndares-no-saben-abc123def456"))
      .toBe("Los estándares no saben");
  });

  it("skips trailing numeric segments and file extensions", () => {
    expect(titleFromUrl("https://example.com/blog/my-post.html")).toBe("My post");
    expect(titleFromUrl("https://example.com/2026/06/22/")).toBe("example.com");
  });

  it("uses the handle for profile URLs and the host for the root", () => {
    expect(titleFromUrl("https://medium.com/@montilla.marcoa")).toBe("Montilla.marcoa");
    expect(titleFromUrl("https://www.example.com/")).toBe("example.com");
  });
});

describe("pageTitle", () => {
  it("prefers og:title and decodes entities", () => {
    const html = `<html><head><title>Raw | Site</title><meta property="og:title" content="Clean &amp; nice"></head></html>`;
    expect(pageTitle(200, html)).toEqual({ ok: true, title: "Clean & nice" });
  });

  it("ignores SVG <title> elements", () => {
    const html = `<html><body><svg><title>Logo</title></svg></body><head><title>Real</title></head></html>`;
    expect(pageTitle(200, html)).toEqual({ ok: true, title: "Real" });
  });

  it("rejects Cloudflare challenge pages and HTTP errors", () => {
    expect(pageTitle(403, `<title>Just a moment...</title><script>_cf_chl_opt={}</script>`).ok).toBe(false);
    expect(pageTitle(404, `<title>Not found</title>`).ok).toBe(false);
  });

  it("fails when there is no title", () => {
    expect(pageTitle(200, `<html><body>hi</body></html>`).ok).toBe(false);
  });
});
