// The RentRadar Telegram bot: commands and buttons. Used by both the local
// poller (poll.ts) and the webhook route on the API (webhook.ts).
import { Bot, InlineKeyboard } from "grammy";
import type { Pool } from "pg";
import { describeAlert, num, SITE_URL } from "./format.js";
import {
  MAX_PRICES,
  OFFERS,
  parseMenu,
  ROOMS,
  toAlertRow,
  ZONES,
  type OfferCode,
  type ZoneCode,
} from "./menu.js";
import {
  addAlert,
  deleteAlert,
  ALERT_MIN_DISCOUNT,
  FREE_SAVED_ALERTS,
  getUser,
  listAlerts,
  matchesNow,
  PAID_SAVED_ALERTS,
  recordSent,
  setPaused,
  upsertUser,
} from "./repo.js";
import { sendListing } from "./send.js";

/** How many current deals to show right after an alert is saved. */
const PREVIEW = 3;

export const COMMANDS = [
  { command: "alerta", description: "Creează o alertă nouă" },
  { command: "alertele_mele", description: "Vezi și șterge alertele" },
  { command: "stop", description: "Oprește alertele" },
  { command: "start", description: "Pornește din nou alertele" },
  { command: "ajutor", description: "Cum funcționează" },
];

/** Shown in an empty chat, before the person presses Start (max 512 chars). */
export const DESCRIPTION =
  `Îți trimit apartamentele din Chișinău care sunt cu cel puțin ${ALERT_MIN_DISCOUNT}% mai ieftine decât anunțurile asemănătoare de pe 999.md.\n\n` +
  "Alegi tipul (cumpărare sau chirie), zona, numărul de camere și prețul maxim. " +
  "În fiecare dimineață îți scriu ce a apărut nou sau s-a ieftinit.\n\n" +
  "Apasă Start ca să creezi prima alertă.";

/** On the bot's profile and in shared links (max 120 chars). */
export const SHORT_DESCRIPTION = "Apartamente sub prețul pieței în Chișinău. Alerte în fiecare dimineață, de pe 999.md.";

const HELP =
  `Îți trimit apartamentele din Chișinău care sunt cel puțin cu ${ALERT_MIN_DISCOUNT}% mai ieftine decât anunțurile asemănătoare ` +
  "(aceeași zonă, același număr de camere, suprafață apropiată).\n\n" +
  "Prețurile mult prea mici, care sunt de obicei greșeli, le las deoparte.\n\n" +
  "/alerta – creează o alertă\n/alertele_mele – vezi și șterge alertele\n/stop – oprește alertele\n\n" +
  `Toate ofertele: ${SITE_URL}/oferte`;

// ── Menu keyboards ────────────────────────────────────────────────────────

const cancelRow = (kb: InlineKeyboard) => kb.row().text("Renunță", "x");

function offerKeyboard() {
  const kb = new InlineKeyboard();
  for (const [code, o] of Object.entries(OFFERS)) kb.text(o.label, `w:${code}`);
  return cancelRow(kb);
}

function zoneKeyboard(offer: OfferCode) {
  const kb = new InlineKeyboard();
  Object.entries(ZONES).forEach(([code, z], i) => {
    kb.text(z.label, `w:${offer}:${code}`);
    if (i % 2 === 1) kb.row();
  });
  return cancelRow(kb);
}

function roomsKeyboard(offer: OfferCode, zone: ZoneCode) {
  const kb = new InlineKeyboard();
  for (const r of ROOMS) {
    if (r === 0) kb.row();
    kb.text(r === 0 ? "Oricâte" : r === 4 ? "4+" : String(r), `w:${offer}:${zone}:${r}`);
  }
  return cancelRow(kb);
}

function priceKeyboard(offer: OfferCode, zone: ZoneCode, rooms: number) {
  const kb = new InlineKeyboard();
  const unit = offer === "r" ? " €/lună" : " €";
  MAX_PRICES[offer].forEach((p, i) => {
    kb.text(p === 0 ? "Orice preț" : `până la ${num(p)}${unit}`, `w:${offer}:${zone}:${rooms}:${p}`);
    if (i % 2 === 1) kb.row();
  });
  return cancelRow(kb);
}

// ── Bot ───────────────────────────────────────────────────────────────────

export function createBot(db: Pool, token: string): Bot {
  const bot = new Bot(token);

  // Errors are logged here instead of being thrown. With a webhook, a thrown
  // error would make the route answer 500 and Telegram would resend the same
  // update again and again. (bot.catch only works with polling.)
  bot.use(async (ctx, next) => {
    try {
      await next();
    } catch (err: any) {
      console.error(`Telegram update ${ctx.update.update_id} failed:`, err?.message ?? err);
      try {
        if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: "Ceva n-a mers, încearcă din nou." });
        else if (ctx.chat) await ctx.reply("Ceva n-a mers, încearcă din nou.");
      } catch {
        // Nothing more we can do.
      }
    }
  });

  // Alerts are personal: the bot only talks in private chats.
  const pm = bot.chatType("private");

  pm.command("start", async (ctx) => {
    await upsertUser(db, { chat_id: ctx.chat.id, username: ctx.from.username, first_name: ctx.from.first_name });
    const alerts = await listAlerts(db, ctx.chat.id);
    const kb = new InlineKeyboard().text("Creează o alertă", "w");
    await ctx.reply(
      alerts.length
        ? `Alertele sunt pornite. Ai ${alerts.length === 1 ? "o alertă" : `${alerts.length} alerte`}, vezi /alertele_mele.`
        : "Salut! Îți trimit apartamentele din Chișinău care sunt sub prețul pieței. Verific anunțurile noi de pe 999.md în fiecare noapte și îți scriu dimineața.\n\n" +
            "Spune-mi ce cauți și te anunț.",
      { reply_markup: alerts.length ? undefined : kb },
    );
  });

  pm.command(["ajutor", "help"], (ctx) => ctx.reply(HELP, { link_preview_options: { is_disabled: true } }));

  pm.command("alerta", async (ctx) => {
    await ctx.reply("Ce cauți?", { reply_markup: offerKeyboard() });
  });

  pm.command("stop", async (ctx) => {
    await setPaused(db, ctx.chat.id, true);
    await ctx.reply("Am oprit alertele. Alertele salvate rămân, le pornești din nou cu /start.");
  });

  pm.command("alertele_mele", async (ctx) => {
    const { text, kb } = await alertList(db, ctx.chat.id);
    await ctx.reply(text, { reply_markup: kb });
  });

  pm.callbackQuery("x", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.editMessageText("Am renunțat. Poți începe din nou cu /alerta.");
  });

  // The "new alert" menu: every press edits the same message to the next step.
  pm.callbackQuery(/^w(:|$)/, async (ctx) => {
    const m = parseMenu(ctx.callbackQuery.data);
    if (!m) {
      await ctx.answerCallbackQuery({ text: "Meniul a expirat. Începe din nou cu /alerta." });
      return;
    }
    if (m.step !== "done") {
      await ctx.answerCallbackQuery();
      if (m.step === "offer") await ctx.editMessageText("Ce cauți?", { reply_markup: offerKeyboard() });
      if (m.step === "zone") await ctx.editMessageText("În ce zonă?", { reply_markup: zoneKeyboard(m.offer) });
      if (m.step === "rooms") await ctx.editMessageText("Câte camere?", { reply_markup: roomsKeyboard(m.offer, m.zone) });
      if (m.step === "price")
        await ctx.editMessageText("Până la ce preț?", { reply_markup: priceKeyboard(m.offer, m.zone, m.rooms) });
      return;
    }

    // Last step: save the alert.
    const chatId = ctx.chat.id;
    await upsertUser(db, { chat_id: chatId, username: ctx.from.username, first_name: ctx.from.first_name });
    const user = await getUser(db, chatId);
    const existing = await listAlerts(db, chatId);
    const cap = user?.paid ? PAID_SAVED_ALERTS : FREE_SAVED_ALERTS;
    if (existing.length >= cap) {
      await ctx.answerCallbackQuery();
      await ctx.editMessageText(
        user?.paid
          ? `Poți avea cel mult ${cap} alerte. Șterge una din /alertele_mele.`
          : `În varianta gratuită poți avea ${cap === 1 ? "o singură alertă" : `${cap} alerte`}. ` +
              "Șterge-o pe cea veche din /alertele_mele și creează-o pe cea nouă.",
      );
      return;
    }

    const row = toAlertRow(m.choice);
    const alertId = await addAlert(db, chatId, row);
    await ctx.answerCallbackQuery({ text: "Alertă salvată" });
    await ctx.editMessageText(`Alertă salvată:\n${describeAlert(row)}\n\nTe anunț când apare ceva nou.`);

    // Show what already matches, so the person sees right away what they'll get.
    const now = await matchesNow(db, alertId, PREVIEW);
    if (!now.total) {
      await ctx.reply("Momentan nu e nicio ofertă sub piață pentru căutarea asta. Te anunț când apare.");
      return;
    }
    await ctx.reply(
      now.total > PREVIEW
        ? `Acum sunt ${now.total} oferte sub piață care se potrivesc. Iată cele mai bune ${PREVIEW}:`
        : `Acum ${now.total === 1 ? "e o ofertă" : `sunt ${now.total} oferte`} sub piață care se potrivește:`,
    );
    for (const l of now.listings) {
      await sendListing(ctx.api, chatId, l);
      // Shown, so not sent again; a preview doesn't use up the free alerts.
      await recordSent(db, chatId, l, false);
    }
    if (now.total > PREVIEW) {
      await ctx.reply(`Restul le vezi pe ${SITE_URL}/oferte`, { link_preview_options: { is_disabled: true } });
    }
  });

  // Delete one alert from the /alertele_mele list.
  pm.callbackQuery(/^d:(\d+)$/, async (ctx) => {
    const deleted = await deleteAlert(db, ctx.chat.id, Number(ctx.match[1]));
    await ctx.answerCallbackQuery({ text: deleted ? "Alertă ștearsă" : "Alerta nu mai există" });
    const { text, kb } = await alertList(db, ctx.chat.id);
    await ctx.editMessageText(text, { reply_markup: kb });
  });

  // Buttons from an old version of the bot, or anything else unknown.
  bot.on("callback_query:data", (ctx) => ctx.answerCallbackQuery({ text: "Butonul ăsta nu mai e activ." }));

  pm.on("message", (ctx) =>
    ctx.reply("Nu știu ce să fac cu asta. Încearcă /alerta sau /ajutor."),
  );

  return bot;
}

async function alertList(db: Pool, chatId: number) {
  const alerts = await listAlerts(db, chatId);
  const kb = new InlineKeyboard();
  if (!alerts.length) {
    kb.text("Creează o alertă", "w");
    return { text: "Nu ai nicio alertă.", kb };
  }
  const lines = alerts.map((a, i) => `${i + 1}. ${describeAlert(a)}`);
  alerts.forEach((a, i) => kb.text(`Șterge ${i + 1}`, `d:${a.id}`).row());
  return { text: `Alertele tale:\n\n${lines.join("\n")}`, kb };
}

