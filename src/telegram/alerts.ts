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
import { noCheck, type Check, type Verify } from "./verify.js";

/** Most listings one person gets per run; the rest wait on the site. */
export const MAX_PER_RUN = 10;
/** Most live checks on 999.md per run; past it, listings go out as they are in the database. */
export const MAX_CHECKS = Number(process.env.TG_MAX_CHECKS ?? 400);
/** Pause between messages, to stay well under Telegram's limits. */
const GAP_MS = Number(process.env.TG_SEND_GAP_MS ?? 350);
const CONTACT = process.env.TG_CONTACT ?? "";

export type ChatPlan = {
  chatId: string;
  /** Listings to send now, best deal first. */
  send: PendingRow[];
  /** Matches not looked at (per-run cap or free quota): they wait for later or the site. */
  leftOver: number;
  /** Matches dropped by the live check (removed from 999.md, or changed since the scrape). */
  rejected: number;
  /** Send the "free alerts used up" message after this run. */
  notifyLimit: boolean;
};

/**
 * Groups pending rows by person and decides what each one gets: best deals
 * first, each checked with `verify` until the person's allowance is filled.
 * Listings that fail the check are skipped and the next one is tried.
 */
export async function planAlerts(rows: PendingRow[], verify: Verify = noCheck): Promise<ChatPlan[]> {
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

    const send: PendingRow[] = [];
    let rejected = 0;
    let looked = 0;
    for (; looked < list.length && send.length < allowed; looked++) {
      const c = await verify(list[looked]!);
      // "unknown" (999.md didn't answer) still goes out: better than losing the alert.
      if (c === "ok" || c === "unknown") send.push(list[looked]!);
      else rejected++;
    }
    const leftOver = list.length - looked;
    const usedUp = !u.paid && send.length >= quotaLeft;
    plans.push({
      chatId,
      send,
      leftOver,
      rejected,
      // Only when they actually miss something because of the quota, and only once.
      notifyLimit: usedUp && leftOver > 0 && !u.limit_notified,
    });
  }
  return plans;
}

/**
 * Wraps a check for one run: each listing is checked once even when it goes
 * to many people, at most MAX_CHECKS times in all, and after 5 "unknown" in a
 * row (999.md is rate-limiting us) the rest go out unchecked.
 */
export function runCheck(verify: Verify, max = MAX_CHECKS) {
  const seen = new Map<number, Promise<Check>>();
  const stats = { checked: 0, gone: 0, changed: 0, unknown: 0 };
  let unknownRun = 0;
  const check: Verify = (l) => {
    const known = seen.get(l.id);
    if (known) return known;
    if (stats.checked >= max || unknownRun >= 5) return Promise.resolve("unknown");
    stats.checked++;
    const p = verify(l).then((c) => {
      unknownRun = c === "unknown" ? unknownRun + 1 : 0;
      if (c !== "ok") stats[c]++;
      return c;
    });
    seen.set(l.id, p);
    return p;
  };
  return { check, stats };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type AlertsSummary = {
  people: number;
  sent: number;
  blocked: number;
  failed: number;
  /** Live checks: how many listings were looked up, and how many were dropped. */
  checked: number;
  gone: number;
  changed: number;
};

export async function sendAlerts(db: Pool, api: Api, verify: Verify = noCheck): Promise<AlertsSummary> {
  const { check, stats } = runCheck(verify);
  const plans = (await planAlerts(await pendingAlerts(db), check)).filter((p) => p.send.length || p.notifyLimit);
  const summary: AlertsSummary = { people: plans.length, sent: 0, blocked: 0, failed: 0, checked: 0, gone: 0, changed: 0 };
  Object.assign(summary, { checked: stats.checked, gone: stats.gone, changed: stats.changed });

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
        await recordSent(db, p.chatId, l, true);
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
