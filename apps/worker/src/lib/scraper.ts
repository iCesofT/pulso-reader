import { JSDOM } from "jsdom";
import { Readability } from "@mozilla/readability";
import puppeteer from "puppeteer";
import { detectBlockedPage, pageTitle, type PageTitleResult } from "@pulso/shared/src/page-title";

export { detectBlockedPage };

export interface ScrapedContent {
  title: string;
  contentHtml: string;
  contentText: string;
  excerpt: string;
  siteName: string | null;
  leadImageUrl: string | null;
  faviconUrl: string | null;
}

export function extractFromHtml(html: string, url: string): ScrapedContent {
  const dom = new JSDOM(html, { url });
  const reader = new Readability(dom.window.document);
  const article = reader.parse();

  const leadImageMatch = (article?.content ?? html).match(/<img[^>]+src="([^"]+)"/);
  const faviconEl = dom.window.document.querySelector('link[rel~="icon"]') as HTMLLinkElement | null;

  // Readability's own title heuristic can revert to the raw <title> tag
  // (e.g. for very short h1-derived titles), so prefer a distinct <h1> from
  // the original document when Readability didn't actually clean anything.
  const docTitle = dom.window.document.title?.trim() || "";
  const rawH1 = dom.window.document.querySelector("h1")?.textContent?.trim() || "";
  const title =
    (article?.title && article.title !== docTitle ? article.title : rawH1) ||
    article?.title ||
    docTitle ||
    url;

  return {
    title,
    contentHtml: article?.content ?? "",
    contentText: article?.textContent ?? "",
    excerpt: article?.excerpt ?? "",
    siteName: article?.siteName ?? null,
    leadImageUrl: leadImageMatch?.[1] ?? null,
    faviconUrl: faviconEl?.href ?? null,
  };
}

// Headless Chromium advertises "HeadlessChrome" in its User-Agent, which many
// CDNs reject outright. Present the regular desktop Chrome UA instead. This is
// not a guarantee: anti-bot services use more signals than the UA.
export const BROWSER_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export class BlockedPageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedPageError";
  }
}

type Browser = Awaited<ReturnType<typeof puppeteer.launch>>;

async function launchBrowser(): Promise<Browser> {
  return puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
}

/** Loads `url` in a new tab and returns the HTTP status, rendered HTML and final URL. */
async function loadPage(browser: Browser, url: string) {
  const page = await browser.newPage();
  try {
    await page.setUserAgent(BROWSER_USER_AGENT);
    await page.setExtraHTTPHeaders({ "Accept-Language": "es-ES,es;q=0.9,en;q=0.8" });
    // Sites with long-lived connections (analytics, websockets — e.g. Medium)
    // never reach "networkidle", so navigate on DOMContentLoaded and then give
    // client-side rendering a bounded, best-effort chance to settle.
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 10000 }).catch(() => {});
    return { status: response?.status() ?? null, html: await page.content(), title: await page.title(), finalUrl: page.url() || url };
  } finally {
    await page.close().catch(() => {});
  }
}

export async function scrapeUrl(url: string): Promise<ScrapedContent> {
  const browser = await launchBrowser();
  try {
    const { status, html, title, finalUrl } = await loadPage(browser, url);
    const reason = detectBlockedPage(status, html, title);
    if (reason) throw new BlockedPageError(reason);
    // Store the final URL after redirects (e.g. feeds.dzone.com/link/... → dzone.com/articles/...).
    return extractFromHtml(html, finalUrl);
  } finally {
    await browser.close();
  }
}

/**
 * Opens one browser for a batch of URLs and returns, for each one, its page
 * title (og:title or <title>) or the reason it couldn't be read.
 */
export async function fetchPageTitles(urls: string[]): Promise<Map<string, PageTitleResult>> {
  const results = new Map<string, PageTitleResult>();
  if (!urls.length) return results;
  const browser = await launchBrowser();
  try {
    for (const url of urls) {
      try {
        const { status, html } = await loadPage(browser, url);
        results.set(url, pageTitle(status, html));
      } catch (err) {
        results.set(url, { ok: false, reason: err instanceof Error ? err.message : String(err) });
      }
    }
  } finally {
    await browser.close();
  }
  return results;
}
