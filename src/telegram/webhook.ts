// Webhook route on the API (Vercel): Telegram POSTs every update to /telegram.
import { webhookCallback, type Bot } from "grammy";
import type { Express } from "express";
import { DB } from "../db/db.js";
import { createBot } from "./bot.js";

export type MountOptions = {
  /** A ready bot (tests); by default the RentRadar bot on the database. */
  bot?: Bot<any>;
};

export function mountTelegram(app: Express, opts: MountOptions = {}): void {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return; // No token configured: the API runs without the bot.

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) {
    // Without the secret anyone could post fake updates (even "from" the
    // owner), so the route stays off, as without a token.
    console.error("TELEGRAM_WEBHOOK_SECRET is not set: the /telegram webhook is off.");
    return;
  }
  const bot = opts.bot ?? createBot(DB, token);
  // secretToken: Telegram sends it in the X-Telegram-Bot-Api-Secret-Token
  // header; a request without it, or with another value, gets 401 before any
  // handler runs.
  app.post(
    "/telegram",
    webhookCallback(bot, "express", {
      secretToken: secret,
      // If handling takes too long, answer Telegram anyway: an error answer
      // would make it resend the update (and e.g. save the same alert twice).
      onTimeout: "return",
    }),
  );
}
