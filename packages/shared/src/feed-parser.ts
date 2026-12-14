import Parser from "rss-parser";

export interface ParsedItem {
  guid: string | null;
  link: string;
  title: string;
  author: string | null;
  contentHtml: string | null;
  publishedAt: Date | null;
}

const parser = new Parser();

export async function parseFeed(xml: string): Promise<ParsedItem[]> {
  const feed = await parser.parseString(xml);
  return (feed.items ?? []).map((item) => ({
    guid: item.guid ?? null,
    link: item.link ?? "",
    title: item.title ?? "(sin título)",
    author: item.creator ?? item.author ?? null,
    contentHtml: item["content:encoded"] ?? item.content ?? item.summary ?? item.description ?? null,
    publishedAt: item.isoDate ? new Date(item.isoDate) : item.pubDate ? new Date(item.pubDate) : null,
  }));
}

export function resolveGuid(item: ParsedItem): string {
  return item.guid && item.guid.length > 0 ? item.guid : item.link;
}

export async function fetchAndParseFeed(url: string): Promise<ParsedItem[]> {
  const res = await fetch(url, { headers: { "User-Agent": "pulso-reader/1.0" } });
  if (!res.ok) throw new Error(`Feed fetch failed: ${res.status} ${res.statusText}`);
  return parseFeed(await res.text());
}

const FALLBACK_PATHS = ["/feed", "/rss", "/feed.xml", "/rss.xml", "/atom.xml", "/index.xml"];

async function tryFeed(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "pulso-reader/1.0" } });
    if (!res.ok) return null;
    const text = await res.text();
    await parseFeed(text);
    return text;
  } catch {
    return null;
  }
}

// Returns the real feed URL: the given one if it is a feed, else the one advertised by the HTML page
// (<link rel="alternate">), else common paths. shortcut: regex HTML scan, not a full parser.
export async function discoverFeedUrl(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "pulso-reader/1.0" } });
  if (!res.ok) throw new Error(`Fetch failed: ${res.status} ${res.statusText}`);
  const body = await res.text();
  try {
    await parseFeed(body);
    return url;
  } catch {
    // not a feed; look inside the page
  }

  const candidates: string[] = [];
  for (const tag of body.match(/<link\b[^>]*>/gi) ?? []) {
    if (!/rel=["']?alternate/i.test(tag) || !/type=["']?application\/(rss|atom)\+xml/i.test(tag)) continue;
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1];
    if (href) candidates.push(new URL(href.replace(/&amp;/g, "&"), res.url || url).toString());
  }
  const origin = new URL(res.url || url).origin;
  for (const p of FALLBACK_PATHS) candidates.push(origin + p);

  for (const c of candidates) if (await tryFeed(c)) return c;
  throw new Error("No se encontró ningún feed RSS/Atom en esa URL");
}

// Primary language subtag declared by the feed (RSS <language> / Atom xml:lang), or null.
// shortcut: regex scan of the XML head, not content-based detection.
export async function detectFeedLanguage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": "pulso-reader/1.0" } });
    if (!res.ok) return null;
    const head = (await res.text()).slice(0, 5000);
    const m = head.match(/<language>\s*([a-zA-Z]{2,3})(?:[-_][a-zA-Z0-9]+)?\s*<\/language>/) ??
      head.match(/<feed\b[^>]*xml:lang=["']([a-zA-Z]{2,3})(?:[-_][a-zA-Z0-9]+)?["']/);
    return m ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}
