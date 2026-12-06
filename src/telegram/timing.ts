// Timing logs for the webhook, on with BOT_TIMING=1: cold start, every Telegram API
// call (getMe included), every database query and each update's total. Logs only
// durations, the API method and the start of the SQL: no parameters, no tokens.
import type { Bot } from "grammy";
import type { Pool } from "pg";

export const timingOn = () => process.env.BOT_TIMING === "1";

const loadedAt = performance.now();
let firstUpdateSeen = false;

const log = (line: string) => console.log(`[timing] ${line}`);
const ms = (t0: number) => `${Math.round(performance.now() - t0)}ms`;

/** Once per instance: how long from loading the code to the first update (the cold start). */
export function markUpdate(): void {
  if (!timingOn() || firstUpdateSeen) return;
  firstUpdateSeen = true;
  log(`cold start: first update ${ms(loadedAt)} after load`);
}

/** Test helper: forget that this instance saw an update. */
export function resetColdStart(): void {
  firstUpdateSeen = false;
}

/** The pool, with each query timed when BOT_TIMING=1. */
export function timedPool(db: Pool): Pool {
  if (!timingOn()) return db;
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop !== "query") return Reflect.get(target, prop, receiver);
      return async (...args: unknown[]) => {
        const t0 = performance.now();
        try {
          return await (target.query as (...a: unknown[]) => Promise<unknown>)(...args);
        } finally {
          const sql = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string })?.text ?? "";
          log(`db ${ms(t0)} ${sql.replace(/\s+/g, " ").trim().slice(0, 60)}`);
        }
      };
    },
  }) as Pool;
}

/** Times every Telegram API call (getMe, sendMessage, ...) and each update as a whole. */
export function timeBot(bot: Bot<any>): void {
  if (!timingOn()) return;
  bot.api.config.use(async (prev, method, payload, signal) => {
    const t0 = performance.now();
    try {
      return await prev(method, payload, signal);
    } finally {
      log(`api ${method} ${ms(t0)}`);
    }
  });
}

/** Middleware: the update's total time. */
export async function timeUpdate(updateId: number, next: () => Promise<void>): Promise<void> {
  if (!timingOn()) return next();
  markUpdate();
  const t0 = performance.now();
  try {
    await next();
  } finally {
    log(`update ${updateId} total ${ms(t0)}`);
  }
}
