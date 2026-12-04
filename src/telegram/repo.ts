// Database access for the Telegram bot (tables from 012_telegram.sql).
import type { Pool } from "pg";
import type { AlertListing } from "./format.js";

/** Free users: this many saved alerts and this many listings sent, in total. */
export const FREE_SAVED_ALERTS = Number(process.env.TG_FREE_SAVED_ALERTS ?? 1);
export const FREE_LISTINGS = Number(process.env.TG_FREE_LISTINGS ?? 10);
/** Paid users: saved alerts cap (just to keep things sane). */
export const PAID_SAVED_ALERTS = 10;

export type TgUser = {
  chat_id: string; // BIGINT comes back from pg as a string
  paid: boolean;
  alerts_sent: number;
  limit_notified: boolean;
};

export type AlertRow = {
  id: number;
  offer_type: string;
  zone: string | null;
  rooms: number | null;
  max_price: string | null;
};

/**
 * When a listing matches an alert (aliases: a = tg_alert, l = listing_card).
 * Only "under" verdicts: at least 10% under similar listings, but not so far
 * under that it is probably a typo (the verdict is null then, see 011_similar.sql).
 */
const MATCH = `
  l.canonical_id IS NULL AND l.active AND l.verdict = 'under'
  AND l.kind_group = 'apartments' AND l.city = 'Chișinău'
  AND l.offer_type = a.offer_type
  AND (a.zone IS NULL OR l.zone = a.zone)
  AND (a.rooms IS NULL OR (a.rooms >= 4 AND l.rooms >= 4) OR l.rooms = a.rooms)
  AND (a.max_price IS NULL OR l.price <= a.max_price)`;

const LISTING_FIELDS = `
  l.id, l.offer_type, l.property_kind, l.zone, l.rooms, l.floor, l.total_floors,
  l.m2, l.price, l.sim_median, l.sim_diff_pct, l.link, l.images,
  CASE WHEN l.last_drop_date >= CURRENT_DATE - 2 AND l.last_drop_amount > 0 THEN l.last_drop_amount END AS recent_drop`;

/** Creates the user, or wakes them up again (unblocked, unpaused). */
export async function upsertUser(
  db: Pool,
  u: { chat_id: number; username?: string; first_name?: string },
): Promise<void> {
  await db.query(
    `INSERT INTO tg_user (chat_id, username, first_name) VALUES ($1, $2, $3)
     ON CONFLICT (chat_id) DO UPDATE SET username = EXCLUDED.username,
       first_name = EXCLUDED.first_name, active = true, paused = false`,
    [u.chat_id, u.username ?? null, u.first_name ?? null],
  );
}

export async function getUser(db: Pool, chatId: number): Promise<TgUser | null> {
  const r = await db.query(
    "SELECT chat_id, paid, alerts_sent, limit_notified FROM tg_user WHERE chat_id = $1",
    [chatId],
  );
  return r.rows[0] ?? null;
}

export async function setPaused(db: Pool, chatId: number | string, paused: boolean): Promise<void> {
  await db.query("UPDATE tg_user SET paused = $2 WHERE chat_id = $1", [chatId, paused]);
}

/** The person blocked the bot: stop sending to them. */
export async function markBlocked(db: Pool, chatId: number | string): Promise<void> {
  await db.query("UPDATE tg_user SET active = false WHERE chat_id = $1", [chatId]);
}

export async function markLimitNotified(db: Pool, chatId: number | string): Promise<void> {
  await db.query("UPDATE tg_user SET limit_notified = true WHERE chat_id = $1", [chatId]);
}

export async function listAlerts(db: Pool, chatId: number): Promise<AlertRow[]> {
  const r = await db.query(
    "SELECT id, offer_type, zone, rooms, max_price FROM tg_alert WHERE chat_id = $1 ORDER BY id",
    [chatId],
  );
  return r.rows;
}

export async function addAlert(
  db: Pool,
  chatId: number,
  a: { offer_type: string; zone: string | null; rooms: number | null; max_price: number | null },
): Promise<number> {
  const r = await db.query(
    `INSERT INTO tg_alert (chat_id, offer_type, zone, rooms, max_price)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [chatId, a.offer_type, a.zone, a.rooms, a.max_price],
  );
  return r.rows[0].id;
}

/** Deletes one of the person's own alerts. False if it wasn't theirs or is gone. */
export async function deleteAlert(db: Pool, chatId: number, alertId: number): Promise<boolean> {
  const r = await db.query("DELETE FROM tg_alert WHERE id = $1 AND chat_id = $2", [alertId, chatId]);
  return (r.rowCount ?? 0) > 0;
}

/** Deals that match an alert right now, best first, not yet sent to this person. */
export async function matchesNow(
  db: Pool,
  alertId: number,
  limit: number,
): Promise<{ total: number; listings: AlertListing[] }> {
  const r = await db.query(
    `SELECT ${LISTING_FIELDS}, count(*) OVER ()::int AS total
     FROM tg_alert a JOIN listing_card l ON ${MATCH}
     WHERE a.id = $1
       AND NOT EXISTS (SELECT 1 FROM tg_sent s WHERE s.chat_id = a.chat_id AND s.listing_id = l.id)
     ORDER BY l.sim_diff_pct ASC, l.id DESC
     LIMIT $2`,
    [alertId, limit],
  );
  return { total: r.rows[0]?.total ?? 0, listings: r.rows };
}

export type PendingRow = AlertListing & {
  chat_id: string;
  paid: boolean;
  alerts_sent: number;
  limit_notified: boolean;
};

/**
 * Everything to send after a scrape run: for every active, unpaused person,
 * the listings that match one of their alerts, are new or just got cheaper
 * (in the last 2 days, and not before the alert was made), and weren't sent yet.
 * One row per (person, listing), even when several alerts match it.
 */
export async function pendingAlerts(db: Pool): Promise<PendingRow[]> {
  const r = await db.query(
    `SELECT DISTINCT ON (u.chat_id, l.id)
       u.chat_id, u.paid, u.alerts_sent, u.limit_notified, ${LISTING_FIELDS}
     FROM tg_alert a
     JOIN tg_user u ON u.chat_id = a.chat_id AND u.active AND NOT u.paused
     JOIN listing_card l ON ${MATCH}
     WHERE greatest(l.first_seen, l.last_drop_date) >= greatest(a.created_at::date, CURRENT_DATE - 2)
       AND NOT EXISTS (SELECT 1 FROM tg_sent s WHERE s.chat_id = u.chat_id AND s.listing_id = l.id)
     ORDER BY u.chat_id, l.id`,
  );
  return r.rows;
}

/** Remembers a sent listing. countsAsAlert: true for alerts (they use up the free quota). */
export async function recordSent(
  db: Pool,
  chatId: number | string,
  listingId: number,
  countsAsAlert: boolean,
): Promise<void> {
  await db.query(
    "INSERT INTO tg_sent (chat_id, listing_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [chatId, listingId],
  );
  if (countsAsAlert) {
    await db.query("UPDATE tg_user SET alerts_sent = alerts_sent + 1 WHERE chat_id = $1", [chatId]);
  }
}
