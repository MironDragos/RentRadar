/**
 * One-off: estimated zone history for the last 90 days.
 *   npx tsx src/scripts/backfillZoneStats.ts           # dry run: rows it would add
 *   npx tsx src/scripts/backfillZoneStats.ts --apply
 */
import { DB } from "../db/db.js";
import { backfillZoneStats } from "../stats/zoneStats.js";

const client = await DB.connect();
try {
  await client.query("BEGIN");
  const n = await backfillZoneStats(client, new Date(), 90);
  if (process.argv.includes("--apply")) {
    await client.query("COMMIT");
    console.log(`Added ${n} estimated rows.`);
  } else {
    await client.query("ROLLBACK");
    console.log(`Dry run: would add ${n} estimated rows. Re-run with --apply.`);
  }
} catch (err) {
  await client.query("ROLLBACK");
  throw err;
} finally {
  client.release();
  await DB.end();
}
