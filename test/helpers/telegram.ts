// A fake Telegram API and a bot driven with fake updates, for bot tests.
import type pg from "pg";
import { GrammyError, type Api } from "grammy";
import { createBot, type BotOptions } from "../../src/telegram/bot.js";

export type Call = { method: string; payload: any };

/** Records every API call; chats in `blocked` answer 403, chats in `failing` answer 400. */
export function fakeApi(target: { api: Api }, calls: Call[], blocked: number[] = [], failing: number[] = []) {
  target.api.config.use(async (_prev, method, payload: any) => {
    calls.push({ method, payload });
    if (blocked.includes(Number(payload?.chat_id))) {
      throw new GrammyError("x", { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }, method, payload);
    }
    if (failing.includes(Number(payload?.chat_id))) {
      throw new GrammyError("x", { ok: false, error_code: 400, description: "Bad Request: message is too long" }, method, payload);
    }
    const me = { id: 123, is_bot: true, first_name: "RR", username: "rr_bot", can_join_groups: false,
      can_read_all_group_messages: false, supports_inline_queries: false };
    const msg = { message_id: 1, date: 0, chat: { id: payload?.chat_id ?? 42, type: "private" } };
    return { ok: true, result: (method === "getMe" ? me : /^(answerCallbackQuery|set)/.test(method) ? true : msg) as any };
  });
}

/** A bot on the test database, talking to one person; say() sends text, press() a button. */
export async function botHarness(pool: pg.Pool, from: { id: number; language_code?: string }, opts: BotOptions = {}) {
  const calls: Call[] = [];
  const bot = createBot(pool, "123:test", opts);
  fakeApi(bot, calls);
  await bot.init(); // on the webhook, webhookCallback does this
  const user = { is_bot: false, first_name: "Ana", ...from };
  const chat = { id: from.id, type: "private" as const, first_name: "Ana" };
  let u = 1;
  const say = (text: string) =>
    bot.handleUpdate({
      update_id: u++,
      message: {
        message_id: u, date: 0, chat, from: user, text,
        ...(text.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0]!.length }] } : {}),
      },
    } as any);
  const press = (data: string) =>
    bot.handleUpdate({
      update_id: u++,
      callback_query: { id: String(u), from: user, chat_instance: "c", data,
        message: { message_id: 5, date: 0, chat, from: { id: 123, is_bot: true, first_name: "RR" }, text: "menu" } },
    } as any);
  const sent = () => calls.filter((c) => /^(send|edit)/.test(c.method));
  const last = () => sent().at(-1)!.payload;
  return { calls, say, press, sent, last };
}
