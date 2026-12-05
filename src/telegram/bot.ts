// The RentRadar Telegram bot (v2): handlers only. Used by both the local poller
// (poll.ts) and the webhook route on the API (webhook.ts).
// See docs/superpowers/specs/2026-12-05-telegram-bot-v2-design.md.
import { Bot, type Context } from "grammy";
import type { Pool } from "pg";
import { cardButtons, cardText, cheaperSimilar, findCard } from "./card.js";
import { coverPhoto, SITE_URL } from "./format.js";
import { fmt, isLang, t, type Dict, type Lang } from "./i18n/index.js";
import { langKeyboard, menuAction, menuKeyboard } from "./keyboards.js";
import { adIdFromText, looksLikeLink } from "./link.js";
import { signalsOf } from "./signals.js";
import { parseSource } from "./source.js";
import { isAdmin, ownerStats, statsText } from "./stats.js";
import { logEvent, setLang, touchUser } from "./users.js";

/** Every handler knows the person's language and its dictionary. */
export type BotContext = Context & { lang: Lang; d: Dict };

const noPreview = { link_preview_options: { is_disabled: true } } as const;

export function createBot(db: Pool, token: string): Bot<BotContext> {
  const bot = new Bot<BotContext>(token);

  // Errors are logged here instead of being thrown. With a webhook, a thrown
  // error would make the route answer 500 and Telegram would resend the same
  // update again and again. (bot.catch only works with polling.)
  bot.use(async (ctx, next) => {
    ctx.lang = "ro";
    ctx.d = t("ro");
    try {
      await next();
    } catch (err: any) {
      console.error(`Telegram update ${ctx.update.update_id} failed:`, err?.message ?? err);
      try {
        if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: ctx.d.error });
        else if (ctx.chat) await ctx.reply(ctx.d.error);
      } catch {
        // Nothing more we can do.
      }
    }
  });

  // The bot only talks in private chats.
  const pm = bot.chatType("private");

  // Every update: the person is seen now, and we learn their language.
  // /start also carries the deep-link source (only the first one is kept).
  pm.use(async (ctx, next) => {
    const startPayload = /^\/start(?:@\w+)?\s+(\S+)/.exec(ctx.message?.text ?? "")?.[1];
    const { lang } = await touchUser(db, {
      chat_id: ctx.chat.id,
      username: ctx.from?.username,
      first_name: ctx.from?.first_name,
      language_code: ctx.from?.language_code,
      source: parseSource(startPayload),
    });
    ctx.lang = lang;
    ctx.d = t(lang);
    await next();
  });

  const showMenu = (ctx: BotContext, text: string) =>
    ctx.reply(text, { reply_markup: menuKeyboard(ctx.lang), ...noPreview });

  const soon = (ctx: BotContext) => showMenu(ctx, fmt(ctx.d.menu.soon, { url: SITE_URL }));

  const switchTo = async (ctx: BotContext & { chat: { id: number } }, lang: Lang) => {
    await setLang(db, ctx.chat.id, lang);
    await logEvent(db, ctx.chat.id, "lang", { lang });
    ctx.lang = lang;
    ctx.d = t(lang);
  };

  pm.command("start", async (ctx) => {
    await logEvent(db, ctx.chat.id, "start", { source: parseSource(ctx.match || undefined) });
    await ctx.reply(ctx.d.start.greeting, { reply_markup: langKeyboard(ctx.lang) });
  });

  pm.command("limba", (ctx) => ctx.reply(ctx.d.start.greeting, { reply_markup: langKeyboard(ctx.lang) }));

  pm.command(["ajutor", "help"], (ctx) => showMenu(ctx, fmt(ctx.d.help, { url: SITE_URL })));

  // The price check: a 999.md ad link -> the verdict card.
  const checkAd = async (ctx: BotContext & { chat: { id: number } }, idExtern: string) => {
    const card = await findCard(db, idExtern);
    if (!card) {
      // Phase 4 checks ads we don't have yet live; until then, they come with the next night's scrape.
      await logEvent(db, ctx.chat.id, "check", { in_db: false, verdict: null, warnings: [] });
      return showMenu(ctx, ctx.d.check.notInDb);
    }
    const similar = await cheaperSimilar(db, card);
    const signals = signalsOf(card);
    await logEvent(db, ctx.chat.id, "check", { in_db: true, verdict: card.verdict, warnings: signals });
    if (signals.length) await logEvent(db, ctx.chat.id, "warning_shown", { signals });
    const photo = coverPhoto(card);
    await ctx.reply(cardText(card, similar, ctx.d, ctx.lang), {
      parse_mode: "HTML",
      reply_markup: cardButtons(card, ctx.d, ctx.lang),
      // The cover photo as a large preview above the text: one message, any length.
      link_preview_options: photo
        ? { url: photo, prefer_large_media: true, show_above_text: true }
        : { is_disabled: true },
    });
  };

  /** A message that is (or contains) a link: the card, or "I don't know this link". */
  const onLink = async (ctx: BotContext & { chat: { id: number } }, text: string) => {
    const id = adIdFromText(text);
    if (id) return checkAd(ctx, id);
    return showMenu(ctx, ctx.d.check.badLink);
  };

  pm.command("verifica", (ctx) => (ctx.match ? onLink(ctx, ctx.match) : showMenu(ctx, ctx.d.check.askLink)));

  // Placeholders until their phases ship (5: search, 6: watched, 8: budget).
  pm.command(["cauta", "buget", "urmarite"], soon);

  pm.command("stats", async (ctx) => {
    if (!isAdmin(ctx.chat.id)) return showMenu(ctx, ctx.d.menu.hint);
    await ctx.reply(statsText(await ownerStats(db), ctx.d), { parse_mode: "HTML" });
  });

  // Language picked: the greeting turns into that language, then the menu appears.
  pm.callbackQuery(/^l:(ro|ru)$/, async (ctx) => {
    const lang = ctx.match[1];
    if (!isLang(lang)) return;
    await switchTo(ctx, lang);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(ctx.d.start.greeting, { reply_markup: langKeyboard(lang) }).catch(() => {
      // "message is not modified" when the same language is pressed again.
    });
    await showMenu(ctx, ctx.d.start.langPicked);
  });

  pm.on("message:text", async (ctx) => {
    const text = ctx.message.text;
    if (adIdFromText(text) || looksLikeLink(text)) return onLink(ctx, text);
    const action = menuAction(text);
    if (action === "switchLang") {
      await switchTo(ctx, ctx.lang === "ro" ? "ru" : "ro");
      return showMenu(ctx, ctx.d.start.langPicked);
    }
    if (action === "check") return showMenu(ctx, ctx.d.check.askLink);
    if (action) return soon(ctx);
    return showMenu(ctx, ctx.d.menu.hint);
  });

  // Buttons from the old (v1) bot, or anything else unknown.
  bot.on("callback_query:data", (ctx) => ctx.answerCallbackQuery({ text: ctx.d.oldButton }));

  pm.on("message", (ctx) => showMenu(ctx, ctx.d.menu.hint));

  return bot;
}
