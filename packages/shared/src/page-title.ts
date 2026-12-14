const BLOCK_TITLE_PATTERNS = [
  /attention required!?\s*\|\s*cloudflare/i,
  /^just a moment\.\.\.$/i,
  /^access denied$/i,
  /^please wait while we verify/i,
];

const BLOCK_BODY_PATTERNS = [
  /why have i been blocked\?/i,
  // Note: not "challenge-platform" — Cloudflare injects a
  // /cdn-cgi/challenge-platform/ script into every page it protects (e.g. all
  // of medium.com), so it is not a sign of a block.
  /cf-error-details|cf-chl-|cf_chl_opt/i,
  /checking your browser before accessing/i,
  /enable javascript and cookies to continue/i,
];

/**
 * Returns a human-readable reason when the response looks like an anti-bot
 * block or challenge page instead of real content, or null otherwise.
 */
export function detectBlockedPage(status: number | null, html: string, title: string): string | null {
  const t = title.trim();
  const isCloudflare = /cloudflare|cf-ray|cf[-_]chl/i.test(html);
  if (BLOCK_TITLE_PATTERNS.some((re) => re.test(t)) || BLOCK_BODY_PATTERNS.some((re) => re.test(html))) {
    return `Bloqueado por protección anti-bot${isCloudflare ? " (Cloudflare)" : ""}`;
  }
  if (status !== null && status >= 400) {
    return `El sitio respondió HTTP ${status}${isCloudflare ? " (Cloudflare)" : ""}`;
  }
  return null;
}

/**
 * Readable title guessed from the URL, for when the page itself can't be read
 * (e.g. ".../spring-boot-flowable-bpmn-2-0-6369ba34c26b" → "Spring boot flowable bpmn 2 0").
 * Falls back to the host name.
 */
export function titleFromUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const host = u.hostname.replace(/^www\./, "");
  const segments = u.pathname.split("/").filter(Boolean);
  for (let i = segments.length - 1; i >= 0; i--) {
    let seg: string;
    try {
      seg = decodeURIComponent(segments[i]);
    } catch {
      seg = segments[i];
    }
    seg = seg
      .replace(/\.(html?|php|aspx?)$/i, "")
      .replace(/[-_][0-9a-f]{8,}$/i, "") // trailing post id (Medium & co.)
      .replace(/^@/, "")
      .replace(/[-_+]+/g, " ")
      .trim();
    // Skip pure ids / dates ("2026", "12345", "6369ba34c26b").
    if (!seg || /^[0-9a-f]{8,}$/i.test(seg) || /^\d+$/.test(seg)) continue;
    return seg.charAt(0).toUpperCase() + seg.slice(1);
  }
  return host;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ").trim();
}

/** Raw <title> of an HTML document (decoded), or "" if there is none. */
export function documentTitle(html: string): string {
  const noSvg = html.replace(/<svg[\s\S]*?<\/svg>/gi, ""); // SVG <title>s (e.g. Medium logo) are not the page title
  return decodeEntities(noSvg.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
}

/** Best page title from HTML: og:title, else <title>. Null if neither is present. */
export function titleFromHtml(html: string): string | null {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']*)["']/i)
    ?? html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*property=["']og:title["']/i);
  const t = og ? decodeEntities(og[1]) : documentTitle(html);
  return t ? t.slice(0, 300) : null;
}

export type PageTitleResult =
  | { ok: true; title: string }
  | { ok: false; reason: string };

/**
 * Title of a fetched page, or why it couldn't be determined (anti-bot block,
 * HTTP error, no title). Callers fall back to titleFromUrl() on failure.
 */
export function pageTitle(status: number | null, html: string): PageTitleResult {
  const blocked = detectBlockedPage(status, html, documentTitle(html));
  if (blocked) return { ok: false, reason: blocked };
  const title = titleFromHtml(html);
  return title ? { ok: true, title } : { ok: false, reason: "La página no tiene título" };
}
