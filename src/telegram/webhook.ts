// Webhook route on the API (Vercel): Telegram POSTs every update to /telegram.
import { webhookCallback } from "grammy";
import type { Express } from "express";
import { DB } from "../db/db.js";
import { createBot } from "./bot.js";

export function mountTelegram(app: Express): void {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return; // No token configured: the API runs without the bot.

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) {
    console.warn("TELEGRAM_WEBHOOK_SECRET is not set: /telegram accepts requests from anyone.");
  }
  const bot = createBot(DB, token);
  // secretToken: Telegram sends it in a header; requests without it are refused,
  // so nobody else can post fake updates to this route.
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
