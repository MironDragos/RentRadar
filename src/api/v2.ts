/** Read-only API for the redesigned site. The old routes stay untouched. */
import { Router, type Request, type Response, type NextFunction } from "express";
import { DB } from "../db/db.js";
import {
  CARD_COLUMNS, SORTS, buildWhere, parseListingFilters, toCard,
} from "./listingFilters.js";

export const v2 = Router();

const MAP_POINT_LIMIT = 5000;

// Data changes once a night: let the CDN keep answers for an hour.
v2.use((_req: Request, res: Response, next: NextFunction) => {
  res.set("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  next();
});

/** Wraps a handler so any error becomes a logged 500 instead of a hang. */
export const handle =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
    fn(req, res).catch((err) => {
      console.error(`V2 ERROR ${req.path}:`, err);
      res.status(500).json({ error: "failed" });
    });

v2.get(
  "/listings",
  handle(async (req, res) => {
    const f = parseListingFilters(req.query as Record<string, unknown>);
    const where = buildWhere(f);

    if (req.query.view === "map") {
      const r = await DB.query(
        `SELECT id, lat, lon, price, property_kind AS kind,
                count(*) FILTER (WHERE lat IS NULL OR lon IS NULL) OVER () AS without
         FROM listing_enriched ${where.sql}`,
        where.params,
      );
      const points = r.rows
        .filter((x) => x.lat !== null && x.lon !== null)
        .slice(0, MAP_POINT_LIMIT)
        .map((x) => ({ id: x.id, lat: Number(x.lat), lon: Number(x.lon), price: Number(x.price), kind: x.kind }));
      return res.json({ points, withoutCoords: Number(r.rows[0]?.without ?? 0) });
    }

    const n = where.params.length;
    const [items, total] = await Promise.all([
      DB.query(
        `SELECT ${CARD_COLUMNS} FROM listing_enriched ${where.sql}
         ORDER BY ${SORTS[f.sort]} LIMIT $${n + 1} OFFSET $${n + 2}`,
        [...where.params, f.pageSize, (f.page - 1) * f.pageSize],
      ),
      DB.query(`SELECT count(*)::int AS n FROM listing_enriched ${where.sql}`, where.params),
    ]);
    res.json({ items: items.rows.map(toCard), total: total.rows[0].n, page: f.page, pageSize: f.pageSize });
  }),
);
