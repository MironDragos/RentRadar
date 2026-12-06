import { Api } from "grammy";
import { DB } from "./db/db.js";
import { collectAllLinks } from "./scraper/collectLinks.js";
import { scrape } from "./scraper/scrape.js";
import { runScrape } from "./scraper/runScrape.js";
import { saveListing } from "./services/serviceListings.js";
import { checkWatches } from "./telegram/watch.js";
import { liveCheck } from "./telegram/verify.js";

// Nightly run (GitHub Actions cron). The job is killed at 340 min; stop reading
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
