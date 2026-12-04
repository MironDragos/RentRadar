import { DB } from "./db/db.js";
import { collectAllLinks } from "./scraper/collectLinks.js";
import { scrape } from "./scraper/scrape.js";
import { runScrape } from "./scraper/runScrape.js";
import { saveListing } from "./services/serviceListings.js";
import { Api } from "grammy";
import { sendAlerts } from "./telegram/alerts.js";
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

// Telegram alerts for the deals this run found. A failure here must not fail the run.
if (process.env.TELEGRAM_BOT_TOKEN) {
  try {
    // Each deal is re-read on 999.md right before it goes out (see verify.ts).
    const s = await sendAlerts(DB, new Api(process.env.TELEGRAM_BOT_TOKEN), liveCheck);
    console.log(
      `Telegram alerts: ${s.sent} sent to ${s.people} people, ${s.blocked} blocked, ${s.failed} failed; ` +
        `checked ${s.checked} on 999.md: ${s.gone} gone, ${s.changed} changed`,
    );
  } catch (err: any) {
    console.error("Telegram alerts FAILED:", err?.message ?? err);
  }
}
await DB.end();
