// Local development: run the bot from your laptop with long polling.
//   npm run bot
// Use a separate test bot (its own token from @BotFather) for this: starting
// polling removes the webhook, so with the production token the live bot would
// stop answering until you run `npm run bot:webhook` again.
import "dotenv/config";
import { DB } from "../db/db.js";
import { createBot } from "./bot.js";

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error("Set TELEGRAM_BOT_TOKEN in .env");
  process.exit(1);
}

const bot = createBot(DB, token);
bot.catch((err) => console.error("Telegram error:", err.error));
await bot.start({ onStart: (me) => console.log(`@${me.username} is running (polling). Ctrl+C to stop.`) });
