/** Read-only API for the redesigned site. The old routes stay untouched. */
import { Router, type Request, type Response, type NextFunction } from "express";
import { DB } from "../db/db.js";
import {
  CARD_COLUMNS, SORTS, buildWhere, parseListingFilters, toCard,
} from "./listingFilters.js";
import { handle, notFound } from "./handle.js";
import { mountMarket } from "./market.js";
import { mountV3 } from "./v3.js";
import { VerifyUnknown, verifyCached } from "./verify.js";
import { promoRouter } from "./promo.js";

export const v2 = Router();

const MAP_POINT_LIMIT = 5000;

// Data changes once a night: let the CDN keep answers for an hour (the site
// map and zone pages for a day). Vercel's CDN strips s-maxage before the
// answer reaches the browser, so clients only see "public".
const CACHE_HOUR = "public, s-maxage=3600, stale-while-revalidate=86400";
const CACHE_DAY = "public, s-maxage=86400, stale-while-revalidate=86400";
const DAY_PATHS = /^\/(sitemap|zones)(\/|$)/;
v2.use((req: Request, res: Response, next: NextFunction) => {
  res.set("Cache-Control", DAY_PATHS.test(req.path) ? CACHE_DAY : CACHE_HOUR);
  next();
});

// Writes, never cached (sets no-store itself).
v2.use("/promo", promoRouter(() => DB));


v2.get(
  "/listings",
  handle(async (req, res) => {
    const f = parseListingFilters(req.query as Record<string, unknown>);
    const where = buildWhere(f);

    if (req.query.view === "map") {
      const k = where.params.length;
      const [pts, counts] = await Promise.all([
        DB.query(
          `SELECT id, lat, lon, price, property_kind AS kind, verdict FROM listing_card
           ${where.sql} AND lat IS NOT NULL AND lon IS NOT NULL
           ORDER BY ${SORTS[f.sort]} LIMIT $${k + 1}`,
          [...where.params, MAP_POINT_LIMIT],
        ),
        DB.query(
          `SELECT count(*) FILTER (WHERE lat IS NOT NULL AND lon IS NOT NULL)::int AS with_coords,
                  count(*) FILTER (WHERE lat IS NULL OR lon IS NULL)::int AS without
           FROM listing_card ${where.sql}`,
          where.params,
        ),
      ]);
      const c = counts.rows[0];
      return res.json({
        points: pts.rows.map((x) => ({ id: x.id, lat: Number(x.lat), lon: Number(x.lon), price: Number(x.price), kind: x.kind, verdict: x.verdict })),
        withoutCoords: c.without,
        total: c.with_coords,
        truncated: c.with_coords > MAP_POINT_LIMIT,
      });
    }

    const n = where.params.length;
    const [items, total] = await Promise.all([
      DB.query(
        `SELECT ${CARD_COLUMNS} FROM listing_card ${where.sql}
         ORDER BY ${SORTS[f.sort]} LIMIT $${n + 1} OFFSET $${n + 2}`,
        [...where.params, f.pageSize, (f.page - 1) * f.pageSize],
      ),
      DB.query(`SELECT count(*)::int AS n FROM listing_card ${where.sql}`, where.params),
    ]);
    res.json({ items: items.rows.map(toCard), total: total.rows[0].n, page: f.page, pageSize: f.pageSize });
  }),
);

/** Every active listing id with the day it appeared, for the site map (Google allows 50 000 URLs per file). */
const SITEMAP_LIMIT = 45000;

v2.get(
  "/sitemap",
  handle(async (_req, res) => {
    const r = await DB.query(
      `SELECT id, first_seen::text AS d FROM listing_card WHERE canonical_id IS NULL AND active ORDER BY id DESC LIMIT $1`,
      [SITEMAP_LIMIT],
    );
    res.json({ items: r.rows.map((x) => [x.id, x.d]) });
  }),
);

v2.get(
  "/listings/:id",
  handle(async (req, res) => {
    const raw = String(req.params.id);
    if (!/^\d{1,9}$/.test(raw)) return notFound(res);
    const id = Number(raw);

    const r = await DB.query(
      `SELECT ${CARD_COLUMNS}, canonical_id, title, street, house_number, housing_type,
              coalesce(images, '{}') AS images,
              lat, lon, link, to_char(last_check, 'YYYY-MM-DD') AS last_check, posted_at
       FROM listing_card WHERE id = $1`,
      [id],
    );
    const row = r.rows[0];
    if (!row) {
      // listing_card drops ads closed long ago (022_cleanup.sql): those are gone, not unknown.
      const known = await DB.query("SELECT 1 FROM listing WHERE id = $1", [id]);
      return known.rows[0] ? res.status(410).json({ error: "gone" }) : notFound(res);
    }
    if (row.canonical_id !== null) return res.json({ redirectTo: row.canonical_id });

    // Similar ads come from /listings/:id/similar (the page asks for them there).
    const [history, reposts] = await Promise.all([
      DB.query(
        `SELECT to_char(date_change, 'YYYY-MM-DD') AS date, old_price, new_price
         FROM price_history WHERE property_id = $1 ORDER BY date_change, id`,
        [id],
      ),
      DB.query(
        `SELECT id, to_char(first_date, 'YYYY-MM-DD') AS first_date,
                to_char(last_check, 'YYYY-MM-DD') AS last_check, price, link
         FROM listing WHERE canonical_id = $1 ORDER BY first_date, id`, // reposts and copies (014), old ones too
        [id],
      ),
    ]);

    const { canonical_id, ...listing } = row;
    res.json({
      listing: toCard(listing),
      history: history.rows.map((h) => ({ ...h, old_price: Number(h.old_price), new_price: Number(h.new_price) })),
      reposts: reposts.rows.map((x) => ({ ...x, price: Number(x.price) })),
    });
  }),
);

const SIMILAR_PAGE = 24;
const SIMILAR_MAX = 60;
const SCOPES = ["zone", "2km", "city"];

/** The listings a verdict was computed from (same rules as refresh_listing_similar). */
// Is the source ad still online, at our price? One page fetch, cached an hour.
v2.get(
  "/listings/:id/verify",
  handle(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return notFound(res);
    try {
      const v = await verifyCached(DB, id);
      if (!v) return notFound(res);
      res.json(v);
    } catch (err) {
      if (!(err instanceof VerifyUnknown)) throw err;
      res.set("Cache-Control", "no-store");
      res.status(503).json({ error: "source_unavailable", reason: err.message });
    }
  }),
);

v2.get(
  "/listings/:id/similar",
  handle(async (req, res) => {
    const raw = String(req.params.id);
    if (!/^\d{1,9}$/.test(raw)) return notFound(res);
    const id = Number(raw);
    const r = await DB.query(
      "SELECT canonical_id, sim_n, sim_scope, sim_median, verdict FROM listing_card WHERE id = $1", [id]);
    const row = r.rows[0];
    if (!row) return notFound(res);
    if (row.canonical_id !== null) return res.json({ redirectTo: row.canonical_id });

    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit ?? SIMILAR_PAGE), 10) || SIMILAR_PAGE, 1), SIMILAR_MAX);
    const scope = Math.max(0, SCOPES.indexOf(row.sim_scope ?? "city"));
    // Only the first `limit` cards leave the database; the other pairs send
    // just their value (for the bead strip). pairs.rows[0].vals holds them all.
    const pairs = await DB.query(
      `WITH m AS MATERIALIZED (
         SELECT p.mv, p.v AS lv, p.match_id FROM similar_pairs(ARRAY[$1::int]) p WHERE p.scope <= $2),
       top AS (
         SELECT match_id, row_number() OVER (ORDER BY abs(mv - lv), match_id) AS rn
         FROM m ORDER BY abs(mv - lv), match_id LIMIT $3)
       SELECT CASE WHEN t.rn = 1 THEN (SELECT array_agg(mv ORDER BY mv) FROM m) END AS vals, ${CARD_COLUMNS}
       FROM top t JOIN listing_card c ON c.id = t.match_id
       ORDER BY t.rn`,
      [id, scope, limit],
    );
    const values: number[] = (pairs.rows[0]?.vals ?? []).map(Number);
    res.json({
      scope: row.sim_scope ?? (values.length ? "city" : null),
      n: values.length,
      median: row.sim_median === null ? null : Number(row.sim_median),
      verdict: row.verdict,
      values,
      items: pairs.rows.map(({ vals, ...card }) => toCard(card)),
    });
  }),
);

mountMarket(v2);
mountV3(v2);
