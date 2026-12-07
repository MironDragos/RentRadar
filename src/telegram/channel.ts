// The public channel (TELEGRAM_CHANNEL_ID, e.g. @rentradar_md): what every
// channel script shares. Posts are kept in tg_channel_post (021_tg_channel.sql).
import type { Pool } from "pg";

/** The channel's @username or numeric id; null when not set (then nothing mentions or posts to it). */
export const channelId = (): string | null => process.env.TELEGRAM_CHANNEL_ID?.trim() || null;

/** "@rentradar_md" for text, or null when the channel isn't a public @username. */
export const channelHandle = (): string | null => {
  const id = channelId();
  return id && id.startsWith("@") ? id : null;
};

/** The bot, opened from the channel: /stats counts these people as source "canal". */
export const BOT_FROM_CHANNEL = "https://t.me/RadarChirii_bot?start=canal";

/** bot_photo: the bot's profile photo was set (not a channel message; kept here for its hash). */
export type ChannelPostKind = "welcome" | "photo" | "bot_photo" | "rent" | "sale" | "weekly";

/** Today's date in Chișinău, "2026-12-07". The daily posts go by this day, not UTC's. */
export function chisinauDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Chisinau" }).format(now);
}

export type ChannelPost = {
  id: number;
  posted_on: string;
  kind: ChannelPostKind;
  message_id: number | null;
  listing_ids: number[];
  meta: Record<string, unknown> | null;
};

/** The newest post of a kind, or null. */
export async function lastPost(db: Pool, kind: ChannelPostKind): Promise<ChannelPost | null> {
  const r = await db.query(
    `SELECT id, posted_on::text, kind, message_id, listing_ids, meta FROM tg_channel_post
     WHERE kind = $1 ORDER BY id DESC LIMIT 1`,
    [kind],
  );
  return r.rows[0] ?? null;
}

export async function savePost(
  db: Pool,
  p: { posted_on: string; kind: ChannelPostKind; message_id: number | null; listing_ids?: number[]; meta?: Record<string, unknown> },
): Promise<void> {
  await db.query(
    "INSERT INTO tg_channel_post (posted_on, kind, message_id, listing_ids, meta) VALUES ($1, $2, $3, $4, $5)",
    [p.posted_on, p.kind, p.message_id, p.listing_ids ?? [], p.meta === undefined ? null : JSON.stringify(p.meta)],
  );
}
