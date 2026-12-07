// Sets up how the channel and the bot look in Telegram: the channel's title,
// description, photo and pinned welcome post, and the bot's name, descriptions,
// commands, menu button and photo (botProfile.ts).
//   npm run channel:setup              (needs TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL_ID, DATABASE_URL)
//   npm run channel:setup -- --dry-run (says what it would do, changes nothing)
// Safe to run twice: titles and texts are compared with what Telegram has, the
// photos are set again only when the file changed, and the welcome post is
// edited in place (its message_id is in tg_channel_post).
import "dotenv/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Api, GrammyError, InputFile } from "grammy";
import type { Pool } from "pg";
import { channelId, chisinauDate, lastPost, savePost, type ChannelPostKind } from "./channel.js";
import { syncBotProfile } from "./botProfile.js";

/** 1024×1024, made by scripts/channelPhoto.ts from the logo; reads well cropped to a circle. */
export const PHOTO_PATH = join(import.meta.dirname, "../../frontend/public/brand/channel-photo.png");
/** The same picture as a JPG: the only format Telegram takes for a bot's photo. */
export const BOT_PHOTO_PATH = join(import.meta.dirname, "../../frontend/public/brand/bot-photo.jpg");

/** In Telegram search the title counts most: brand, then what it is, in both languages. */
export const CHANNEL_TITLE = "RentRadar | Chirii Chișinău | Аренда Кишинёв";

/** Max 255 characters. The words people search for, both languages, and the bot. */
export const CHANNEL_DESCRIPTION = [
  "Cele mai bune chirii din Chișinău, zilnic: apartamente și garsoniere mult sub prețul celor asemănătoare.",
  "Лучшая аренда в Кишинёве каждый день: квартиры и гостинки намного дешевле похожих.",
  "",
  "Verifică orice anunț / Проверь любое объявление: @RadarChirii_bot",
].join("\n");

/** The pinned welcome post (HTML): only the first line bold. */
export const WELCOME = [
  "<b>RentRadar Chișinău</b>",
  "În fiecare dimineață: cele mai bune chirii din oraș, mult sub prețul apartamentelor asemănătoare. Fiecare ofertă e verificată înainte să apară aici.",
  "Ai găsit un anunț? Verifică-l în @RadarChirii_bot: îți spune dacă prețul e bun.",
  "Nu plăti niciodată avans înainte să vezi apartamentul.",
  "",
  "Каждое утро: лучшие предложения аренды в Кишинёве, заметно дешевле похожих квартир. Каждое предложение проверяется перед публикацией.",
  "Нашёл объявление? Проверь его в @RadarChirii_bot: он скажет, хорошая ли цена.",
  "Никогда не плати аванс до просмотра квартиры.",
].join("\n");

const welcomeOpts = { parse_mode: "HTML" as const, link_preview_options: { is_disabled: true } };

const said = (err: unknown, re: RegExp) => err instanceof GrammyError && re.test(err.description);

export type SetupOptions = {
  chat: string;
  photo: Buffer;
  /** The bot's photo (JPG); left out, the bot's profile isn't touched. */
  botPhoto?: Buffer;
  /** Print what would happen; no Telegram calls, no database writes. */
  dryRun: boolean;
  log?: (line: string) => void;
};

const hashOf = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Sets a photo unless the same file was set last time (its hash is in tg_channel_post). */
async function photoOnce(
  db: Pool, kind: ChannelPostKind, file: Buffer, label: string, o: { dryRun: boolean; log: (l: string) => void },
  set: () => Promise<unknown>,
) {
  const sha256 = hashOf(file);
  if ((await lastPost(db, kind))?.meta?.sha256 === sha256) return o.log(`${label}: already set (same file), skipped.`);
  if (o.dryRun) return o.log(`${label}: would set (${file.length} bytes).`);
  await set();
  await savePost(db, { posted_on: chisinauDate(), kind, message_id: null, meta: { sha256 } });
  o.log(`${label}: set.`);
}

/** api may be null only in a dry run (then nothing is compared with Telegram). */
export async function setupChannel(db: Pool, api: Api | null, o: SetupOptions): Promise<void> {
  const log = o.log ?? console.log;
  if (!o.dryRun && !api) throw new Error("setupChannel needs the Telegram API unless it is a dry run");
  const today = chisinauDate();

  // ── Title and description ──
  const info = api ? await api.getChat(o.chat) : null;
  const texts: [string, string | undefined, string, () => Promise<unknown>][] = [
    ["Title", info?.title, CHANNEL_TITLE, () => api!.setChatTitle(o.chat, CHANNEL_TITLE)],
    ["Description", info && "description" in info ? info.description : undefined, CHANNEL_DESCRIPTION,
      () => api!.setChatDescription(o.chat, CHANNEL_DESCRIPTION)],
  ];
  for (const [label, now, want, set] of texts) {
    if (now === want) log(`${label}: already set.`);
    else if (o.dryRun) log(`${label}: would set to:\n${want}`);
    else {
      await set();
      log(`${label}: set.`);
    }
  }

  // ── Photo ──
  await photoOnce(db, "photo", o.photo, "Photo", { dryRun: o.dryRun, log },
    () => api!.setChatPhoto(o.chat, new InputFile(o.photo, "rentradar.png")));

  // ── Welcome post ──
  const welcome = await lastPost(db, "welcome");
  let messageId = welcome?.message_id ?? null;
  if (messageId !== null) {
    if (o.dryRun) {
      log(`Welcome: would edit message ${messageId} to the current text and make sure it is pinned.`);
    } else {
      try {
        await api!.editMessageText(o.chat, messageId, WELCOME, welcomeOpts);
        log(`Welcome: message ${messageId} edited.`);
      } catch (err) {
        if (said(err, /message is not modified/i)) log(`Welcome: message ${messageId} already up to date.`);
        else if (said(err, /message to edit not found|message can't be edited/i)) {
          log(`Welcome: message ${messageId} is gone, posting it again.`);
          messageId = null;
        } else throw err;
      }
    }
  }
  if (messageId === null) {
    if (o.dryRun) {
      log("Welcome: would post this, pin it silently and save its message_id:\n");
      log(WELCOME);
    } else {
      const sent = await api!.sendMessage(o.chat, WELCOME, welcomeOpts);
      messageId = sent.message_id;
      await savePost(db, { posted_on: today, kind: "welcome", message_id: messageId });
      log(`Welcome: posted as message ${messageId}.`);
    }
  }
  if (!o.dryRun && messageId !== null) {
    const chat = await api!.getChat(o.chat);
    if ("pinned_message" in chat && chat.pinned_message?.message_id === messageId) {
      log("Welcome: already pinned.");
    } else {
      await api!.pinChatMessage(o.chat, messageId, { disable_notification: true });
      log("Welcome: pinned silently.");
    }
  }

  // ── The bot ──
  if (!o.botPhoto) return;
  if (api) await syncBotProfile(api, { dryRun: o.dryRun, log });
  else log("Bot profile: no token, not compared.");
  const botPhoto = o.botPhoto;
  await photoOnce(db, "bot_photo", botPhoto, "Bot photo", { dryRun: o.dryRun, log },
    () => api!.setMyProfilePhoto({ type: "static", photo: new InputFile(botPhoto, "rentradar.jpg") }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dryRun = process.argv.includes("--dry-run");
  const chat = channelId();
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!chat || (!dryRun && !token)) {
    console.error("Set TELEGRAM_CHANNEL_ID and TELEGRAM_BOT_TOKEN in .env");
    process.exit(1);
  }
  const { DB } = await import("../db/db.js");
  try {
    await setupChannel(DB, token ? new Api(token) : null, { chat, photo: readFileSync(PHOTO_PATH), botPhoto: readFileSync(BOT_PHOTO_PATH), dryRun });
  } catch (err: any) {
    // Never print the error object itself: it can carry the request URL with the token.
    console.error("Channel setup failed:", err?.description ?? err?.message ?? String(err));
    process.exitCode = 1;
  } finally {
    await DB.end();
  }
}
