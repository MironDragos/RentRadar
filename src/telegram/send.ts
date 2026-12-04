// Sending one listing to one chat, with the photo when there is one.
import { GrammyError, InlineKeyboard, type Api } from "grammy";
import { coverPhoto, listingText, listingUrl, type AlertListing } from "./format.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** True when Telegram says the person blocked the bot or deleted their account. */
export const isBlocked = (err: unknown) => err instanceof GrammyError && err.error_code === 403;

/** Runs a Telegram call; on "too many requests" (429) waits as asked and tries once more. */
export async function withRetry<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof GrammyError && err.error_code === 429) {
      const wait = (err.parameters.retry_after ?? 5) * 1000;
      await sleep(wait);
      return await call();
    }
    throw err;
  }
}

export function listingButtons(l: AlertListing): InlineKeyboard {
  return new InlineKeyboard().url("Vezi pe RentRadar", listingUrl(l.id)).url("Deschide pe 999.md", l.link);
}

/** Sends the listing as a photo with caption; falls back to plain text if the photo fails. */
export async function sendListing(api: Api, chatId: number | string, l: AlertListing): Promise<void> {
  const text = listingText(l);
  const reply_markup = listingButtons(l);
  const photo = coverPhoto(l);
  if (photo) {
    try {
      await withRetry(() => api.sendPhoto(chatId, photo, { caption: text, parse_mode: "HTML", reply_markup }));
      return;
    } catch (err) {
      // A blocked bot stays blocked; anything else (bad photo URL) -> try as text.
      if (isBlocked(err)) throw err;
    }
  }
  await withRetry(() =>
    api.sendMessage(chatId, text, {
      parse_mode: "HTML",
      reply_markup,
      link_preview_options: { is_disabled: true },
    }),
  );
}
