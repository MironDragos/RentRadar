// After every scrape run: send each person the new deals that match their alerts.
import type { Api } from "grammy";
import type { Pool } from "pg";
import { SITE_URL } from "./format.js";
import {
  FREE_LISTINGS,
  markBlocked,
  markLimitNotified,
  pendingAlerts,
  recordSent,
  type PendingRow,
} from "./repo.js";
import { isBlocked, sendListing, withRetry } from "./send.js";

/** Most listings one person gets per run; the rest wait on the site. */
export const MAX_PER_RUN = 10;
/** Pause between messages, to stay well under Telegram's limits. */
const GAP_MS = Number(process.env.TG_SEND_GAP_MS ?? 350);
const CONTACT = process.env.TG_CONTACT ?? "";

export type ChatPlan = {
  chatId: string;
  /** Listings to send now, best deal first. */
  send: PendingRow[];
  /** Matches left out (per-run cap or free quota). */
  leftOver: number;
  /** Send the "free alerts used up" message after this run. */
  notifyLimit: boolean;
};

/** Groups pending rows by person and decides what each one gets. Pure: no I/O. */
export function planAlerts(rows: PendingRow[]): ChatPlan[] {
  const byChat = new Map<string, PendingRow[]>();
  for (const r of rows) {
    const list = byChat.get(r.chat_id) ?? [];
    list.push(r);
    byChat.set(r.chat_id, list);
  }

  const plans: ChatPlan[] = [];
  for (const [chatId, list] of byChat) {
    list.sort((a, b) => Number(a.sim_diff_pct) - Number(b.sim_diff_pct));
    const u = list[0]!;
    const quotaLeft = u.paid ? Infinity : Math.max(0, FREE_LISTINGS - u.alerts_sent);
    const allowed = Math.min(MAX_PER_RUN, quotaLeft);
    const send = list.slice(0, allowed);
    const usedUp = !u.paid && send.length >= quotaLeft;
    plans.push({
      chatId,
      send,
      leftOver: list.length - send.length,
      // Only when they actually miss something because of the quota, and only once.
      notifyLimit: usedUp && list.length > send.length && !u.limit_notified,
    });
  }
  return plans;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type AlertsSummary = { people: number; sent: number; blocked: number; failed: number };

export async function sendAlerts(db: Pool, api: Api): Promise<AlertsSummary> {
  const plans = planAlerts(await pendingAlerts(db));
  const summary: AlertsSummary = { people: plans.length, sent: 0, blocked: 0, failed: 0 };

  for (const p of plans) {
    try {
      if (p.send.length) {
        await withRetry(() =>
          api.sendMessage(p.chatId, `Am găsit ${p.send.length === 1 ? "o ofertă nouă" : `${p.send.length} oferte noi`} sub piață pentru alertele tale:`),
        );
      }
      for (const l of p.send) {
        await sleep(GAP_MS);
        await sendListing(api, p.chatId, l);
        await recordSent(db, p.chatId, l.id, true);
        summary.sent++;
      }
      if (p.notifyLimit) {
        await withRetry(() =>
          api.sendMessage(
            p.chatId,
            `Ai folosit alertele gratuite. Mai sunt ${p.leftOver} oferte care se potrivesc, le găsești pe ${SITE_URL}/oferte.` +
              (CONTACT ? `\nPentru alerte nelimitate scrie-ne: ${CONTACT}` : ""),
          ),
        );
        await markLimitNotified(db, p.chatId);
      } else if (p.leftOver > 0 && p.send.length) {
        await withRetry(() =>
          api.sendMessage(p.chatId, `Mai sunt ${p.leftOver} oferte care se potrivesc: ${SITE_URL}/oferte`),
        );
      }
    } catch (err: any) {
      if (isBlocked(err)) {
        await markBlocked(db, p.chatId);
        summary.blocked++;
      } else {
        // One person's failure must not stop the others.
        console.error(`Telegram: sending to ${p.chatId} failed:`, err?.message ?? err);
        summary.failed++;
      }
    }
  }
  return summary;
}
