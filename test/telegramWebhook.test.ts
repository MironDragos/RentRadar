// The webhook route: only Telegram, with the secret header, reaches the bot.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import express from "express";
import request from "supertest";
import { Bot } from "grammy";
import { mountTelegram } from "../src/telegram/webhook.js";

// The route is tested with its own bot: no database needed.
vi.mock("../src/db/db.js", () => ({ DB: {} }));

const botInfo = {
  id: 123, is_bot: true as const, first_name: "RR", username: "rr_bot", can_join_groups: false,
  can_read_all_group_messages: false, supports_inline_queries: false,
  can_connect_to_business: false, has_main_web_app: false,
} as any;
const update = { update_id: 1, message: { message_id: 1, date: 0, chat: { id: 42, type: "private" }, text: "hi" } };

describe("telegram webhook", () => {
  const env = { ...process.env };
  let seen: number;
  let app: express.Express;
  const mount = () => {
    seen = 0;
    const bot = new Bot("123:test", { botInfo });
    bot.use(() => { seen++; });
    app = express();
    app.use(express.json());
    mountTelegram(app, { bot });
  };
  beforeEach(() => {
    process.env.TELEGRAM_BOT_TOKEN = "123:test";
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    process.env = { ...env };
    vi.restoreAllMocks();
  });

  it("isn't there at all when the secret is missing", async () => {
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    mount();
    const res = await request(app).post("/telegram").send(update);
    expect(res.status).toBe(404);
    expect(seen).toBe(0);
  });

  it("refuses requests without the right secret header, before any handler", async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "s3cret";
    mount();
    expect((await request(app).post("/telegram").send(update)).status).toBe(401);
    expect((await request(app).post("/telegram").set("X-Telegram-Bot-Api-Secret-Token", "wrong").send(update)).status).toBe(401);
    expect(seen).toBe(0);
    expect((await request(app).post("/telegram").set("X-Telegram-Bot-Api-Secret-Token", "s3cret").send(update)).status).toBe(200);
    expect(seen).toBe(1);
  });
});
