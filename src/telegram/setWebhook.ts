// One-off setup for production: points Telegram at the API's /telegram route
// and sets the commands and descriptions, in Romanian (default) and Russian.
//   npm run bot:webhook
// Needs TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and API_URL
// (e.g. https://rentradar-api.vercel.app) in .env.
import "dotenv/config";
import { Api } from "grammy";
import { t } from "./i18n/index.js";

const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const apiUrl = process.env.API_URL?.replace(/\/$/, "");
if (!token || !secret || !apiUrl) {
  console.error("Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and API_URL in .env");
  process.exit(1);
}

const api = new Api(token);
await api.setWebhook(`${apiUrl}/telegram`, {
  secret_token: secret,
  allowed_updates: ["message", "callback_query"],
});
// Without language_code: everyone whose Telegram isn't in Russian sees Romanian.
for (const code of [undefined, "ro", "ru"] as const) {
  const d = t(code === "ru" ? "ru" : "ro");
  const opts = code ? { language_code: code } : {};
  await api.setMyCommands(d.commands, opts);
  await api.setMyDescription(d.description, opts);
  await api.setMyShortDescription(d.shortDescription, opts);
}
console.log("Webhook:", await api.getWebhookInfo());
// The bot's own account: with it on Vercel, cold starts skip the getMe call.
console.log("Set this as TELEGRAM_BOT_INFO on Vercel:");
console.log(JSON.stringify(await api.getMe()));
process.exit(0);
