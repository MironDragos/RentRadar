// Sending to a chat: retries on rate limits, and knowing when a chat is gone.
import { GrammyError } from "grammy";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * True when the chat can't be reached any more: the person blocked the bot or
 * deleted their account (403), or the chat is gone (400 "chat not found").
 * Such people are marked inactive instead of failing again every time.
 */
export const isBlocked = (err: unknown) =>
  err instanceof GrammyError &&
  (err.error_code === 403 || (err.error_code === 400 && /chat not found|user not found/i.test(err.description)));

/** Runs a Telegram call; on "too many requests" (429) waits as asked and tries once more. */
export async function withRetry<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof GrammyError && err.error_code === 429) {
      await sleep((err.parameters.retry_after ?? 5) * 1000);
      return await call();
    }
    throw err;
  }
}
