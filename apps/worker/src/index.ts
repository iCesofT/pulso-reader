import cron, { type ScheduledTask } from "node-cron";
import { pollFeeds } from "./jobs/pollFeeds";
import { purgeRead } from "./jobs/purgeRead";
import { processScrapeJobs } from "./jobs/processScrapeJobs";
import { embedPending } from "./jobs/embedPending";
import { resolveLinkTitles } from "./jobs/resolveLinkTitles";
import { getSetting } from "@pulso/shared/src/settings";
import { ensureSearchIndexes } from "./lib/ensureSearchIndexes";

let pollTask: ScheduledTask | null = null;

async function schedulePolling() {
  const minutes = Number(await getSetting("feed_poll_interval_minutes"));
  if (pollTask) pollTask.stop();
  pollTask = cron.schedule(`*/${Math.max(1, minutes)} * * * *`, () => pollFeeds().catch(console.error));
}

async function main() {
  await ensureSearchIndexes();
  console.log("worker starting");
  await schedulePolling();
  // re-read the interval setting every 5 min in case it changed — must
  // .catch() here since a rejected promise from a setInterval callback is an
  // unhandled rejection that can crash the whole process (unlike the initial
  // awaited call above, which any wrapper around main() could catch).
  setInterval(() => { schedulePolling().catch(console.error); }, 5 * 60 * 1000);

  cron.schedule("0 3 * * *", () => purgeRead().then((n) => console.log(`purged ${n} read articles`)).catch(console.error));
  cron.schedule("* * * * *", () => processScrapeJobs().catch(console.error));
  cron.schedule("* * * * *", () => embedPending().catch(console.error));
  cron.schedule("* * * * *", () => resolveLinkTitles().catch(console.error));

  await pollFeeds();
  await processScrapeJobs();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
