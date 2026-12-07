import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type pg from "pg";
import { Api, GrammyError } from "grammy";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { setupChannel, WELCOME } from "../src/telegram/channelSetup.js";
import type { Call } from "./helpers/telegram.js";

/** A fake channel: remembers the pinned message; editing a deleted message fails like Telegram does. */
function fakeChannel(state: { pinned: number | null; deleted: number[]; nextId: number; editSame?: boolean }) {
  const api = new Api("123:test");
  const calls: Call[] = [];
  api.config.use(async (_prev, method, payload: any) => {
    calls.push({ method, payload });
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
      return { ok: true, result: { id: -1, type: "channel", ...(state.pinned ? { pinned_message: { message_id: state.pinned } } : {}) } } as any;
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
  const quiet = () => {};

  it("sets the photo, posts the welcome with only the first line bold, pins it silently; a rerun changes nothing", async () => {
    const state = { pinned: null as number | null, deleted: [] as number[], nextId: 70 };
    const { api, calls } = fakeChannel(state);
    await setupChannel(pool, api, { chat: "@rentradar_md", photo, dryRun: false, log: quiet });

    expect(calls.map((c) => c.method)).toEqual(["setChatPhoto", "sendMessage", "getChat", "pinChatMessage"]);
    const send = calls[1]!.payload;
    expect(send.chat_id).toBe("@rentradar_md");
    expect(send.parse_mode).toBe("HTML");
    expect(send.link_preview_options).toEqual({ is_disabled: true });
    expect(send.text).toBe(WELCOME);
    expect(send.text.match(/<b>/g)).toHaveLength(1);
    expect(send.text.split("\n")[0]).toBe("<b>RentRadar Chișinău</b>");
    expect(send.text).toContain("Никогда не плати аванс до просмотра квартиры.");
    expect(send.text).not.toMatch(/999/);
    expect(calls[3]!.payload).toMatchObject({ message_id: 70, disable_notification: true });
    const saved = await pool.query("SELECT kind, message_id FROM tg_channel_post ORDER BY id");
    expect(saved.rows).toEqual([{ kind: "photo", message_id: null }, { kind: "welcome", message_id: 70 }]);

    // Rerun: same photo is skipped, the welcome is edited in place, already pinned.
    calls.length = 0;
    await setupChannel(pool, api, { chat: "@rentradar_md", photo, dryRun: false, log: quiet });
    expect(calls.map((c) => c.method)).toEqual(["editMessageText", "getChat"]);
    expect(calls[0]!.payload).toMatchObject({ message_id: 70, text: WELCOME });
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
    expect(calls.map((c) => c.method)).toEqual(["setChatPhoto", "editMessageText", "sendMessage", "getChat", "pinChatMessage"]);
    expect(state.pinned).toBe(11);
    expect((await pool.query("SELECT message_id FROM tg_channel_post WHERE kind = 'welcome' ORDER BY id DESC LIMIT 1")).rows[0].message_id).toBe(11);
  });

  it("--dry-run makes no Telegram call and writes nothing", async () => {
    const lines: string[] = [];
    await setupChannel(pool, null, { chat: "@c", photo, dryRun: true, log: (l) => lines.push(l) });
    expect(lines.join("\n")).toContain("would set");
    expect(lines.join("\n")).toContain(WELCOME);
    expect((await pool.query("SELECT count(*)::int AS n FROM tg_channel_post")).rows[0].n).toBe(0);
  });
});
