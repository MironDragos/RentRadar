import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { Api, GrammyError } from "grammy";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { CHANNEL_DESCRIPTION, CHANNEL_TITLE, setupChannel, WELCOME } from "../src/telegram/channelSetup.js";
import { PROFILE_LANGS } from "../src/telegram/botProfile.js";
import { ro } from "../src/telegram/i18n/ro.js";
import { ru } from "../src/telegram/i18n/ru.js";
import type { Call } from "./helpers/telegram.js";

type State = { pinned: number | null; deleted: number[]; nextId: number; editSame?: boolean; title?: string; description?: string };

/**
 * A fake channel and bot: remembers the pinned message, the title and the bot's
 * texts; editing a deleted message fails like Telegram does.
 */
function fakeChannel(state: State) {
  const api = new Api("123:test");
  const calls: Call[] = [];
  const bot = new Map<string, unknown>();
  const key = (what: string, p: any) => `${what}:${p?.language_code ?? ""}`;
  api.config.use(async (_prev, method, payload: any) => {
    calls.push({ method, payload });
    const ok = (result: unknown) => ({ ok: true, result }) as any;
    if (method === "getMyName") return ok({ name: bot.get(key("name", payload)) ?? "" });
    if (method === "getMyShortDescription") return ok({ short_description: bot.get(key("short", payload)) ?? "" });
    if (method === "getMyDescription") return ok({ description: bot.get(key("desc", payload)) ?? "" });
    if (method === "getMyCommands") return ok(bot.get(key("cmd", payload)) ?? []);
    if (method === "getChatMenuButton") return ok(bot.get("menu") ?? { type: "default" });
    if (method === "setMyName") bot.set(key("name", payload), payload.name);
    if (method === "setMyShortDescription") bot.set(key("short", payload), payload.short_description);
    if (method === "setMyDescription") bot.set(key("desc", payload), payload.description);
    if (method === "setMyCommands") bot.set(key("cmd", payload), payload.commands);
    if (method === "setChatMenuButton") bot.set("menu", payload.menu_button);
    if (method === "setChatTitle") state.title = payload.title;
    if (method === "setChatDescription") state.description = payload.description;
    const fail = (description: string) => {
      throw new GrammyError("x", { ok: false, error_code: 400, description }, method, payload);
    };
    if (method === "sendMessage") return { ok: true, result: { message_id: state.nextId++, date: 0, chat: { id: -1, type: "channel" } } } as any;
    if (method === "editMessageText") {
      if (state.deleted.includes(payload.message_id)) fail("Bad Request: message to edit not found");
      if (state.editSame) fail("Bad Request: message is not modified");
      return { ok: true, result: true } as any;
    }
    if (method === "getChat") {
      return ok({
        id: -1, type: "channel", title: state.title ?? "Old", description: state.description,
        ...(state.pinned ? { pinned_message: { message_id: state.pinned } } : {}),
      });
    }
    if (method === "pinChatMessage") state.pinned = payload.message_id;
    return { ok: true, result: true } as any;
  });
  return { api, calls };
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("channel setup", () => {
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
  });
  afterAll(async () => pool?.end());
  beforeEach(async () => pool.query("TRUNCATE tg_channel_post"));

  const photo = Buffer.from("png-bytes");
  const botPhoto = Buffer.from("jpg-bytes");
  const methods = (calls: Call[]) => calls.map((c) => c.method).filter((m) => !m.startsWith("get"));
  const quiet = () => {};

  it("sets the photo, posts the welcome with only the first line bold, pins it silently; a rerun changes nothing", async () => {
    const state = { pinned: null as number | null, deleted: [] as number[], nextId: 70 };
    const { api, calls } = fakeChannel(state);
    await setupChannel(pool, api, { chat: "@rentradar_md", photo, dryRun: false, log: quiet });

    expect(methods(calls)).toEqual(["setChatTitle", "setChatDescription", "setChatPhoto", "sendMessage", "pinChatMessage"]);
    expect(state.title).toBe(CHANNEL_TITLE);
    expect(state.description).toBe(CHANNEL_DESCRIPTION);
    const send = calls.find((c) => c.method === "sendMessage")!.payload;
    expect(send.chat_id).toBe("@rentradar_md");
    expect(send.parse_mode).toBe("HTML");
    expect(send.link_preview_options).toEqual({ is_disabled: true });
    expect(send.text).toBe(WELCOME);
    expect(send.text.match(/<b>/g)).toHaveLength(1);
    expect(send.text.split("\n")[0]).toBe("<b>RentRadar Chișinău</b>");
    expect(send.text).toContain("Никогда не плати аванс до просмотра квартиры.");
    expect(send.text).not.toMatch(/999/);
    expect(calls.find((c) => c.method === "pinChatMessage")!.payload).toMatchObject({ message_id: 70, disable_notification: true });
    const saved = await pool.query("SELECT kind, message_id FROM tg_channel_post ORDER BY id");
    expect(saved.rows).toEqual([{ kind: "photo", message_id: null }, { kind: "welcome", message_id: 70 }]);

    // Rerun: same photo is skipped, the welcome is edited in place, already pinned.
    calls.length = 0;
    await setupChannel(pool, api, { chat: "@rentradar_md", photo, dryRun: false, log: quiet });
    expect(methods(calls)).toEqual(["editMessageText"]);
    expect(calls.find((c) => c.method === "editMessageText")!.payload).toMatchObject({ message_id: 70, text: WELCOME });
    expect((await pool.query("SELECT count(*)::int AS n FROM tg_channel_post")).rows[0].n).toBe(2);
  });

  it("an unchanged welcome is fine; a deleted one is posted and pinned again; a new PNG is set again", async () => {
    const state = { pinned: null as number | null, deleted: [] as number[], nextId: 10, editSame: true };
    const { api, calls } = fakeChannel(state);
    await setupChannel(pool, api, { chat: "@c", photo, dryRun: false, log: quiet });
    await setupChannel(pool, api, { chat: "@c", photo, dryRun: false, log: quiet }); // "not modified": no error
    state.deleted.push(10);
    calls.length = 0;
    await setupChannel(pool, api, { chat: "@c", photo: Buffer.from("new-png"), dryRun: false, log: quiet });
    expect(methods(calls)).toEqual(["setChatPhoto", "editMessageText", "sendMessage", "pinChatMessage"]);
    expect(state.pinned).toBe(11);
    expect((await pool.query("SELECT message_id FROM tg_channel_post WHERE kind = 'welcome' ORDER BY id DESC LIMIT 1")).rows[0].message_id).toBe(11);
  });

  it("--dry-run makes no Telegram call and writes nothing", async () => {
    const lines: string[] = [];
    await setupChannel(pool, null, { chat: "@c", photo, dryRun: true, log: (l) => lines.push(l) });
    expect(lines.join("\n")).toContain("Photo: would set");
    expect(lines.join("\n")).toContain(WELCOME);
    expect((await pool.query("SELECT count(*)::int AS n FROM tg_channel_post")).rows[0].n).toBe(0);
  });

  it("sets the bot's name, texts, commands, menu and photo once; a rerun sets nothing", async () => {
    const state: State = { pinned: null, deleted: [], nextId: 1 };
    const { api, calls } = fakeChannel(state);
    await setupChannel(pool, api, { chat: "@c", photo, botPhoto, dryRun: false, log: quiet });
    const set = (m: string) => calls.filter((c) => c.method === m).map((c) => c.payload);
    expect(set("setMyName")).toEqual(PROFILE_LANGS.map(({ code, lang }) =>
      ({ name: (lang === "ru" ? ru : ro).name, ...(code ? { language_code: code } : {}) })));
    expect(set("setMyShortDescription")).toHaveLength(PROFILE_LANGS.length);
    expect(set("setMyDescription")).toHaveLength(PROFILE_LANGS.length);
    expect(set("setMyCommands")).toHaveLength(PROFILE_LANGS.length);
    expect(set("setChatMenuButton")).toEqual([{ menu_button: { type: "commands" } }]);
    expect(set("setMyProfilePhoto")[0].photo.type).toBe("static");

    calls.length = 0;
    await setupChannel(pool, api, { chat: "@c", photo, botPhoto, dryRun: false, log: quiet });
    expect(methods(calls)).toEqual(["editMessageText"]);
  });

  it("dry run with a token compares but sets nothing", async () => {
    const { api, calls } = fakeChannel({ pinned: null, deleted: [], nextId: 1 });
    const lines: string[] = [];
    await setupChannel(pool, api, { chat: "@c", photo, botPhoto, dryRun: true, log: (l) => lines.push(l) });
    expect(methods(calls)).toEqual([]);
    expect(lines.join("\n")).toContain(CHANNEL_TITLE);
    expect(lines.join("\n")).toContain("Bot name (ru): would set.");
    expect((await pool.query("SELECT count(*)::int AS n FROM tg_channel_post")).rows[0].n).toBe(0);
  });

  it("fits Telegram's limits and never names the source site", () => {
    expect(CHANNEL_TITLE.length).toBeLessThanOrEqual(128);
    expect(CHANNEL_DESCRIPTION.length).toBeLessThanOrEqual(255);
    for (const d of [ro, ru]) {
      expect(d.name.length).toBeLessThan(64);
      expect(d.name.startsWith("RentRadar")).toBe(true);
    }
    for (const text of [CHANNEL_TITLE, CHANNEL_DESCRIPTION, ro.name, ru.name, ro.description, ru.description, ro.shortDescription, ru.shortDescription]) {
      expect(text).not.toMatch(/999/);
    }
  });
});
