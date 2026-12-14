import { describe, it, expect } from "vitest";
import { parseReadLaterImport } from "./read-later-io";

describe("parseReadLaterImport", () => {
  it("reads this app's JSON export", () => {
    const json = JSON.stringify({
      format: "pulso-reader/read-later", version: 1, exportedAt: "2026-01-01T00:00:00.000Z",
      items: [
        { url: "https://a.com/x", title: "A", addedAt: "2025-12-01T10:00:00.000Z" },
        { url: "ftp://nope", title: "bad" },
        { url: "https://b.com", title: "  ", addedAt: "not a date" },
      ],
    });
    expect(parseReadLaterImport(json)).toEqual([
      { url: "https://a.com/x", title: "A", addedAt: "2025-12-01T10:00:00.000Z" },
      { url: "https://b.com", title: null, addedAt: null },
    ]);
  });

  it("reads a JSON array of URLs", () => {
    expect(parseReadLaterImport(`["https://a.com", "nope", "http://b.com/p"]`)).toEqual([
      { url: "https://a.com" }, { url: "http://b.com/p" },
    ]);
  });

  it("extracts URLs from plain text, Markdown and HTML", () => {
    const text = `https://a.com/1
- [B](https://b.com/2), y también (https://c.com/3).
<a href="https://d.com/4?x=1">D</a>`;
    expect(parseReadLaterImport(text).map((i) => i.url)).toEqual([
      "https://a.com/1", "https://b.com/2", "https://c.com/3", "https://d.com/4?x=1",
    ]);
  });

  it("returns nothing for text without URLs", () => {
    expect(parseReadLaterImport("hola")).toEqual([]);
  });
});
