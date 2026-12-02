import express from "express";
import { DB } from "../db/db.js";
import cors from "cors";

export const app = express();

const allowedOrigins = [
  "http://localhost:3000",
  process.env.FRONTEND_URL, 
].filter(Boolean);

app.use(cors({ origin: allowedOrigins }));
app.use(express.json());

const LISTING_SORTS = {
  newest: "first_date DESC NULLS LAST, id DESC",
  price_asc: "price ASC, id DESC",
  price_desc: "price DESC, id DESC",
  area_asc: "m2 ASC, id DESC",
  area_desc: "m2 DESC, id DESC",
} as const;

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
    if (kind === "apartment" || kind === "room") {
      params.push(kind);
      conditions.push(`property_kind = $${params.length}`);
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
    const totalListings = await DB.query("SELECT COUNT(*) FROM listing WHERE canonical_id IS NULL");
    const totalChirie = await DB.query(
      "SELECT COUNT(*) FROM listing WHERE canonical_id IS NULL AND offer_type IN ('De închiriat lunar', 'De închiriat pe zi');",
    );
    const totalVanzare = await DB.query(
      "SELECT COUNT(*) FROM listing WHERE canonical_id IS NULL AND offer_type ='Vând';",
    );
    const avgPriceChirie = await DB.query(
      "SELECT AVG(price) FROM listing WHERE canonical_id IS NULL AND offer_type IN ('De închiriat lunar');",
    );
    const avgPriceVanzare = await DB.query(
      "SELECT AVG(price) FROM listing WHERE canonical_id IS NULL AND offer_type ='Vând';",
    );
    const avgArea = await DB.query("SELECT AVG(m2) FROM listing WHERE canonical_id IS NULL;");
    const avgPricesPerSector = await DB.query(
      "SELECT zone, CEIL(AVG(CASE WHEN offer_type = 'De închiriat lunar' THEN price END)) AS avgChirie, CEIL(AVG(CASE WHEN offer_type = 'Vând' THEN price END)) AS avgVanzare FROM listing WHERE canonical_id IS NULL AND zone IN ('Botanica', 'Ciocana', 'Centru', 'Râșcani', 'Buiucani') AND offer_type IN ('Vând', 'De închiriat lunar') GROUP BY zone;",
    );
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
    });
  } catch (err) {
    console.error("STATS ERROR:", err);
    res.status(500).json({ error: "failed" });
  }
});
app.get("/deals", async (req, res) => {
  const averageVanzare = await DB.query(
    "SELECT AVG(price/m2) FROM listing WHERE canonical_id IS NULL AND offer_type = 'Vând'",
  );
  const averageChirie = await DB.query(
    "SELECT AVG(price/m2) FROM listing WHERE canonical_id IS NULL AND offer_type = 'De închiriat lunar'",
  );
  const dealsVanzare = await DB.query(
    "SELECT * FROM (SELECT id, price, m2, zone, rooms, ROUND((price/m2),2) as price_per_m2 FROM listing WHERE canonical_id IS NULL AND offer_type = 'Vând' AND active = TRUE AND zone IN ('Centru','Râșcani','Ciocana','Botanica','Buiucani')) AS d WHERE price_per_m2 > 1000 ORDER BY price_per_m2 ASC LIMIT 21",
  );
  const dealsChirie = await DB.query(
    "SELECT * FROM (SELECT id, price, m2, zone, rooms, ROUND((price/m2),2) as price_per_m2 FROM listing WHERE canonical_id IS NULL AND offer_type = 'De închiriat lunar' AND active = TRUE AND zone IN ('Centru','Râșcani','Ciocana','Botanica','Buiucani')) AS d WHERE price_per_m2>1 ORDER BY price_per_m2 ASC LIMIT 21",
  );
  res.json({
    averageVanzare: averageVanzare.rows,
    averageChirie: averageChirie.rows,
    dealsVanzare: dealsVanzare.rows,
    dealsChirie: dealsChirie.rows,
  });
});