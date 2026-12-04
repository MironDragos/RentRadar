// One-off setup for production: points Telegram at the API's /telegram route
// and sets the command list shown in the chat menu.
//   npm run bot:webhook
// Needs TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and API_URL
// (e.g. https://rentradar-api.vercel.app) in .env.
import "dotenv/config";
import { Api } from "grammy";
import { COMMANDS, DESCRIPTION, SHORT_DESCRIPTION } from "./bot.js";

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
await api.setMyCommands(COMMANDS);
await api.setMyDescription(DESCRIPTION);
await api.setMyShortDescription(SHORT_DESCRIPTION);
console.log("Webhook:", await api.getWebhookInfo());
process.exit(0);
