// One-off: tells everyone already using the bot that it changed (v1 alerts -> v2).
//   npm run bot:announce
// Safe to run twice: whoever got it (an "announce" event) is skipped.
import "dotenv/config";
import { pathToFileURL } from "node:url";
import { Api } from "grammy";
import type { Pool } from "pg";
import { t, type Lang } from "./i18n/index.js";
import { menuKeyboard } from "./keyboards.js";
import { isBlocked, withRetry } from "./send.js";
import { logEvent, markBlocked } from "./users.js";

const GAP_MS = Number(process.env.TG_SEND_GAP_MS ?? 350);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function announce(db: Pool, api: Api) {
  const all = await db.query(
    `SELECT u.chat_id, u.lang,
            EXISTS (SELECT 1 FROM tg_event e WHERE e.chat_id = u.chat_id AND e.kind = 'announce') AS done
     FROM tg_user u WHERE u.active ORDER BY u.chat_id`,
  );
  const out = { sent: 0, blocked: 0, failed: 0, skipped: 0 };
  for (const u of all.rows as { chat_id: string; lang: Lang | null; done: boolean }[]) {
    if (u.done) {
      out.skipped++;
      continue;
    }
    const lang: Lang = u.lang === "ru" ? "ru" : "ro";
    try {
      await withRetry(() => api.sendMessage(u.chat_id, t(lang).announce, { reply_markup: menuKeyboard(lang) }));
      await logEvent(db, u.chat_id, "announce");
      out.sent++;
    } catch (err: any) {
      if (isBlocked(err)) {
        await markBlocked(db, u.chat_id);
        out.blocked++;
      } else {
        console.error(`announce to ${u.chat_id} failed:`, err?.message ?? err);
        out.failed++;
      }
    }
    if (GAP_MS) await sleep(GAP_MS);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.error("Set TELEGRAM_BOT_TOKEN in .env");
    process.exit(1);
  }
  const { DB } = await import("../db/db.js");
  console.log("Announcement:", await announce(DB, new Api(token)));
  await DB.end();
}
