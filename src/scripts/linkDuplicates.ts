/**
 * One-off cleanup: links existing repost chains to their first ad and rebuilds
 * the price history between reposts, using the same rules as the scraper.
 *
 *   npx tsx src/scripts/linkDuplicates.ts           # dry run: counts + link-report.csv
 *   npx tsx src/scripts/linkDuplicates.ts --apply   # writes everything in one transaction
 */
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { PoolClient } from "pg";
import { isRepostMatch, REPOST_RULES, type RepostRules } from "../dedup/rules.js";

export type PlanRow = {
  id: number;
  street: string | null;
  house_number: string | null;
  zone: string;
  rooms: number;
  floor: number;
  offer_type: string;
  m2: number;
  price: number;
  active: boolean;
  first_date: Date;
  last_check: Date;
};

export type LinkPlan = {
  links: { id: number; canonicalId: number }[];
  priceChanges: { canonicalId: number; oldPrice: number; newPrice: number; date: Date }[];
  canonicalUpdates: { canonicalId: number; fromId: number }[];
  junkIds: number[];
};

const JUNK_OFFER_TYPES = ["rent", "sale"];

const fields = (r: PlanRow) => ({
  street: (r.street ?? "").toLowerCase(),
  houseNumber: r.house_number ?? "",
  zone: r.zone,
  rooms: r.rooms,
  floor: r.floor,
  offerType: r.offer_type,
  m2: r.m2,
  priceEur: r.price,
  // The one-off cleanup ran before houses existed: every row is an apartment.
  kind: "apartment",
  landArea: null,
  levels: null,
});

// Rows that could possibly match share this key (the exact-equality fields).
const bucketKey = (r: PlanRow) => {
  const f = fields(r);
  return f.houseNumber !== ""
    ? `h|${f.street}|${f.houseNumber}|${f.rooms}|${f.floor}|${f.offerType}`
    : `z|${f.zone}|${f.rooms}|${f.floor}|${f.offerType}`;
};

export function planLinks(rows: PlanRow[], rules: RepostRules = REPOST_RULES): LinkPlan {
  const plan: LinkPlan = { links: [], priceChanges: [], canonicalUpdates: [], junkIds: [] };
  const ordered = [...rows].sort(
    (a, b) => a.first_date.getTime() - b.first_date.getTime() || a.id - b.id,
  );

  const canonicalOf = new Map<number, number>();
  const groups = new Map<number, PlanRow[]>(); // canonical id → ads in order
  const buckets = new Map<string, PlanRow[]>();
  const groupLastSeen = new Map<number, Date>(); // canonical id → latest last_check

  for (const row of ordered) {
    if (JUNK_OFFER_TYPES.includes(row.offer_type)) {
      plan.junkIds.push(row.id);
      continue;
    }
    const key = bucketKey(row);
    const earlier = buckets.get(key) ?? [];
    // Like the scraper's canonical row, an apartment counts as last seen when
    // ANY of its ads was, so a new ad can't join while another copy is online.
    const apartmentLastSeen = (e: PlanRow) => groupLastSeen.get(canonicalOf.get(e.id)!)!;
    const match = earlier
      .filter((e) =>
        isRepostMatch(fields(row), { ...fields(e), lastSeen: apartmentLastSeen(e) }, row.first_date, rules),
      )
      .sort((a, b) => b.last_check.getTime() - a.last_check.getTime() || b.id - a.id)[0];

    const canonicalId = match ? canonicalOf.get(match.id)! : row.id;
    canonicalOf.set(row.id, canonicalId);
    if (match) plan.links.push({ id: row.id, canonicalId });
    groups.set(canonicalId, [...(groups.get(canonicalId) ?? []), row]);
    const seen = groupLastSeen.get(canonicalId);
    if (!seen || row.last_check > seen) groupLastSeen.set(canonicalId, row.last_check);
    buckets.set(key, [...earlier, row]);
  }

  for (const [canonicalId, ads] of groups) {
    if (ads.length < 2) continue;
    for (let i = 1; i < ads.length; i++) {
      const prev = ads[i - 1]!;
      const cur = ads[i]!;
      if (cur.price !== prev.price) {
        plan.priceChanges.push({
          canonicalId, oldPrice: prev.price, newPrice: cur.price, date: cur.first_date,
        });
      }
    }
    // Same rule as the scraper: the newest active ad (highest id) is the current
    // state; if none is active, the newest ad.
    const pool = ads.some((a) => a.active) ? ads.filter((a) => a.active) : ads;
    const newest = pool.reduce((a, b) => (b.id > a.id ? b : a));
    plan.canonicalUpdates.push({ canonicalId, fromId: newest.id });
  }
  return plan;
}

async function loadRows(db: PoolClient): Promise<PlanRow[]> {
  const r = await db.query(
    `SELECT id, street, house_number, zone, rooms, floor, offer_type, m2, price, active,
            first_date, last_check
     FROM listing`,
  );
  return r.rows.map((x) => ({
    ...x,
    m2: Number(x.m2),
    price: Number(x.price),
    first_date: new Date(x.first_date),
    last_check: new Date(x.last_check ?? x.first_date),
  }));
}

export async function applyPlan(db: PoolClient, plan: LinkPlan): Promise<void> {
  const ids = (xs: { id: number }[]) => xs.map((x) => x.id);
  const canon = (xs: { canonicalId: number }[]) => xs.map((x) => x.canonicalId);

  await db.query(
    `UPDATE listing l SET canonical_id = v.canonical_id
     FROM unnest($1::int[], $2::int[]) AS v(id, canonical_id) WHERE l.id = v.id`,
    [ids(plan.links), canon(plan.links)],
  );
  // Existing history rows recorded on a repost move to its apartment.
  await db.query(
    `UPDATE price_history p SET property_id = v.canonical_id
     FROM unnest($1::int[], $2::int[]) AS v(id, canonical_id) WHERE p.property_id = v.id`,
    [ids(plan.links), canon(plan.links)],
  );
  await db.query(
    `INSERT INTO price_history (property_id, old_price, new_price, date_change)
     SELECT * FROM unnest($1::int[], $2::numeric[], $3::numeric[], $4::date[])`,
    [
      canon(plan.priceChanges),
      plan.priceChanges.map((p) => p.oldPrice),
      plan.priceChanges.map((p) => p.newPrice),
      plan.priceChanges.map((p) => p.date),
    ],
  );
  // Apartment = newest ad's price/link; seen/active if any of its ads is.
  await db.query(
    `UPDATE listing c SET price = n.price, price_original = n.price_original,
       currency = n.currency, link = n.link, last_check = g.last_check, active = g.active
     FROM unnest($1::int[], $2::int[]) AS v(canonical_id, from_id)
     JOIN listing n ON n.id = v.from_id
     JOIN (SELECT coalesce(canonical_id, id) AS cid, max(last_check) AS last_check,
                  bool_or(active) AS active
           FROM listing GROUP BY 1) g ON g.cid = v.canonical_id
     WHERE c.id = v.canonical_id`,
    [canon(plan.canonicalUpdates), plan.canonicalUpdates.map((u) => u.fromId)],
  );
  await db.query("DELETE FROM listing WHERE id = ANY($1::int[])", [plan.junkIds]);
}

function writeReport(plan: LinkPlan, rows: PlanRow[], path: string, chains = 30) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const members = new Map<number, number[]>();
  for (const l of plan.links) members.set(l.canonicalId, [...(members.get(l.canonicalId) ?? []), l.id]);
  const biggest = [...members.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, chains);
  const lines = ["canonical_id,id,first_date,last_check,street,house,rooms,floor,m2,price,offer_type"];
  for (const [cid, linked] of biggest) {
    for (const id of [cid, ...linked]) {
      const r = byId.get(id)!;
      lines.push([cid, id, r.first_date.toISOString().slice(0, 10), r.last_check.toISOString().slice(0, 10),
        JSON.stringify(r.street ?? ""), JSON.stringify(r.house_number ?? ""), r.rooms, r.floor, r.m2, r.price,
        JSON.stringify(r.offer_type)].join(","));
    }
  }
  writeFileSync(path, lines.join("\n") + "\n");
}

async function main() {
  const apply = process.argv.includes("--apply");
  const { DB } = await import("../db/db.js");
  const client = await DB.connect();
  try {
    await client.query("BEGIN");
    const already = await client.query("SELECT count(*)::int AS n FROM listing WHERE canonical_id IS NOT NULL");
    if (already.rows[0].n > 0) throw new Error(`Already linked (${already.rows[0].n} rows). Refusing to run twice.`);

    const rows = await loadRows(client);
    const plan = planLinks(rows);
    console.log({
      listings: rows.length,
      apartmentsWithReposts: plan.canonicalUpdates.length,
      repostsLinked: plan.links.length,
      priceChangesRecovered: plan.priceChanges.length,
      junkRows: plan.junkIds.length,
    });
    writeReport(plan, rows, "link-report.csv");
    console.log("Sample chains written to link-report.csv");

    if (!apply) {
      await client.query("ROLLBACK");
      console.log("Dry run: nothing written. Re-run with --apply to write.");
      return;
    }
    await applyPlan(client, plan);
    await client.query("COMMIT");
    console.log("Applied.");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await DB.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
