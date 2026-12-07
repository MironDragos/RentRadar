// Database access for bot users and their usage events (012_telegram.sql, 016_telegram_v2.sql).
import type { Pool } from "pg";
import { isLang, langFromTelegram, type Lang } from "./i18n/index.js";

export type EventKind =
  | "start"
  | "lang"
  | "check"
  | "warning_shown"
  | "share"
  | "search"
  | "open_listing"
  | "watch_add"
  | "watch_remove"
  | "watch_notify"
  | "offer"
  | "budget"
  | "budget_open_zone"
  | "announce"
  | "example"
  | "budget_ask"
  | "text_search"
  | "owner_intent"
  | "similar_search"
  | "channel_hint";

/**
 * Creates the user or updates them on every update: seen now, active again
 * (they wrote, so they didn't block us). The first source and the first
 * language stay; later ones don't overwrite them.
 */
export async function touchUser(
  db: Pool,
  u: { chat_id: number; username?: string; first_name?: string; language_code?: string; source?: string | null },
): Promise<{ lang: Lang; isNew: boolean; langChosen: boolean; roStreak: number }> {
  const r = await db.query(
    `INSERT INTO tg_user (chat_id, username, first_name, lang, source, last_seen_at)
     VALUES ($1, $2, $3, $4, $5, now())
     ON CONFLICT (chat_id) DO UPDATE SET
       username = EXCLUDED.username, first_name = EXCLUDED.first_name,
       active = true, last_seen_at = now(),
       lang = coalesce(tg_user.lang, EXCLUDED.lang),
       source = coalesce(tg_user.source, EXCLUDED.source)
     RETURNING lang, (xmax = 0) AS is_new, lang_chosen, ro_streak`,
    [u.chat_id, u.username ?? null, u.first_name ?? null, langFromTelegram(u.language_code), u.source ?? null],
  );
  const row = r.rows[0];
  return {
    lang: isLang(row.lang) ? row.lang : "ro", isNew: row.is_new, langChosen: row.lang_chosen, roStreak: row.ro_streak,
  };
}

/** chosen: the person picked it (a language button); the bot then never switches by itself. */
export async function setLang(db: Pool, chatId: number | string, lang: Lang, chosen: boolean): Promise<void> {
  await db.query(
    "UPDATE tg_user SET lang = $2, lang_chosen = lang_chosen OR $3, ro_streak = 0 WHERE chat_id = $1",
    [chatId, lang, chosen],
  );
}

export async function setRoStreak(db: Pool, chatId: number | string, n: number): Promise<void> {
  await db.query("UPDATE tg_user SET ro_streak = $2 WHERE chat_id = $1", [chatId, n]);
}

/** The person blocked the bot or deleted the chat: stop writing to them. */
export async function markBlocked(db: Pool, chatId: number | string): Promise<void> {
  await db.query("UPDATE tg_user SET active = false WHERE chat_id = $1", [chatId]);
}

export async function logEvent(
  db: Pool,
  chatId: number | string,
  kind: EventKind,
  payload?: Record<string, unknown>,
): Promise<void> {
  await db.query("INSERT INTO tg_event (chat_id, kind, payload) VALUES ($1, $2, $3)", [
    chatId,
    kind,
    payload === undefined ? null : JSON.stringify(payload),
  ]);
}

/** Whether this person saw the channel line today (a day in Chișinău). */
export async function channelHintToday(db: Pool, chatId: number | string): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM tg_event WHERE chat_id = $1 AND kind = 'channel_hint'
       AND (created_at AT TIME ZONE 'Europe/Chisinau')::date = (now() AT TIME ZONE 'Europe/Chisinau')::date LIMIT 1`,
    [chatId],
  );
  return r.rowCount! > 0;
}

/** Checks of ads that weren't in our database (each one read live from 999.md) in the last hour. */
export async function liveChecksLastHour(db: Pool, chatId: number | string): Promise<number> {
  const r = await db.query(
    `SELECT count(*)::int AS n FROM tg_event
     WHERE chat_id = $1 AND kind = 'check' AND payload->>'in_db' = 'false' AND created_at > now() - interval '1 hour'`,
    [chatId],
  );
  return r.rows[0].n;
}

/**
 * The budget question this person was asked in the last 30 minutes (service and rooms),
 * so a number they type next is read as their budget. The webhook keeps no other state.
 */
export async function lastBudgetAsk(db: Pool, chatId: number | string): Promise<{ svc: string; rooms: number } | null> {
  const r = await db.query(
    `SELECT payload FROM tg_event
     WHERE chat_id = $1 AND kind = 'budget_ask' AND created_at > now() - interval '30 minutes'
     ORDER BY id DESC LIMIT 1`,
    [chatId],
  );
  return r.rows[0]?.payload ?? null;
}
