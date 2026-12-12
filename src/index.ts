import { Api } from "grammy";
import { DB } from "./db/db.js";
import { collectAllLinks } from "./scraper/collectLinks.js";
import { scrape } from "./scraper/scrape.js";
import { runScrape, scrapedWithin } from "./scraper/runScrape.js";
import { saveListing } from "./services/serviceListings.js";
import { checkWatches } from "./telegram/watch.js";
import { liveCheck } from "./telegram/verify.js";

// Automatic runs (the Vercel cron's dispatch, GitHub's fallback schedule) set
// SKIP_IF_RECENT_HOURS: if a scrape already started within that many hours, this
// one does nothing, so the fallback never repeats the night's run. Manual runs
// from the Actions tab don't set it and always run.
const recentHours = Number(process.env.SKIP_IF_RECENT_HOURS ?? 0);
if (recentHours > 0 && await scrapedWithin(DB, recentHours)) {
  console.log(`A scrape already started in the last ${recentHours} h; skipping this run.`);
  await DB.end();
  process.exit(0);
}

// Nightly run (GitHub Actions, started by the Vercel cron). The job is killed at 340 min; stop reading
// ad pages well before that so the run always finishes (site snapshot, stats).
const DEADLINE_MIN = Number(process.env.SCRAPE_DEADLINE_MIN ?? 300);
await runScrape({
  db: DB,
  collectLinks: () => collectAllLinks(),
  scrape,
  saveListing,
  deadline: new Date(Date.now() + DEADLINE_MIN * 60_000),
});

// Bot: tell people following an apartment that it got cheaper or is gone.
// Runs after the snapshot rebuild; a failure here never fails the scrape.
if (process.env.TELEGRAM_BOT_TOKEN) {
  try {
    const s = await checkWatches(DB, new Api(process.env.TELEGRAM_BOT_TOKEN), liveCheck);
    console.log(`Watches: ${s.checked} checked, ${s.dropped} cheaper, ${s.gone} gone, ${s.moved} moved to a copy, ${s.blocked} blocked, ${s.failed} failed`);
  } catch (err: any) {
    console.error(`Watches FAILED: ${err?.message ?? err}`);
  }
}

await DB.end();
