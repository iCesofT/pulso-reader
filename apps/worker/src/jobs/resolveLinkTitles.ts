import { db, readLaterLinks } from "@pulso/db";
import { and, asc, eq, lt } from "drizzle-orm";
import { fetchPageTitles } from "../lib/scraper";

// Links added to "Leer después" whose page blocked the web app's plain fetch
// (Cloudflare & co.) get a URL-derived placeholder title and `titlePending`.
// Retry them here with a real browser; give up after MAX_ATTEMPTS and keep the
// placeholder.
export const MAX_ATTEMPTS = 3;
const BATCH_SIZE = 5;

// Same re-entrancy guard as processScrapeJobs: node-cron doesn't serialize runs.
let isProcessing = false;

export async function resolveLinkTitles(): Promise<void> {
  if (isProcessing) return;
  isProcessing = true;
  try {
    const pending = await db.select({ id: readLaterLinks.id, url: readLaterLinks.url, attempts: readLaterLinks.titleAttempts })
      .from(readLaterLinks)
      .where(and(eq(readLaterLinks.titlePending, true), lt(readLaterLinks.titleAttempts, MAX_ATTEMPTS)))
      .orderBy(asc(readLaterLinks.titleAttempts), asc(readLaterLinks.id))
      .limit(BATCH_SIZE);
    if (!pending.length) return;

    const results = await fetchPageTitles(pending.map((l) => l.url));
    for (const link of pending) {
      const result = results.get(link.url);
      if (result?.ok) {
        await db.update(readLaterLinks).set({ title: result.title, titlePending: false }).where(eq(readLaterLinks.id, link.id));
      } else {
        const attempts = link.attempts + 1;
        console.warn(`title for ${link.url} still unavailable (attempt ${attempts}/${MAX_ATTEMPTS}): ${result?.reason}`);
        await db.update(readLaterLinks)
          .set({ titleAttempts: attempts, titlePending: attempts < MAX_ATTEMPTS })
          .where(eq(readLaterLinks.id, link.id));
      }
    }
  } finally {
    isProcessing = false;
  }
}
