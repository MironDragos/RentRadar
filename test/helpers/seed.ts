import type pg from "pg";

/** Minimal row for SQL-level tests. Unspecified fields get apartment defaults. */
export type SeedRow = {
  id_extern?: string; price: number; m2: number; zone?: string; city?: string;
  kind?: string; offer?: string; rooms?: number | null; floor?: number | null;
  total_floors?: number | null; land?: number | null; levels?: number | null;
  active?: boolean; canonical_id?: number | null; first_date?: string; last_check?: string;
  images?: string[] | null; lat?: number | null; lon?: number | null; housing_type?: string | null;
};

let n = 0;
let unique = 0;
const HOUSES = ["house", "duplex", "townhouse"];
/**
 * Default floor (apartments) and land (houses) differ per row, so rows seeded
 * with the same price and m² are different flats, not copies of one ad (see
 * 014_data_quality.sql). Pass floor / land explicitly to seed copies.
 */
const nextFloor = () => 1 + (unique++ % 500);
const nextLand = () => 6 + (unique++ % 500) / 100;

/** Inserts one listing and returns its id. */
export async function seed(pool: pg.Pool, r: SeedRow): Promise<number> {
  const kind = r.kind ?? "apartment";
  const house = HOUSES.includes(kind);
  const res = await pool.query(
    `INSERT INTO listing (id_extern, title, price, m2, zone, city, rooms, floor, offer_type, link,
       active, property_kind, land_area, levels, canonical_id, first_date, last_check,
       total_floors, images, lat, lon, housing_type)
     VALUES ($1::text,'x',$2,$3,$4,$5,$6,$7,$8,'https://999.md/ro/'||$1::text,$9,$10,$11,$12,$13,
       coalesce($14::date, CURRENT_DATE), coalesce($15::date, CURRENT_DATE), $16, $17, $18, $19, $20)
     RETURNING id`,
    [
      r.id_extern ?? `s${process.pid}-${n++}`, r.price, r.m2, r.zone ?? "Botanica", r.city ?? "Chișinău",
      house ? null : r.rooms === undefined ? 2 : r.rooms, house ? null : r.floor === undefined ? nextFloor() : r.floor,
      r.offer ?? "Vând", r.active ?? true, kind, house ? (r.land ?? nextLand()) : null, house ? (r.levels ?? 2) : null,
      r.canonical_id ?? null, r.first_date ?? null, r.last_check ?? null,
      r.total_floors ?? null, r.images ?? null, r.lat ?? null, r.lon ?? null,
      r.housing_type === undefined ? (house ? null : "Secundar") : r.housing_type,
    ],
  );
  return res.rows[0].id;
}

export async function addDrop(pool: pg.Pool, id: number, oldPrice: number, newPrice: number, date?: string) {
  await pool.query(
    "INSERT INTO price_history (property_id, old_price, new_price, date_change) VALUES ($1,$2,$3,coalesce($4::date, CURRENT_DATE))",
    [id, oldPrice, newPrice, date ?? null],
  );
}
