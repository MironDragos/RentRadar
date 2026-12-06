// The RentRadar Telegram bot (v2): handlers only. Used by both the local poller
// (poll.ts) and the webhook route on the API (webhook.ts).
// See docs/superpowers/specs/2026-12-05-telegram-bot-v2-design.md.
import { Bot, InlineKeyboard, type BotConfig, type Context } from "grammy";
import type { Pool } from "pg";
import { cardText, cheaperSimilar, findCard } from "./card.js";
import { coverPhoto, SITE_URL } from "./format.js";
import { fmt, isLang, t, type Dict, type Lang } from "./i18n/index.js";
import { langKeyboard, menuAction, menuKeyboard } from "./keyboards.js";
import { adIdFromText, looksLikeLink } from "./link.js";
import { signalsOf } from "./signals.js";
import { liveEstimate, type Scrape } from "./estimate.js";
import type { CardRow } from "./card.js";
import { findCardById } from "./card.js";
import { offerAllowed, offerRange, offerText } from "./offer.js";
import {
  AMOUNT_RANGE, budgetPrices, budgetResult, budgetRooms, budgetSectors, budgetServices, decodeBudget, parseAmount,
  sectorSearch, type BudgetState,
} from "./budget.js";
import { addWatch, cardButtonsWithWatch, isWatched, listWatches, removeWatch, watchesScreen } from "./watch.js";
import {
  countDeals, decodeSearch, findDeals, fresh, priceScreen, resultsScreen, roomsScreen, searchCard, servicePicker, zonesScreen,
} from "./search.js";
import { searchFromText } from "./intent.js";
import { timeBot, timedPool, timeUpdate } from "./timing.js";
import { parseSource } from "./source.js";
import { isAdmin, ownerStats, statsText } from "./stats.js";
import { lastBudgetAsk, liveChecksLastHour, logEvent, setLang, touchUser } from "./users.js";

/** Every handler knows the person's language and its dictionary. */
export type BotContext = Context & { lang: Lang; d: Dict };

const noPreview = { link_preview_options: { is_disabled: true } } as const;

/**
 * Live reads of ads we don't have, per person per hour. Each one is a request
 * from our server to 999.md; too many and it slows us down for everyone.
 */
export const LIVE_CHECKS_PER_HOUR = 20;

export type BotOptions = {
  /** Reads an ad live from 999.md (tests pass a fake). */
  scrape?: Scrape;
};

/**
 * The bot's own account from TELEGRAM_BOT_INFO (the JSON getMe returns, printed
 * by `npm run bot:webhook`). With it, a cold start on Vercel skips the getMe call.
 */
export function botInfoFromEnv(): BotConfig<Context>["botInfo"] {
  const raw = process.env.TELEGRAM_BOT_INFO;
  if (!raw) return undefined;
  try {
    const info = JSON.parse(raw);
    if (info && typeof info.id === "number" && typeof info.username === "string") return info;
  } catch {
    // Not JSON: ask Telegram, as without the variable.
  }
  console.warn("TELEGRAM_BOT_INFO is not valid getMe JSON: asking Telegram instead.");
  return undefined;
}

export function createBot(pool: Pool, token: string, opts: BotOptions = {}): Bot<BotContext> {
  // BOT_TIMING=1: log each query, API call and update with its duration.
  const db = timedPool(pool);
  const botInfo = botInfoFromEnv();
  const bot = new Bot<BotContext>(token, botInfo ? { botInfo } : {});
  timeBot(bot);
  bot.use((ctx, next) => timeUpdate(ctx.update.update_id, next));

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

  const switchTo = async (ctx: BotContext & { chat: { id: number } }, lang: Lang) => {
    await setLang(db, ctx.chat.id, lang);
    await logEvent(db, ctx.chat.id, "lang", { lang });
    ctx.lang = lang;
    ctx.d = t(lang);
  };

  const langPicker = (ctx: BotContext) => ctx.reply(ctx.d.start.pickLang, { reply_markup: langKeyboard(ctx.lang) });

  // The greeting comes with the menu at once; the language (already guessed from
  // Telegram) can be changed in a short second message.
  pm.command("start", async (ctx) => {
    await logEvent(db, ctx.chat.id, "start", { source: parseSource(ctx.match || undefined) });
    await showMenu(ctx, ctx.d.start.greeting);
    await langPicker(ctx);
  });

  pm.command("limba", (ctx) => langPicker(ctx));

  pm.command(["ajutor", "help"], (ctx) => showMenu(ctx, fmt(ctx.d.help, { url: SITE_URL })));

  // The price check: a 999.md ad link -> the verdict card.
  /** The card as message options: HTML, buttons, cover photo as a large preview above the text. */
  const cardMessage = (ctx: BotContext, card: CardRow, similar: CardRow[], watched = false) => {
    const photo = coverPhoto(card);
    return {
      text: cardText(card, similar, ctx.d, ctx.lang),
      opts: {
        parse_mode: "HTML" as const,
        reply_markup: cardButtonsWithWatch(card, ctx.d, ctx.lang, watched),
        link_preview_options: photo
          ? { url: photo, prefer_large_media: true, show_above_text: true }
          : { is_disabled: true },
      },
    };
  };

  const logCheck = async (chatId: number, card: CardRow, inDb: boolean) => {
    const signals = signalsOf(card);
    await logEvent(db, chatId, "check", { in_db: inDb, verdict: card.verdict, warnings: signals });
    if (signals.length) await logEvent(db, chatId, "warning_shown", { signals });
  };

  // The price check: a 999.md ad link -> the verdict card.
  const checkAd = async (ctx: BotContext & { chat: { id: number } }, idExtern: string) => {
    const card = await findCard(db, idExtern);
    if (card) {
      await logCheck(ctx.chat.id, card, true);
      const m = cardMessage(ctx, card, await cheaperSimilar(db, card), await isWatched(db, ctx.chat.id, card.id));
      await ctx.reply(m.text, m.opts);
      return;
    }
    // Not in our database: read it live (a second or two), answering "Verific…" first.
    if (!isAdmin(ctx.chat.id) && await liveChecksLastHour(db, ctx.chat.id) >= LIVE_CHECKS_PER_HOUR) {
      return showMenu(ctx, ctx.d.check.tooMany);
    }
    const wait = await ctx.reply(ctx.d.check.checking);
    const res = await liveEstimate(db, idExtern, opts.scrape);
    if (res.kind !== "card") {
      await logEvent(db, ctx.chat.id, "check", { in_db: false, outcome: res.kind, verdict: null, warnings: [] });
      await ctx.api.editMessageText(ctx.chat.id, wait.message_id, ctx.d.check[res.kind]);
      return;
    }
    await logCheck(ctx.chat.id, res.card, false);
    const m = cardMessage(ctx, res.card, []);
    await ctx.api.editMessageText(ctx.chat.id, wait.message_id, m.text, m.opts);
  };

  /** A message that is (or contains) a link: the card, or "I don't know this link". */
  const onLink = async (ctx: BotContext & { chat: { id: number } }, text: string) => {
    const id = adIdFromText(text);
    if (id) return checkAd(ctx, id);
    return showMenu(ctx, ctx.d.check.badLink);
  };

  /** "Send me the link", with an example card for people who don't have one yet. */
  const askLink = (ctx: BotContext) =>
    ctx.reply(ctx.d.check.askLink, { reply_markup: new InlineKeyboard().text(ctx.d.check.example, "ex"), ...noPreview });

  pm.command("verifica", (ctx) => (ctx.match ? onLink(ctx, ctx.match) : askLink(ctx)));

  // The example: today's best monthly rent, as a real card.
  pm.callbackQuery("ex", async (ctx) => {
    const top = (await findDeals(db, fresh("r"))).rows.find((r) => !r.flagged);
    const card = top && await findCardById(db, top.id);
    if (!card) return ctx.answerCallbackQuery({ text: ctx.d.search.none });
    await ctx.answerCallbackQuery();
    await logEvent(db, ctx.chat.id, "example", { id: card.id });
    const m = cardMessage(ctx, card, await cheaperSimilar(db, card), await isWatched(db, ctx.chat.id, card.id));
    await ctx.reply(`<i>${ctx.d.check.exampleNote}</i>\n\n${m.text}`, m.opts);
  });

  // ── Caută acum ──
  const startSearch = (ctx: BotContext) => {
    const p = servicePicker(ctx.d);
    return ctx.reply(p.text, { reply_markup: p.kb });
  };
  pm.command("cauta", startSearch);

  /** Edits the search message; "message is not modified" (same button twice) is fine. */
  const editScreen = (ctx: BotContext, screen: { text: string; kb: InlineKeyboard }) =>
    ctx.editMessageText(screen.text, { parse_mode: "HTML", reply_markup: screen.kb, ...noPreview }).catch((err) => {
      if (!String(err?.description ?? err).includes("message is not modified")) throw err;
    });

  pm.callbackQuery("c:s", async (ctx) => {
    await ctx.answerCallbackQuery();
    await editScreen(ctx, servicePicker(ctx.d));
  });

  pm.callbackQuery(/^c:/, async (ctx) => {
    const q = decodeSearch(ctx.callbackQuery.data);
    if (!q) return ctx.answerCallbackQuery({ text: ctx.d.oldButton });
    await ctx.answerCallbackQuery();
    const { view, state } = q;
    if (view === "z") return editScreen(ctx, zonesScreen(state, ctx.d));
    if (view === "r") return editScreen(ctx, roomsScreen(state, ctx.d));
    if (view === "p") return editScreen(ctx, priceScreen(state, ctx.d));
    if (view === "k") return editScreen(ctx, searchCard(state, await countDeals(db, state), ctx.d, ctx.lang));
    const res = await findDeals(db, state);
    await logEvent(db, ctx.chat.id, "search", {
      svc: state.svc, zones: state.zones, rooms: state.rooms, price: state.price, page: state.page, results: res.total,
    });
    return editScreen(ctx, resultsScreen(state, res, ctx.d, ctx.lang));
  });

  // A number in the results: that listing's card, as a new message.
  pm.callbackQuery(/^o:(\d{1,9})$/, async (ctx) => {
    const card = await findCardById(db, Number(ctx.match[1]));
    if (!card) return ctx.answerCallbackQuery({ text: ctx.d.card.inactive });
    await ctx.answerCallbackQuery();
    await logEvent(db, ctx.chat.id, "open_listing", { id: card.id });
    const m = cardMessage(ctx, card, await cheaperSimilar(db, card), await isWatched(db, ctx.chat.id, card.id));
    await ctx.reply(m.text, m.opts);
  });

  // ── Cât să oferi? ──
  pm.callbackQuery(/^n:(\d{1,9})$/, async (ctx) => {
    const card = await findCardById(db, Number(ctx.match[1]));
    const text = card && offerAllowed(card) ? offerText(card, ctx.d, ctx.lang) : null;
    if (!card || !text) return ctx.answerCallbackQuery({ text: ctx.d.card.inactive });
    await ctx.answerCallbackQuery();
    const range = offerRange(card)!;
    await logEvent(db, ctx.chat.id, "offer", { id: card.id, verdict: card.verdict, low: range.low, high: range.high });
    await ctx.reply(text, { parse_mode: "HTML", ...noPreview });
  });

  // ── Urmărește ──
  const showWatches = async (ctx: BotContext & { chat: { id: number } }, edit = false) => {
    const s = watchesScreen(await listWatches(db, ctx.chat.id), ctx.d, ctx.lang);
    const opts = { parse_mode: "HTML" as const, reply_markup: s.kb, ...noPreview };
    return edit ? ctx.editMessageText(s.text, opts) : ctx.reply(s.text, opts);
  };
  pm.command("urmarite", (ctx) => showWatches(ctx));

  pm.callbackQuery(/^f:([+-]):(\d{1,9})$/, async (ctx) => {
    const card = await findCardById(db, Number(ctx.match[2]));
    if (!card) return ctx.answerCallbackQuery({ text: ctx.d.card.inactive });
    let watched: boolean;
    if (ctx.match[1] === "+") {
      const res = await addWatch(db, ctx.chat.id, card);
      if (res === "limit") return ctx.answerCallbackQuery({ text: ctx.d.watch.limit, show_alert: true });
      if (res === "added") await logEvent(db, ctx.chat.id, "watch_add", { id: card.id });
      await ctx.answerCallbackQuery({ text: ctx.d.watch.addedToast });
      watched = true;
    } else {
      await removeWatch(db, ctx.chat.id, card.id);
      await logEvent(db, ctx.chat.id, "watch_remove", { id: card.id });
      await ctx.answerCallbackQuery({ text: ctx.d.watch.removedToast });
      watched = false;
    }
    await ctx.editMessageReplyMarkup({ reply_markup: cardButtonsWithWatch(card, ctx.d, ctx.lang, watched) }).catch(() => {
      // "message is not modified": pressed twice.
    });
  });

  pm.callbackQuery(/^f:x:(\d{1,9})$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    await removeWatch(db, ctx.chat.id, id);
    await logEvent(db, ctx.chat.id, "watch_remove", { id });
    await ctx.answerCallbackQuery({ text: ctx.d.watch.removedToast });
    await showWatches(ctx, true).catch(() => {});
  });

  // ── Bugetul meu ──
  const startBudget = (ctx: BotContext) => {
    const p = budgetServices(ctx.d);
    return ctx.reply(p.text, { reply_markup: p.kb });
  };
  pm.command("buget", startBudget);

  pm.callbackQuery(/^b:/, async (ctx) => {
    const q = decodeBudget(ctx.callbackQuery.data);
    if (!q) return ctx.answerCallbackQuery({ text: ctx.d.oldButton });
    await ctx.answerCallbackQuery();
    if (q.step === "s") return editScreen(ctx, budgetServices(ctx.d));
    if (q.step === "r") return editScreen(ctx, budgetRooms(q.svc, ctx.d));
    if (q.step === "p") {
      await logEvent(db, ctx.chat.id, "budget_ask", { svc: q.svc, rooms: q.rooms });
      return editScreen(ctx, budgetPrices(q.svc, q.rooms, ctx.d));
    }
    if (q.step === "x") {
      const sectors = await budgetSectors(db, q.state);
      await logEvent(db, ctx.chat.id, "budget", { ...q.state, sectors: sectors.slice(0, 7).map((x) => x.zone) });
      return editScreen(ctx, budgetResult(q.state, sectors, ctx.d, ctx.lang));
    }
    // A sector: its good-price listings, as a new message (the overview stays above).
    const search = sectorSearch(q.state, q.zone);
    await logEvent(db, ctx.chat.id, "budget_open_zone", { ...q.state, zone: q.zone });
    const res = await findDeals(db, search);
    await logEvent(db, ctx.chat.id, "search", {
      svc: search.svc, zones: search.zones, rooms: search.rooms, price: search.price, page: 0, results: res.total,
    });
    const screen = resultsScreen(search, res, ctx.d, ctx.lang);
    await ctx.reply(screen.text, { parse_mode: "HTML", reply_markup: screen.kb, ...noPreview });
  });

  pm.command("stats", async (ctx) => {
    if (!isAdmin(ctx.chat.id)) return showMenu(ctx, ctx.d.menu.hint);
    await ctx.reply(statsText(await ownerStats(db), ctx.d), { parse_mode: "HTML" });
  });

  // Language picked: the picker turns into that language, then the menu in it appears.
  pm.callbackQuery(/^l:(ro|ru)$/, async (ctx) => {
    const lang = ctx.match[1];
    if (!isLang(lang)) return;
    await switchTo(ctx, lang);
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(ctx.d.start.pickLang, { reply_markup: langKeyboard(lang) }).catch(() => {
      // "message is not modified" when the same language is pressed again.
    });
    await showMenu(ctx, ctx.d.start.langPicked);
  });

  /** A number typed right after the budget question: that budget's sectors, as a new message. */
  const typedBudget = async (ctx: BotContext & { chat: { id: number } }, amount: number) => {
    const ask = await lastBudgetAsk(db, ctx.chat.id);
    if (!ask || !["r", "s", "h", "d"].includes(ask.svc)) return false;
    const svc = ask.svc as BudgetState["svc"];
    const [min, max] = AMOUNT_RANGE[svc];
    if (amount < min || amount > max) {
      await ctx.reply(ctx.d.budget.badAmount);
      return true;
    }
    const state: BudgetState = { svc, rooms: svc === "h" ? 0 : ask.rooms, budget: 0, amount };
    const sectors = await budgetSectors(db, state);
    await logEvent(db, ctx.chat.id, "budget", { ...state, sectors: sectors.slice(0, 7).map((x) => x.zone) });
    const screen = budgetResult(state, sectors, ctx.d, ctx.lang);
    await ctx.reply(screen.text, { parse_mode: "HTML", reply_markup: screen.kb, ...noPreview });
    return true;
  };

  pm.on("message:text", async (ctx) => {
    const text = ctx.message.text;
    if (adIdFromText(text) || looksLikeLink(text)) return onLink(ctx, text);
    const amount = parseAmount(text);
    if (amount !== null && await typedBudget(ctx, amount)) return;
    const action = menuAction(text);
    if (action === "switchLang") {
      await switchTo(ctx, ctx.lang === "ro" ? "ru" : "ro");
      return showMenu(ctx, ctx.d.start.langPicked);
    }
    if (action === "check") return askLink(ctx);
    if (action === "search") return startSearch(ctx);
    if (action === "watched") return showWatches(ctx);
    if (action === "budget") return startBudget(ctx);
    // "2 camere Botanica 400": the search card with those filters, one tap from the offers.
    const typed = searchFromText(text);
    if (typed) {
      await logEvent(db, ctx.chat.id, "text_search", { svc: typed.svc, zones: typed.zones, rooms: typed.rooms, amount: typed.amount ?? null });
      const card = searchCard(typed, await countDeals(db, typed), ctx.d, ctx.lang);
      return ctx.reply(card.text, { parse_mode: "HTML", reply_markup: card.kb, ...noPreview });
    }
    return showMenu(ctx, ctx.d.menu.hint);
  });

  // Buttons from the old (v1) bot, or anything else unknown.
  bot.on("callback_query:data", (ctx) => ctx.answerCallbackQuery({ text: ctx.d.oldButton }));

  pm.on("message", (ctx) => showMenu(ctx, ctx.d.menu.hint));

  return bot;
}
