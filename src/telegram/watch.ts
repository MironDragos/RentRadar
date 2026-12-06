// "Urmărește": follow one apartment; the nightly run says when it gets cheaper
// or when it is no longer published. Table tg_watch (019_tg_watch.sql).
import { InlineKeyboard, type Api } from "grammy";
import type { Pool } from "pg";
import { VERDICT_MARK, cardButtons, cardText, findCardById, headline, type CardRow } from "./card.js";
import { coverPhoto, esc, listingUrl, num } from "./format.js";
import { fmt, t, type Dict, type Lang } from "./i18n/index.js";
import { isBlocked, withRetry } from "./send.js";
import { logEvent, markBlocked } from "./users.js";
import type { Verify } from "./verify.js";
import { offerAllowed } from "./offer.js";

/** Most apartments one person can follow. */
export const MAX_WATCHES = 20;

export async function isWatched(db: Pool, chatId: number, listingId: number): Promise<boolean> {
  const r = await db.query("SELECT 1 FROM tg_watch WHERE chat_id = $1 AND listing_id = $2", [chatId, listingId]);
  return r.rowCount! > 0;
}

/** "added", "limit" (already at MAX_WATCHES) or "exists". */
export async function addWatch(db: Pool, chatId: number, card: CardRow): Promise<"added" | "limit" | "exists"> {
  if (await isWatched(db, chatId, card.id)) return "exists";
  const n = (await db.query("SELECT count(*)::int AS n FROM tg_watch WHERE chat_id = $1", [chatId])).rows[0].n;
  if (n >= MAX_WATCHES) return "limit";
  await db.query(
    `INSERT INTO tg_watch (chat_id, listing_id, price_at_watch, last_notified_price) VALUES ($1, $2, $3, $3)
     ON CONFLICT DO NOTHING`,
    [chatId, card.id, card.price],
  );
  return "added";
}

export async function removeWatch(db: Pool, chatId: number, listingId: number): Promise<void> {
  await db.query("DELETE FROM tg_watch WHERE chat_id = $1 AND listing_id = $2", [chatId, listingId]);
}

export type Watched = CardRow & { price_at_watch: number };

export async function listWatches(db: Pool, chatId: number): Promise<Watched[]> {
  const r = await db.query(
    "SELECT listing_id, price_at_watch::float AS p FROM tg_watch WHERE chat_id = $1 ORDER BY created_at, listing_id",
    [chatId],
  );
  const out: Watched[] = [];
  for (const w of r.rows) {
    const card = await findCardById(db, w.listing_id);
    if (card) out.push({ ...card, price_at_watch: w.p });
  }
  return out;
}

// ── Text ──────────────────────────────────────────────────────────────────

const money = (r: CardRow, v: number, d: Dict) =>
  `${num(v)} ${r.offer_type === "De închiriat pe zi" ? d.card.perDay : r.offer_type === "Vând" ? "€" : d.card.perMonth}`;

/** "1. Apartament cu 2 camere, Botanica – 61 500 € (−3 500 € de când urmărești) · Preț bun" */
export function watchedLine(i: number, r: Watched, d: Dict, lang: Lang): string {
  const diff = r.price - r.price_at_watch;
  const since = Math.abs(diff) < 1 ? d.watch.same
    : fmt(d.watch.since, { diff: `${diff < 0 ? "−" : "+"}${num(Math.abs(diff))} €` });
  const verdict = r.verdict ? ` · ${VERDICT_MARK[r.verdict]} ${d.watch.verdict[r.verdict]}` : "";
  const gone = r.active ? "" : ` · ${d.watch.notSeen}`;
  return `${i}. <a href="${listingUrl(r.id)}">${esc(headline(r, d, lang))}</a> – ${money(r, r.price, d)} (${since})${verdict}${gone}`;
}

/** The "Urmărite" list; the empty list has no buttons at all. */
export function watchesScreen(rows: Watched[], d: Dict, lang: Lang): { text: string; kb?: InlineKeyboard } {
  if (!rows.length) return { text: d.watch.empty };
  const kb = InlineKeyboard.from(rows.map((r, i) => [
    InlineKeyboard.text(`${i + 1}`, `o:${r.id}`), InlineKeyboard.text(`${d.watch.remove} ${i + 1}`, `f:x:${r.id}`),
  ]));
  const lines = rows.map((r, i) => watchedLine(i + 1, r, d, lang));
  return { text: `${d.watch.title}\n\n${lines.join("\n")}\n\n${d.watch.listHint}`, kb };
}

/**
 * The card's buttons: [♡ Urmărește / ♥ Urmărit] [Cât să oferi?] first (spec, section 2),
 * then [Trimite cuiva] [Analiza completă] / [Anunțul original]. No actions for estimates or gone ads.
 */
export function cardButtonsWithWatch(r: CardRow, d: Dict, lang: Lang, watched: boolean): InlineKeyboard {
  const links = cardButtons(r, d, lang);
  if (r.estimate) return links;
  // Gone: no dead end. Similar flats (same service, sector, rooms), or a new search.
  if (!r.active) {
    const next = new InlineKeyboard().text(d.check.similar, `a:${r.id}`).text(d.check.searchNow, "s");
    return InlineKeyboard.from([...next.inline_keyboard, ...links.inline_keyboard]);
  }
  const actions = new InlineKeyboard().text(watched ? d.watch.added : d.watch.add, `f:${watched ? "-" : "+"}:${r.id}`);
  if (offerAllowed(r)) actions.text(d.offer.button, `n:${r.id}`);
  return InlineKeyboard.from([...actions.inline_keyboard, ...links.inline_keyboard]);
}

// ── Nightly check ───────────────────────────────────────────────────────────

/**
 * The same apartment, still published: the watched row itself, or an active
 * row with the same flat (copy key of 015_copies.sql without the price, since
 * a new copy may have a new price).
 */
async function current(db: Pool, id: number): Promise<{ id: number; price: number; active: boolean } | null> {
  const r = await db.query(
    `SELECT coalesce(o.canonical_id, o.id) AS id, o.price::float AS price, true AS active
     FROM listing_card w JOIN listing_card o
       ON o.active AND o.offer_type = w.offer_type AND o.property_kind = w.property_kind
      AND o.zone IS NOT DISTINCT FROM w.zone AND o.rooms IS NOT DISTINCT FROM w.rooms AND o.m2 = w.m2
      AND o.floor IS NOT DISTINCT FROM w.floor AND o.land_area IS NOT DISTINCT FROM w.land_area
      AND o.total_floors IS NOT DISTINCT FROM w.total_floors AND o.housing_type IS NOT DISTINCT FROM w.housing_type
     WHERE w.id = $1
     ORDER BY (o.id = w.id) DESC, (o.canonical_id IS NULL) DESC, o.id
     LIMIT 1`,
    [id],
  );
  if (r.rows[0]) return r.rows[0];
  const self = await db.query("SELECT id, price::float AS price, active FROM listing_card WHERE id = $1", [id]);
  return self.rows[0] ?? null;
}

export type WatchSummary = {
  checked: number; dropped: number; gone: number; moved: number; blocked: number;
  /** Messages that failed for another reason, and watches whose check threw: tried again next night. */
  failed: number;
};

/**
 * After the nightly refresh_listing_card: a real price drop → message with the
 * card; gone (and 999.md confirms) → message, watch deleted; 999.md not
 * answering → try again tomorrow. Typo drops (under half) are ignored.
 * One failing watch never stops the others; its state is only updated once the
 * message went out, so it is tried again the next night.
 */
export async function checkWatches(db: Pool, api: Api, verify: Verify): Promise<WatchSummary> {
  const sum: WatchSummary = { checked: 0, dropped: 0, gone: 0, moved: 0, blocked: 0, failed: 0 };
  const watches = (await db.query(
    // chat_id is BIGINT (a string in node-postgres); Telegram ids fit in a JS number.
    `SELECT w.chat_id::float8 AS chat_id, w.listing_id, w.last_notified_price::float AS last, u.lang
     FROM tg_watch w JOIN tg_user u USING (chat_id) WHERE u.active ORDER BY w.listing_id, w.chat_id`,
  )).rows;
  const blocked = new Set<number>();

  /** True when the message went out. Logs only the chat, the method and Telegram's description. */
  const send = async (chatId: number, text: string, opts: object = {}): Promise<boolean> => {
    if (blocked.has(chatId)) return false;
    try {
      await withRetry(() => api.sendMessage(chatId, text, { parse_mode: "HTML", ...opts }));
      return true;
    } catch (err: any) {
      if (isBlocked(err)) {
        blocked.add(chatId);
        await markBlocked(db, chatId);
        sum.blocked++;
      } else {
        console.error(`Watch message to ${chatId} failed (sendMessage): ${err?.description ?? "unknown error"}`);
        sum.failed++;
      }
      return false;
    }
  };

  const checkOne = async (w: { chat_id: number; listing_id: number; last: number; lang: Lang | null }) => {
    const d = t(w.lang);
    const lang: Lang = w.lang === "ru" ? "ru" : "ro";
    const now = await current(db, w.listing_id);

    if (!now || !now.active) {
      const row = (await db.query("SELECT link, price, m2, zone, rooms, offer_type FROM listing_card WHERE id = $1", [w.listing_id])).rows[0];
      const live = row ? await verify(row) : "gone";
      if (live !== "gone") return; // still online, or 999.md didn't answer: next night
      if (!await send(w.chat_id, d.watch.gone + (row ? `\n${row.link}` : ""), { link_preview_options: { is_disabled: true } })) return;
      await db.query("DELETE FROM tg_watch WHERE chat_id = $1 AND listing_id = $2", [w.chat_id, w.listing_id]);
      await logEvent(db, w.chat_id, "watch_notify", { id: w.listing_id, kind: "gone" });
      sum.gone++;
      return;
    }

    let id = w.listing_id;
    if (now.id !== w.listing_id) {
      // The flat lives on in a copy: follow that one.
      await db.query(
        `UPDATE tg_watch SET listing_id = $3 WHERE chat_id = $1 AND listing_id = $2
           AND NOT EXISTS (SELECT 1 FROM tg_watch WHERE chat_id = $1 AND listing_id = $3)`,
        [w.chat_id, w.listing_id, now.id],
      );
      id = now.id;
      sum.moved++;
    }

    if (now.price > w.last) {
      await db.query("UPDATE tg_watch SET last_notified_price = $3 WHERE chat_id = $1 AND listing_id = $2", [w.chat_id, id, now.price]);
      return;
    }
    if (now.price >= w.last - 0.5 || now.price < w.last * 0.5) return; // same, or a typo

    const card = await findCardById(db, id);
    if (!card) return;
    const head = `<b>${fmt(d.watch.dropped, {
      old: money(card, w.last, d), now: money(card, now.price, d), diff: `${num(w.last - now.price)} €`,
    })}</b>`;
    const photo = coverPhoto(card);
    const ok = await send(w.chat_id, `${head}\n\n${cardText(card, [], d, lang)}`, {
      reply_markup: cardButtonsWithWatch(card, d, lang, true),
      link_preview_options: photo ? { url: photo, prefer_large_media: true, show_above_text: true } : { is_disabled: true },
    });
    if (!ok) return;
    await db.query("UPDATE tg_watch SET last_notified_price = $3 WHERE chat_id = $1 AND listing_id = $2", [w.chat_id, id, now.price]);
    await logEvent(db, w.chat_id, "watch_notify", { id, kind: "drop", from: w.last, to: now.price });
    sum.dropped++;
  };

  for (const w of watches) {
    sum.checked++;
    try {
      await checkOne(w);
    } catch (err: any) {
      console.error(`Watch ${w.listing_id} for ${w.chat_id} failed: ${err?.message ?? "unknown error"}`);
      sum.failed++;
    }
  }
  return sum;
}
