import express from "express";
import { DB } from "../db/db.js";
import cors from "cors";
import { APARTMENT_KINDS, HOUSE_KINDS } from "../types/listing.js";
import { v2 } from "../api/v2.js";
import { mountTelegram } from "../telegram/webhook.js";

export const app = express();

const allowedOrigins = [
  "http://localhost:3000",
  process.env.FRONTEND_URL, 
].filter(Boolean);

app.use(cors({ origin: allowedOrigins }));
app.use(express.json());
app.use("/v2", v2);
mountTelegram(app);

const LISTING_SORTS = {
  newest: "first_date DESC NULLS LAST, id DESC",
  price_asc: "price ASC, id DESC",
  price_desc: "price DESC, id DESC",
  area_asc: "m2 ASC, id DESC",
  area_desc: "m2 DESC, id DESC",
  land_asc: "land_area ASC NULLS LAST, id DESC",
  land_desc: "land_area DESC NULLS LAST, id DESC",
} as const;

/** `kind` query values: one kind, or a group of kinds. */
const KIND_FILTERS: Record<string, readonly string[]> = {
  apartments: APARTMENT_KINDS,
  houses: HOUSE_KINDS,
  ...Object.fromEntries([...APARTMENT_KINDS, ...HOUSE_KINDS].map((k) => [k, [k]])),
};

// Inlined into SQL; values are constants, never user input.
const sqlList = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(", ");
/** Apartment stats and deals: apartments + single rooms, never houses. */
const APARTMENTS_ONLY = `property_kind IN (${sqlList(APARTMENT_KINDS)})`;
const HOUSES_ONLY = `property_kind IN (${sqlList(HOUSE_KINDS)})`;

/** House deals: below this €/m² it's a ruin or a land sale, not a house deal. */
const HOUSE_DEAL_MIN_PRICE_PER_M2 = 300;
/** A zone needs this many houses for sale before its average means anything. */
const HOUSE_DEAL_MIN_ZONE_COUNT = 10;
/** Per-zone house stats only for zones with at least this many houses. */
const HOUSE_STATS_MIN_ZONE_COUNT = 20;

app.get("/listings", async (req, res) => {
  try {
    const requestedPage = Number(req.query.page);
    const requestedLimit = Number(req.query.limit);
    const page =
      Number.isInteger(requestedPage) && requestedPage > 0
        ? requestedPage
        : 1;
    const limit =
      Number.isInteger(requestedLimit) && requestedLimit > 0
        ? Math.min(requestedLimit, 100)
        : 20;
    const offset = (page - 1) * limit;

    const offer_type = req.query.offer_type as string | undefined;
    const zone = req.query.zone as string | undefined;
    const maxPrice = Number(req.query.maxPrice);
    const active = req.query.active as string | undefined;
    const sortKey = req.query.sort as keyof typeof LISTING_SORTS | undefined;
    const sort = sortKey && LISTING_SORTS[sortKey] ? LISTING_SORTS[sortKey] : LISTING_SORTS.newest;

    const city = (req.query.city as string | undefined) ?? "Chișinău";
    const kind = req.query.kind as string | undefined;

    // Reposts are folded into their canonical listing.
    const conditions: string[] = ["canonical_id IS NULL"];
    const params: any[] = [];

    if (offer_type) {
      params.push(offer_type);
      conditions.push(`offer_type = $${params.length}`);
    } else {
      // Daily rentals only when explicitly requested.
      conditions.push(`offer_type <> 'De închiriat pe zi'`);
    }
    if (city !== "all") {
      params.push(city);
      conditions.push(`city = $${params.length}`);
    }
    if (kind && KIND_FILTERS[kind]) {
      params.push(KIND_FILTERS[kind]);
      conditions.push(`property_kind = ANY($${params.length}::text[])`);
    }
    const minLand = Number(req.query.minLand);
    const maxLand = Number(req.query.maxLand);
    if (req.query.minLand !== undefined && Number.isFinite(minLand)) {
      params.push(minLand);
      conditions.push(`land_area >= $${params.length}`);
    }
    if (req.query.maxLand !== undefined && Number.isFinite(maxLand)) {
      params.push(maxLand);
      conditions.push(`land_area <= $${params.length}`);
    }
    if (zone) {
      params.push(zone);
      conditions.push(`zone = $${params.length}`);
    }
    if (Number.isFinite(maxPrice) && maxPrice >= 0) {
      params.push(maxPrice);
      conditions.push(`price <= $${params.length}`);
    }
    if (active === "true" || active === "false") {
      params.push(active === "true");
      conditions.push(`active = $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const totalQuery = `SELECT COUNT(*) FROM listing ${where}`;
    const total = await DB.query(totalQuery, params);

    params.push(limit, offset);
    const dataQuery = `SELECT * FROM listing ${where} ORDER BY ${sort} LIMIT $${params.length - 1} OFFSET $${params.length}`;
    const rezultat = await DB.query(dataQuery, params);

    res.json({ listing: rezultat.rows, total: total.rows });
  } catch (err) {
    console.error("LISTINGS ERROR:", err);
    res.status(500).json({ error: "failed" });
  }
});

app.get("/listings/:id", async (req, res) => {
  const id = req.params.id;
  const rezultat = await DB.query("SELECT * FROM listing WHERE id = ($1)", [
    id,
  ]);
  res.json(rezultat.rows);
});
app.get("/listings/:id/price_history", async (req, res) => {
  const id = req.params.id;
  const rezultat = await DB.query(
    "SELECT * FROM price_history WHERE property_id = ($1) ORDER BY date_change, id",
    [id],
  );
  res.json(rezultat.rows);
});
app.get("/listings/:id/reposts", async (req, res) => {
  const rezultat = await DB.query(
    "SELECT * FROM listing WHERE canonical_id = ($1) ORDER BY first_date, id",
    [req.params.id],
  );
  res.json(rezultat.rows);
});
app.get("/stats", async (req, res) => {
  try {
    const totalListings = await DB.query(`SELECT COUNT(*) FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY}`);
    const totalChirie = await DB.query(
      `SELECT COUNT(*) FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY} AND offer_type IN ('De închiriat lunar', 'De închiriat pe zi');`,
    );
    const totalVanzare = await DB.query(
      `SELECT COUNT(*) FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY} AND offer_type ='Vând';`,
    );
    const avgPriceChirie = await DB.query(
      `SELECT AVG(price) FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY} AND offer_type IN ('De închiriat lunar');`,
    );
    const avgPriceVanzare = await DB.query(
      `SELECT AVG(price) FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY} AND offer_type ='Vând';`,
    );
    const avgArea = await DB.query(`SELECT AVG(m2) FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY};`);
    const avgPricesPerSector = await DB.query(
      `SELECT zone, CEIL(AVG(CASE WHEN offer_type = 'De închiriat lunar' THEN price END)) AS avgChirie, CEIL(AVG(CASE WHEN offer_type = 'Vând' THEN price END)) AS avgVanzare FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY} AND zone IN ('Botanica', 'Ciocana', 'Centru', 'Râșcani', 'Buiucani') AND offer_type IN ('Vând', 'De închiriat lunar') GROUP BY zone;`,
    );
    const houses = await houseStats();
    const avgPricem2History = await DB.query(
      "SELECT avg_vanzare_m2 FROM stats_history ORDER BY date DESC LIMIT 7",
    );
    res.json({
      totalListings: Number(totalListings.rows[0].count),
      totalChirie: Number(totalChirie.rows[0].count),
      totalVanzare: Number(totalVanzare.rows[0].count),
      avgPriceChirie: Math.round(Number(avgPriceChirie.rows[0].avg)),
      avgPriceVanzare: Math.round(Number(avgPriceVanzare.rows[0].avg)),
      avgArea: Math.round(Number(avgArea.rows[0].avg)),
      avgPricesPerSector: avgPricesPerSector.rows,
      avgPricem2History: avgPricem2History.rows,
      houses,
    });
  } catch (err) {
    console.error("STATS ERROR:", err);
    res.status(500).json({ error: "failed" });
  }
});
app.get("/deals", async (req, res) => {
  const averageVanzare = await DB.query(
    `SELECT AVG(price/m2) FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY} AND offer_type = 'Vând'`,
  );
  const averageChirie = await DB.query(
    `SELECT AVG(price/m2) FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY} AND offer_type = 'De închiriat lunar'`,
  );
  const dealsVanzare = await DB.query(
    `SELECT * FROM (SELECT id, price, m2, zone, rooms, ROUND((price/m2),2) as price_per_m2 FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY} AND offer_type = 'Vând' AND active = TRUE AND zone IN ('Centru','Râșcani','Ciocana','Botanica','Buiucani')) AS d WHERE price_per_m2 > 1000 ORDER BY price_per_m2 ASC LIMIT 21`,
  );
  const dealsChirie = await DB.query(
    `SELECT * FROM (SELECT id, price, m2, zone, rooms, ROUND((price/m2),2) as price_per_m2 FROM listing WHERE canonical_id IS NULL AND ${APARTMENTS_ONLY} AND offer_type = 'De închiriat lunar' AND active = TRUE AND zone IN ('Centru','Râșcani','Ciocana','Botanica','Buiucani')) AS d WHERE price_per_m2>1 ORDER BY price_per_m2 ASC LIMIT 21`,
  );
  const dealsCase = await DB.query(
    `WITH sale AS (
       SELECT id, price, m2, land_area, levels, zone, property_kind,
              ROUND(price / m2, 2) AS price_per_m2
       FROM listing
       WHERE canonical_id IS NULL AND ${HOUSES_ONLY} AND offer_type = 'Vând'
         AND active = TRUE AND city = 'Chișinău' AND price / m2 >= $1
     ),
     zones AS (
       SELECT zone, AVG(price_per_m2) AS avg_ppm FROM sale
       GROUP BY zone HAVING COUNT(*) >= $2
     )
     SELECT s.id, s.price, s.m2, s.land_area, s.levels, s.zone, s.property_kind, s.price_per_m2,
            ROUND(z.avg_ppm, 2) AS zone_avg_price_per_m2,
            ROUND((1 - s.price_per_m2 / z.avg_ppm) * 100, 1) AS discount_pct
     FROM sale s JOIN zones z USING (zone)
     WHERE s.price_per_m2 < z.avg_ppm
     ORDER BY discount_pct DESC, s.id
     LIMIT 21`,
    [HOUSE_DEAL_MIN_PRICE_PER_M2, HOUSE_DEAL_MIN_ZONE_COUNT],
  );
  res.json({
    averageVanzare: averageVanzare.rows,
    averageChirie: averageChirie.rows,
    dealsVanzare: dealsVanzare.rows,
    dealsChirie: dealsChirie.rows,
    dealsCase: dealsCase.rows,
  });
});
/** House stats: canonical houses in the Chișinău municipality, active or not. */
async function houseStats() {
  const base = `canonical_id IS NULL AND ${HOUSES_ONLY} AND city = 'Chișinău'`;
  const totals = await DB.query(
    `SELECT COUNT(*)::int AS total,
            AVG(price) FILTER (WHERE offer_type = 'Vând') AS avg_sale,
            AVG(price / m2) FILTER (WHERE offer_type = 'Vând') AS avg_sale_m2,
            AVG(price) FILTER (WHERE offer_type = 'De închiriat lunar') AS avg_rent
     FROM listing WHERE ${base}`,
  );
  const perZone = await DB.query(
    `SELECT zone, ROUND(AVG(price / m2)) AS "avgSalePricePerM2", COUNT(*)::int AS count
     FROM listing WHERE ${base} AND offer_type = 'Vând'
     GROUP BY zone HAVING COUNT(*) >= $1 ORDER BY count DESC`,
    [HOUSE_STATS_MIN_ZONE_COUNT],
  );
  const t = totals.rows[0];
  return {
    total: t.total,
    avgSalePrice: Math.round(Number(t.avg_sale)),
    avgSalePricePerM2: Math.round(Number(t.avg_sale_m2)),
    avgMonthlyRent: Math.round(Number(t.avg_rent)),
    perZone: perZone.rows.map((z) => ({ ...z, avgSalePricePerM2: Number(z.avgSalePricePerM2) })),
  };
}
