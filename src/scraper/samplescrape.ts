import { DB } from "../db/db.js";
import { collectAllLinks } from "./collectLinks.js";
import { scrape } from "./scrape.js";
import { runScrape } from "./runScrape.js";
import { saveListing } from "../services/serviceListings.js";

// Quick local check: first 2 result pages only, never marks listings inactive.
await runScrape({
  db: DB,
  collectLinks: () => collectAllLinks(2),
  scrape,
  saveListing,
  markInactive: false,
});
await DB.end();
