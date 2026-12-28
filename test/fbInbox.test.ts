// fb:inbox: who is waiting, and the cases where nothing may be sent.
import { describe, it, expect, vi } from "vitest";
import { clientFromEnv, formatWaiting, invite, INVITE, parseArgs, reply, waiting, type InboxClient } from "../src/promo/inbox.js";

const NOW = new Date("2026-12-25T12:00:00Z");
const msg = (id: string, from: string, at: string, message = id) => ({ id, from: { id: from }, created_time: at, message });
// Graph lists messages newest first.
const conv = (id: string, person: string, ...messages: any[]) => ({
  id, participants: { data: [{ id: person, name: `Nume ${person}` }, { id: "PAGE", name: "RentRadar" }] }, messages: { data: messages },
});
const fresh = conv("t1", "p1", msg("m2", "p1", "2026-12-25T11:50:00Z"), msg("m1", "PAGE", "2026-12-25T10:00:00Z"));
const answered = conv("t2", "p2", msg("m4", "PAGE", "2026-12-25T11:55:00Z"), msg("m3", "p2", "2026-12-25T11:00:00Z"));
const old = conv("t3", "p3", msg("m5", "p3", "2026-12-24T11:59:00Z"));
const longest = conv("t4", "p4", { ...msg("m6", "p4", "2026-12-25T08:00:00Z", ""), attachments: { data: [{}] } });

function fake(data: any[]) {
  const posts: any[] = [];
  const c: InboxClient = {
    pageId: "PAGE",
    get: async (path) => (path === "PAGE/conversations" ? { data } : data.find((x) => x.id === path)),
    post: async (path, params) => { posts.push([path, params]); return { message_id: "sent1" }; },
  };
  return { c, posts };
}

describe("fb:inbox", () => {
  it("lists only people waiting inside 24 hours, the longest wait first, messages oldest first", async () => {
    const list = await waiting(fake([fresh, answered, old, longest]).c, NOW);
    expect(list.map((x) => x.id)).toEqual(["t4", "t1"]);
    expect(list[1]!.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    const text = formatWaiting(list);
    expect(text).toContain("--reply t1 --after m2");
    expect(text).toContain("[1 atașament(e)]");
    expect(formatWaiting([])).toBe("nimeni nu așteaptă");
  });

  // Invented names, the real wording of Facebook's notices.
  const replied = "Ana Exemplu a răspuns la o postare. Vezi postarea(https://www.facebook.com/story.php?story_fbid=pfbid0abc&id=1)";
  const repliedEn = "Ana Exemplu replied to a post. View post(https://www.facebook.com/permalink.php?story_fbid=pfbid0abc&id=1)";
  const label = "Etichetă automată adăugată: Etapa de client potenţial a fost setată la Înregistrare.";
  const AT = "2026-12-25T11:50:00Z";

  it.each([
    ["in the same second, before it", [msg("p", "p1", AT, "Bună"), msg("n", "PAGE", AT, replied)]],
    ["in the same second, after it", [msg("n", "PAGE", AT, repliedEn), msg("p", "p1", AT, "Bună")]],
    ["later", [msg("n", "PAGE", "2026-12-25T11:51:00Z", label), msg("p", "p1", AT, "Bună")]],
  ])("a notice from Facebook does not hide the person's message: %s", async (_, messages) => {
    const { c, posts } = fake([conv("t1", "p1", ...messages)]);
    const list = await waiting(c, NOW);
    expect(list.map((x) => x.last!.id)).toEqual(["p"]);
    expect(formatWaiting(list)).toContain("--after p\n");
    expect(formatWaiting(list)).toMatch(/AUTO: (Ana|Etichetă)/);
    await reply(c, "t1", "p", "Bună", NOW);
    expect(posts).toHaveLength(1);
  });

  it("our own answer counts as ours, in the same second, under a notice, or when it talks about a post or a label", async () => {
    const person = msg("p", "p1", AT, "Bună");
    const later = "2026-12-25T11:52:00Z";
    for (const messages of [
      [msg("o", "PAGE", AT, "Bună ziua"), person],
      [msg("n", "PAGE", later, label), msg("o", "PAGE", "2026-12-25T11:51:00Z", "Bună ziua"), person],
      [msg("o", "PAGE", later, "Proprietarul a răspuns la o postare. Vezi postarea și spuneți-ne."), person],
      [msg("o", "PAGE", later, `${replied}\nDespre asta ați întrebat?`), person],
      [msg("o", "PAGE", later, "Nu avem Etichetă automată adăugată: scriem noi."), person],
    ]) {
      const { c } = fake([conv("t1", "p1", ...messages)]);
      expect(await waiting(c, NOW)).toEqual([]);
      await expect(reply(c, "t1", "p", "x", NOW)).rejects.toThrow("last message is ours");
    }
  });

  it("a person writing the words of a notice is still a person; only notices means nobody waits", async () => {
    expect(await waiting(fake([conv("t1", "p1", msg("p", "p1", AT, label))]).c, NOW)).toHaveLength(1);
    expect(await waiting(fake([conv("t1", "p1", msg("n", "PAGE", AT, replied))]).c, NOW)).toEqual([]);
  });

  it("answers the newest message as a RESPONSE to that person", async () => {
    const { c, posts } = fake([fresh]);
    expect(await reply(c, "t1", "m2", " Bună ", NOW)).toEqual({ messageId: "sent1", name: "Nume p1" });
    expect(posts).toEqual([["PAGE/messages", {
      recipient: '{"id":"p1"}', messaging_type: "RESPONSE", message: '{"text":"Bună"}',
    }]]);
  });

  it("sends nothing when we spoke last, after 24 hours, on a newer message, or without a valid text", async () => {
    const { c, posts } = fake([fresh, answered, old]);
    await expect(reply(c, "t2", "m4", "x", NOW)).rejects.toThrow("last message is ours");
    await expect(reply(c, "t3", "m5", "x", NOW)).rejects.toThrow("24 hours");
    await expect(reply(c, "t1", "m1", "x", NOW)).rejects.toThrow("newer message");
    await expect(reply(c, "t1", "m2", "  ", NOW)).rejects.toThrow("empty");
    await expect(reply(c, "t1", "m2", "x".repeat(2001), NOW)).rejects.toThrow("limit");
    expect(posts).toEqual([]);
  });

  const person = msg("p", "p1", "2026-12-25T11:50:00Z", "Caut chirie");
  const answer = (text = "Botanica, 300 € https://example.md/1", at = "2026-12-25T11:55:00Z") => msg("o", "PAGE", at, text);

  it("sends the invitation as one second message, in the language of our answer", async () => {
    for (const [text, expected] of [[undefined, INVITE.ro], ["Ботаника, 300 € https://example.md/1", INVITE.ru]] as const) {
      const { c, posts } = fake([conv("t1", "p1", answer(text), person)]);
      await invite(c, "t1", "o", NOW);
      expect(posts.map((x) => JSON.parse(x[1].message).text)).toEqual([expected]);
    }
  });

  it("refuses every other second message", async () => {
    const earlier = msg("e", "PAGE", "2026-12-25T10:00:00Z", `Uite. ${INVITE.ro}`);
    for (const [messages, why] of [
      [[person], "one answer"],
      [[answer()], "one answer"],
      [[msg("o2", "PAGE", "2026-12-25T11:56:00Z", "încă"), answer(), person], "one answer"],
      [[answer(), person, earlier], "already invited"],
      [[msg("o", "PAGE", "2026-12-25T11:55:00Z", INVITE.ru), answer(), person], "one answer"],
      [[answer("Ce zonă căutați?"), person], "no link"],
      [[answer(undefined, "2026-12-25T11:40:00Z"), msg("p", "p1", "2026-12-25T11:39:00Z")], "too old"],
    ] as const) {
      const { c, posts } = fake([conv("t1", "p1", ...messages)]);
      await expect(invite(c, "t1", "o", NOW)).rejects.toThrow(why);
      expect(posts).toEqual([]);
    }
    const { c } = fake([conv("t1", "p1", answer(), person)]);
    await expect(invite(c, "t1", "p", NOW)).rejects.toThrow("newer message");
    expect(() => parseArgs(["--invite", "t1", "--after", "o", "alt text"])).toThrow();
    expect(() => parseArgs(["--invite", "t1"])).toThrow();
  });

  it("keeps the token in the header and reports Meta's error", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ error: { code: 200, error_subcode: 2018028, message: "Cannot message" } }), { status: 403 }));
    const c = clientFromEnv(f as any, { FB_INBOX_TOKEN: "tok" } as any);
    const err = await c.get("x", { a: "1" }).catch((e) => e);
    expect(err.message).toBe("Meta 200/2018028: Cannot message");
    const [url, init] = f.mock.calls[0] as any;
    expect(url).not.toContain("tok");
    expect(init.headers.Authorization).toBe("Bearer tok");
  });

  it("parses arguments, refusing half an answer", () => {
    expect(parseArgs([])).toMatchObject({ platform: "messenger", reply: null });
    expect(parseArgs(["--instagram", "--reply", "t1", "--after", "m2", "Bună", "ziua"])).toEqual({
      platform: "instagram", reply: "t1", invite: null, after: "m2", text: "Bună ziua",
    });
    for (const bad of [["--reply", "t1", "x"], ["x"], ["--reply"], ["--foo"], ["--reply", "t1", "--after", "m2"]])
      expect(() => parseArgs(bad)).toThrow();
  });
});
