import { describe, it, expect } from "vitest";
import { urlKey } from "./url-key";

describe("urlKey", () => {
  it("treats trivially different URLs of the same page as equal", () => {
    const k = urlKey("https://example.com/a/b?x=1&y=2");
    for (const v of [
      "http://example.com/a/b?x=1&y=2",
      "https://www.EXAMPLE.com/a/b/?y=2&x=1",
      "https://example.com:443/a/b?x=1&y=2#comments",
      "https://example.com/a/b?utm_source=tw&x=1&fbclid=abc&y=2",
      "  https://example.com/a/b?x=1&y=2  ",
    ]) expect(urlKey(v)).toBe(k);
  });

  it("keeps meaningful differences", () => {
    expect(urlKey("https://example.com/a")).not.toBe(urlKey("https://example.com/b"));
    expect(urlKey("https://example.com/a?id=1")).not.toBe(urlKey("https://example.com/a?id=2"));
    expect(urlKey("https://example.com/A")).not.toBe(urlKey("https://example.com/a"));
    expect(urlKey("https://a.example.com/x")).not.toBe(urlKey("https://b.example.com/x"));
  });

  it("root with and without slash is the same page", () => {
    expect(urlKey("https://example.com")).toBe(urlKey("https://example.com/"));
  });
});
