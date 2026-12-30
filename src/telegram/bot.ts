// The RentRadar Telegram bot (v2): handlers only. Used by both the local poller
// (poll.ts) and the webhook route on the API (webhook.ts).
// See docs/superpowers/specs/2026-12-05-telegram-bot-v2-design.md.
import { Bot, InlineKeyboard, type BotConfig, type Context } from "grammy";
import type { Pool } from "pg";
import { cardText, cheaperSimilar, findCard } from "./card.js";
import { FB_PAGE_URL } from "../config/facebook.js";
import { coverPhoto, esc, SITE_URL } from "./format.js";
import { fmt, isLang, t, type Dict, type Lang } from "./i18n/index.js";
import { langKeyboard, menuAction, menuKeyboard } from "./keyboards.js";
import { adIdFromText, looksLikeLink } from "./link.js";
import { signalsOf } from "./signals.js";
import { liveEstimate, type Scrape } from "./estimate.js";
import type { CardRow } from "./card.js";
import { findCardById } from "./card.js";
import { offerAllowed, offerMessage, offerRange, offerText } from "./offer.js";
import {
  AMOUNT_RANGE, BUDGET_EXAMPLE, budgetPrices, budgetResult, budgetRooms, budgetSectors, budgetServices, decodeBudget, parseAmount,
  sectorSearch, type BudgetState,
} from "./budget.js";
import { addWatch, cardButtonsWithWatch, isWatched, listWatches, removeWatch, watchesScreen } from "./watch.js";
import {
  buildScreen, decodeSearch, findDeals, fresh, priceScreen, resultsScreen, roomsScreen, searchCard, searchLike, servicePicker, withSeed,
  zonesScreen, type SearchState,
} from "./search.js";
import { ownerIntent, readSearch } from "./intent.js";
import { nextLang } from "./lang.js";
import { timeBot, timedPool, timeUpdate } from "./timing.js";
import { parseSource } from "./source.js";
import { channelSubscribers, isAdmin, ownerStats, statsText } from "./stats.js";
import { channelHintToday, lastBudgetAsk, liveChecksLastHour, logEvent, setLang, setRoStreak, touchUser } from "./users.js";
import { channelHandle, chisinauDate } from "./channel.js";
import { verifyAd } from "../api/verify.js";
import { budgeted, type VerifyFn } from "../promo/pick.js";
import { logReplyQuery, NOTHING, queryLogRow, replyFor } from "../promo/reply.js";
import { adminChat } from "../promo/stats.js";

/** Every handler knows the person's language and its dictionary. */
export type BotContext = Context & {
  lang: Lang;
  d: Dict;
  /** This update created the person's row: whatever we answer is the first message they ever get. */
  isNew: boolean;
};

const noPreview = { link_preview_options: { is_disabled: true } } as const;

/**
 * Live reads of ads we don't have, per person per hour. Each one is a request
 * from our server to 999.md; too many and it slows us down for everyone.
 */
export const LIVE_CHECKS_PER_HOUR = 20;

export type BotOptions = {
  /** Reads an ad live from 999.md (tests pass a fake). */
  scrape?: Scrape;
  /** The live check behind /raspuns (tests pass a fake); default: verifyAd. */
  verifyAd?: VerifyFn;
};

/** The src variant of links made with /raspuns: fb-reply-<ddmm>-tel. */
export const RASPUNS_VARIANT = "tel";
/** The owner: ADMIN_CHAT_ID (as /stats) or TELEGRAM_ADMIN_CHAT_ID (the Facebook messages). */
const isOwner = (chatId: number) => isAdmin(chatId) || String(chatId) === adminChat();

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
    ctx.isNew = false;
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
    const user = await touchUser(db, {
      chat_id: ctx.chat.id,
      username: ctx.from?.username,
      first_name: ctx.from?.first_name,
      language_code: ctx.from?.language_code,
      source: parseSource(startPayload),
    });
    ctx.lang = user.lang;
    ctx.d = t(user.lang);
    ctx.isNew = user.isNew;
    // Typed text (not a command or a link): answer in the language it is written in,
    // unless the person chose a language. The switch is said once, with the new menu.
    const text = ctx.message?.text;
    if (text && !text.startsWith("/") && !looksLikeLink(text) && !adIdFromText(text) && !menuAction(text)) {
      const n = nextLang({ lang: user.lang, chosen: user.langChosen, roStreak: user.roStreak }, text);
      if (n.switchTo) {
        await setLang(db, ctx.chat.id, n.switchTo, false);
        await logEvent(db, ctx.chat.id, "lang", { lang: n.switchTo, auto: true });
        ctx.lang = n.switchTo;
        ctx.d = t(n.switchTo);
        await showMenu(ctx, ctx.d.start.autoSwitched);
      } else if (n.roStreak !== user.roStreak) {
        await setRoStreak(db, ctx.chat.id, n.roStreak);
      }
    }
    await next();
  });

  /**
   * The channel line under a card or a results screen: at most once a day per
   * person, never in the first message a person ever gets, only with a public channel.
   */
  const withChannelLine = async (ctx: BotContext & { chat: { id: number } }, text: string) => {
    const handle = channelHandle();
    if (!handle || ctx.isNew || await channelHintToday(db, ctx.chat.id)) return text;
    await logEvent(db, ctx.chat.id, "channel_hint");
    return `${text}\n\n${fmt(ctx.d.channelHint, { channel: handle })}`;
  };

  const showMenu = (ctx: BotContext, text: string) =>
    ctx.reply(text, { reply_markup: menuKeyboard(ctx.lang), ...noPreview });

  /** The person chose a language: from now on the bot doesn't switch by itself. */
  const switchTo = async (ctx: BotContext & { chat: { id: number } }, lang: Lang) => {
    await setLang(db, ctx.chat.id, lang, true);
    await logEvent(db, ctx.chat.id, "lang", { lang });
    ctx.lang = lang;
    ctx.d = t(lang);
  };

  /** The greeting or help text, then one line with our Facebook Page. */
  const withFacebook = (ctx: BotContext, text: string) => `${text}\n\n${fmt(ctx.d.start.facebook, { url: FB_PAGE_URL })}`;

  const langPicker = (ctx: BotContext) => ctx.reply(ctx.d.start.pickLang, { reply_markup: langKeyboard(ctx.lang) });

  // The greeting comes with the menu at once; the language (already guessed from
  // Telegram) can be changed in a short second message.
  pm.command("start", async (ctx) => {
    await logEvent(db, ctx.chat.id, "start", { source: parseSource(ctx.match || undefined) });
    await showMenu(ctx, withFacebook(ctx, fmt(ctx.d.start.greeting, { example: ctx.d.start.example })));
    await langPicker(ctx);
  });

  pm.command("limba", (ctx) => langPicker(ctx));

  pm.command(["ajutor", "help"], (ctx) =>
    showMenu(ctx, withFacebook(ctx, fmt(ctx.d.help, { url: SITE_URL, example: ctx.d.start.example }))));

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
      await ctx.reply(await withChannelLine(ctx, m.text), m.opts);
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
      // Gone: not a dead end, a new search is one tap away.
      const kb = res.kind === "gone" ? { reply_markup: new InlineKeyboard().text(ctx.d.check.searchNow, "s") } : {};
      await ctx.api.editMessageText(ctx.chat.id, wait.message_id, ctx.d.check[res.kind], kb);
      return;
    }
    await logCheck(ctx.chat.id, res.card, false);
    const m = cardMessage(ctx, res.card, []);
    await ctx.api.editMessageText(ctx.chat.id, wait.message_id, await withChannelLine(ctx, m.text), m.opts);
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
    await ctx.reply(await withChannelLine(ctx, `<i>${ctx.d.check.exampleNote}</i>\n\n${m.text}`), m.opts);
  });

  // ── Caută acum ──
  const startSearch = (ctx: BotContext) => {
    const p = servicePicker(ctx.d);
    return ctx.reply(p.text, { reply_markup: p.kb });
  };
  pm.command("cauta", startSearch);
  pm.callbackQuery("s", async (ctx) => {
    await ctx.answerCallbackQuery();
    await startSearch(ctx);
  });

  /** Search results as a new message (the message with the button stays). */
  const replyResults = async (ctx: BotContext & { chat: { id: number } }, search: SearchState) => {
    const state = withSeed(search);
    const res = await findDeals(db, state);
    await logEvent(db, ctx.chat.id, "search", {
      svc: state.svc, zones: state.zones, rooms: state.rooms, ...(state.build ? { build: state.build } : {}), price: state.price, page: 0, results: res.total,
    });
    const screen = resultsScreen(state, res, ctx.d, ctx.lang);
    const text = res.rows.length ? await withChannelLine(ctx, screen.text) : screen.text;
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: screen.kb, ...noPreview });
  };

  // "Asemănătoare" on an ad that is gone: offers with its service, sector and rooms.
  pm.callbackQuery(/^a:(\d{1,9})$/, async (ctx) => {
    const card = await findCardById(db, Number(ctx.match[1]));
    if (!card) return ctx.answerCallbackQuery({ text: ctx.d.oldButton });
    await ctx.answerCallbackQuery();
    const state = searchLike(card);
    await logEvent(db, ctx.chat.id, "similar_search", { id: card.id });
    await replyResults(ctx, state);
  });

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
    const { view } = q;
    const state = view === "l" ? withSeed(q.state) : q.state;
    if (view === "z") return editScreen(ctx, zonesScreen(state, ctx.d));
    if (view === "r") return editScreen(ctx, roomsScreen(state, ctx.d));
    if (view === "p") return editScreen(ctx, priceScreen(state, ctx.d));
    if (view === "b") return editScreen(ctx, buildScreen(state, ctx.d));
    if (view === "k") return editScreen(ctx, searchCard(state, ctx.d, ctx.lang));
    const res = await findDeals(db, state);
    await logEvent(db, ctx.chat.id, "search", {
      svc: state.svc, zones: state.zones, rooms: state.rooms, ...(state.build ? { build: state.build } : {}), price: state.price, page: state.page, results: res.total,
    });
    const screen = resultsScreen(state, res, ctx.d, ctx.lang);
    return editScreen(ctx, res.rows.length ? { ...screen, text: await withChannelLine(ctx, screen.text) } : screen);
  });

  // A number in the results: that listing's card, as a new message.
  pm.callbackQuery(/^o:(\d{1,9})$/, async (ctx) => {
    const card = await findCardById(db, Number(ctx.match[1]));
    if (!card) return ctx.answerCallbackQuery({ text: ctx.d.card.inactive });
    await ctx.answerCallbackQuery();
    await logEvent(db, ctx.chat.id, "open_listing", { id: card.id });
    const m = cardMessage(ctx, card, await cheaperSimilar(db, card), await isWatched(db, ctx.chat.id, card.id));
    await ctx.reply(await withChannelLine(ctx, m.text), m.opts);
  });

  // ── Cât să oferi? ──
  pm.callbackQuery(/^n:(\d{1,9})$/, async (ctx) => {
    const card = await findCardById(db, Number(ctx.match[1]));
    const text = card && offerAllowed(card) ? offerText(card, ctx.d, ctx.lang) : null;
    if (!card || !text) return ctx.answerCallbackQuery({ text: ctx.d.card.inactive });
    await ctx.answerCallbackQuery();
    const range = offerRange(card)!;
    await logEvent(db, ctx.chat.id, "offer", { id: card.id, verdict: card.verdict, low: range.low, high: range.high });
    const other = new InlineKeyboard().text(ctx.d.offer.otherLang, `m:${card.id}`);
    await ctx.reply(text, { parse_mode: "HTML", reply_markup: other, ...noPreview });
  });

  // The seller message in the other language (many sellers in Chișinău write in the other one).
  pm.callbackQuery(/^m:(\d{1,9})$/, async (ctx) => {
    const card = await findCardById(db, Number(ctx.match[1]));
    const otherLang: Lang = ctx.lang === "ro" ? "ru" : "ro";
    const msg = card && offerAllowed(card) ? offerMessage(card, t(otherLang), otherLang) : null;
    if (!msg) return ctx.answerCallbackQuery({ text: ctx.d.card.inactive });
    await ctx.answerCallbackQuery();
    await ctx.reply(`<code>${esc(msg)}</code>`, { parse_mode: "HTML", ...noPreview });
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
    // A sector: its best offers, as a new message (the overview stays above).
    await logEvent(db, ctx.chat.id, "budget_open_zone", { ...q.state, zone: q.zone });
    await replyResults(ctx, sectorSearch(q.state, q.zone));
  });

  pm.command("stats", async (ctx) => {
    if (!isAdmin(ctx.chat.id)) return showMenu(ctx, ctx.d.menu.hint);
    await ctx.reply(statsText(await ownerStats(db, await channelSubscribers(ctx.api)), ctx.d), { parse_mode: "HTML" });
  });

  // The owner only: a rental request copied from a Facebook group → the comment to paste
  // back, with 2-3 listings checked live and tracked links (npm run fb:reply, from the phone).
  // "/raspuns Botanica 2 camere 400", or /raspuns as a reply to a message holding the request.
  pm.command(["raspuns", "r"], async (ctx) => {
    if (!isOwner(ctx.chat.id)) return showMenu(ctx, ctx.d.menu.hint);
    const quoted = ctx.message?.reply_to_message;
    const text = (ctx.match || (quoted && ("text" in quoted ? quoted.text : quoted.caption)) || "").trim();
    if (!text) {
      await ctx.reply("Scrie cererea după comandă, de exemplu: /raspuns Botanica 2 camere 400. Sau răspunde cu /raspuns la mesajul cu cererea.");
      return;
    }
    try {
      const r = await replyFor(db, text, {
        day: chisinauDate(), verify: budgeted(opts.verifyAd ?? ((l) => verifyAd(l)), 40_000), variant: RASPUNS_VARIANT,
      });
      await logReplyQuery(db, queryLogRow(text, r, RASPUNS_VARIANT));
      // Plain text, no preview: long-press, copy, paste in the group.
      await ctx.reply(
        r.text === NOTHING
          ? r.search ? "Nimic verificat pentru cererea asta acum." : "Nu înțeleg cererea: scrie zona, camerele sau bugetul."
          : r.text,
        noPreview,
      );
    } catch (err: any) {
      await ctx.reply(`N-a mers: ${String(err?.message ?? err).slice(0, 200)}`);
    }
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
      await ctx.reply(fmt(ctx.d.budget.badAmount, { ex: BUDGET_EXAMPLE[svc] }));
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
    // An owner ("dau în chirie", "сдаю"): not a search. A fixed answer until owners get their own feature.
    if (ownerIntent(text)) {
      await logEvent(db, ctx.chat.id, "owner_intent", {});
      return showMenu(ctx, ctx.d.owner);
    }
    // "2 camere Botanica 400": the offers at once; with less ("2 camere Botanica") the search card.
    const typed = readSearch(text);
    if (typed) {
      const s = typed.state;
      await logEvent(db, ctx.chat.id, "text_search", {
        svc: s.svc, zones: s.zones, rooms: s.rooms, ...(s.build ? { build: s.build } : {}), amount: s.amount ?? null, direct: typed.full,
      });
      if (typed.full) return replyResults(ctx, s);
      const card = searchCard(s, ctx.d, ctx.lang);
      return ctx.reply(card.text, { parse_mode: "HTML", reply_markup: card.kb, ...noPreview });
    }
    return showMenu(ctx, ctx.d.menu.hint);
  });

  // Buttons from the old (v1) bot, or anything else unknown.
  bot.on("callback_query:data", (ctx) => ctx.answerCallbackQuery({ text: ctx.d.oldButton }));

  pm.on("message", (ctx) => showMenu(ctx, ctx.d.menu.hint));

  return bot;
}
