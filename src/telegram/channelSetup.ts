// Sets up the public channel: its photo and the pinned welcome post.
//   npm run channel:setup              (needs TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL_ID, DATABASE_URL)
//   npm run channel:setup -- --dry-run (says what it would do, changes nothing)
// Safe to run twice: the photo is set again only when the PNG changed, and the
// welcome post is edited in place (its message_id is in tg_channel_post).
// The channel description is left alone.
import "dotenv/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Api, GrammyError, InputFile } from "grammy";
import type { Pool } from "pg";
import { channelId, chisinauDate, lastPost, savePost } from "./channel.js";

/** 1024×1024, made by scripts/channelPhoto.ts from the logo; reads well cropped to a circle. */
export const PHOTO_PATH = join(import.meta.dirname, "../../frontend/public/brand/channel-photo.png");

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
  /** Print what would happen; no Telegram calls, no database writes. */
  dryRun: boolean;
  log?: (line: string) => void;
};

/** api may be null only in a dry run. */
export async function setupChannel(db: Pool, api: Api | null, o: SetupOptions): Promise<void> {
  const log = o.log ?? console.log;
  if (!o.dryRun && !api) throw new Error("setupChannel needs the Telegram API unless it is a dry run");
  const today = chisinauDate();

  // ── Photo ──
  const sha256 = createHash("sha256").update(o.photo).digest("hex");
  const photo = await lastPost(db, "photo");
  if (photo?.meta?.sha256 === sha256) {
    log("Photo: already set (same PNG), skipped.");
  } else if (o.dryRun) {
    log(`Photo: would set ${PHOTO_PATH} (${o.photo.length} bytes).`);
  } else {
    await api!.setChatPhoto(o.chat, new InputFile(o.photo, "rentradar.png"));
    await savePost(db, { posted_on: today, kind: "photo", message_id: null, meta: { sha256 } });
    log("Photo: set.");
  }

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
      return;
    }
    const sent = await api!.sendMessage(o.chat, WELCOME, welcomeOpts);
    messageId = sent.message_id;
    await savePost(db, { posted_on: today, kind: "welcome", message_id: messageId });
    log(`Welcome: posted as message ${messageId}.`);
  }
  if (o.dryRun) return;
  const chat = await api!.getChat(o.chat);
  if ("pinned_message" in chat && chat.pinned_message?.message_id === messageId) {
    log("Welcome: already pinned.");
  } else {
    await api!.pinChatMessage(o.chat, messageId, { disable_notification: true });
    log("Welcome: pinned silently.");
  }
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
    await setupChannel(DB, token ? new Api(token) : null, { chat, photo: readFileSync(PHOTO_PATH), dryRun });
  } catch (err: any) {
    // Never print the error object itself: it can carry the request URL with the token.
    console.error("Channel setup failed:", err?.description ?? err?.message ?? String(err));
    process.exitCode = 1;
  } finally {
    await DB.end();
  }
}
