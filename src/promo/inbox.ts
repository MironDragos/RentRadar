// The Page's private messages through the Graph API, for a session without a browser:
//   npm run fb:inbox                                       who is waiting for an answer
//   npm run fb:inbox -- --reply <conversation> --after <message id> "text"
//   npm run fb:inbox -- --invite <conversation> --after <id of our answer>
//
// Nothing here writes an answer: a person (or Claude) reads the list and writes each one.
// The code only refuses what must never happen: writing first, answering twice, answering
// a message that is no longer the newest, or writing outside Meta's 24-hour window.
// The one second message allowed is --invite: a fixed invitation to follow the Page.
//
// Env: FB_PAGE_ID (default: our Page), FB_INBOX_TOKEN (a Page token with pages_messaging).
// In a cloud session the proxy adds the real Authorization header, so the token may be
// unset there; run it with NODE_USE_ENV_PROXY=1. No imports from the repo on purpose:
// `node src/promo/inbox.ts` works without npm install.
import { pathToFileURL } from "node:url";

const DEFAULT_PAGE_ID = "1429540623583682";
const DEFAULT_VERSION = "v23.0";
/** Meta's standard messaging window, counted from the person's last message. */
export const WINDOW_MS = 24 * 3600_000;
/** Meta's limit for a text message. */
export const MAX_TEXT = 2000;
/** The invitation's only texts (Dragos, 28 December: its own message, after the links). */
export const INVITE = {
  ro: "Punem chirii și pe pagină, dacă vreți să ne dați follow.",
  ru: "Мы публикуем варианты аренды и на нашей странице, подписывайтесь, если хотите.",
};
/** An invitation inside any earlier message of ours counts, also as the last sentence of an answer. */
const INVITED = ["Punem chirii și pe pagină", "на нашей странице, подписывайтесь"];
/** "Right after": how old our answer may be when the invitation follows it. */
export const INVITE_WITHIN_MS = 15 * 60_000;
const MESSAGE_FIELDS = "id,created_time,from,message,attachments";
const PLATFORMS = ["messenger", "instagram"] as const;
export type Platform = (typeof PLATFORMS)[number];

export type InboxClient = {
  pageId: string;
  get(path: string, params: Record<string, string>): Promise<any>;
  post(path: string, params: Record<string, string>): Promise<any>;
};

export type Message = { id: string; at: string; fromPage: boolean; /** Written by Facebook in our name. */ notice: boolean; text: string };
export type Conversation = {
  id: string; personId: string; name: string;
  /** Oldest first, Facebook's notices included. */
  messages: Message[];
  /** The newest message somebody wrote, them or us; null when there are only notices. */
  last: Message | null;
};

/**
 * Notices that Facebook posts as the Page. Graph marks them exactly like our own messages,
 * so only the text tells them apart. Each pattern covers the whole text: an answer of ours
 * that merely mentions a post or a label must still count as ours, or we would write twice.
 * The language varies; the English label is a guess, the other three were seen.
 */
const NOTICES = [
  /^.{1,100} (?:a răspuns la o postare\. Vezi postarea|replied to a post\. View post)\(https:\/\/www\.facebook\.com\/[^\s)]+\)$/,
  /^(?:Etichetă automată adăugată|Automat(?:ed|ic) label added): [^\n]+$/,
];
const isNotice = (text: string) => NOTICES.some((x) => x.test(text.normalize("NFC").trim()));

/** Graph client from env. Throws with Meta's code and message; the token is only ever in the header. */
export function clientFromEnv(fetchImpl: typeof fetch = fetch, env = process.env): InboxClient {
  const pageId = env.FB_PAGE_ID?.trim() || DEFAULT_PAGE_ID;
  const token = env.FB_INBOX_TOKEN?.trim() || "set-by-proxy";
  const base = `https://graph.facebook.com/${env.FB_GRAPH_VERSION?.trim() || DEFAULT_VERSION}/`;
  const call = async (url: string, init: RequestInit) => {
    const res = await fetchImpl(url, {
      ...init, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000),
    });
    const body: any = await res.json().catch(() => null);
    if (!res.ok || !body || body.error) {
      const e = body?.error;
      throw new Error(e ? `Meta ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ""}: ${e.message}` : `HTTP ${res.status}`);
    }
    return body;
  };
  return {
    pageId,
    get: (path, params) => call(`${base}${path}?${new URLSearchParams(params)}`, { method: "GET" }),
    post: (path, params) => call(`${base}${path}`, { method: "POST", body: new URLSearchParams(params) }),
  };
}

/** The Page has one id on Facebook and another on Instagram: the person is whoever isn't us. */
function toConversation(raw: any, ownIds: Set<string>): Conversation | null {
  const person = raw?.participants?.data?.find((p: any) => !ownIds.has(p.id));
  if (!raw?.id || !person?.id) return null;
  // Graph lists newest first and its times are whole seconds: reversed before the stable
  // sort, messages from the same second keep their real order.
  const messages: Message[] = [...(raw.messages?.data ?? [])].reverse().map((m: any) => {
    const attached = m.attachments?.data?.length ?? 0;
    const fromPage = m.from?.id !== person.id;
    return {
      id: m.id, at: m.created_time, fromPage, notice: fromPage && isNotice(m.message ?? ""),
      text: m.message || (attached ? `[${attached} atașament(e)]` : "[fără text]"),
    };
  });
  messages.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { id: raw.id, personId: person.id, name: person.name ?? person.username ?? "?", messages, last: messages.findLast((m) => !m.notice) ?? null };
}

async function ownIds(c: InboxClient, platform: Platform): Promise<Set<string>> {
  if (platform === "messenger") return new Set([c.pageId]);
  const page = await c.get(c.pageId, { fields: "instagram_business_account" });
  const id = page?.instagram_business_account?.id;
  if (!id) throw new Error("no Instagram account is linked to the Page");
  return new Set([c.pageId, id]);
}

/** Why the Page may not write now, or null when it may. */
export function refusal(conv: Conversation, now: Date): string | null {
  const { last } = conv;
  if (!last) return "no message in this conversation";
  if (last.fromPage) return "the last message is ours: never write twice or first";
  if (now.getTime() - Date.parse(last.at) >= WINDOW_MS) return "the person wrote more than 24 hours ago";
  return null;
}

/** Why the invitation may not follow our answer now, or null when it may. */
export function inviteRefusal(conv: Conversation, now: Date): string | null {
  const written = conv.messages.filter((m) => !m.notice);
  const [theirs, ours] = [written.at(-2), written.at(-1)];
  if (!theirs || !ours || theirs.fromPage || !ours.fromPage) return "only right after our one answer to the person's message";
  if (written.some((m) => m.fromPage && INVITED.some((t) => m.text.normalize("NFC").includes(t)))) return "already invited";
  if (!ours.text.includes("https://")) return "our answer has no link";
  if (now.getTime() - Date.parse(ours.at) >= INVITE_WITHIN_MS) return "our answer is too old, the invitation only goes right after it";
  if (now.getTime() - Date.parse(theirs.at) >= WINDOW_MS) return "the person wrote more than 24 hours ago";
  return null;
}

/** The conversations waiting for us, the longest wait first. */
export async function waiting(c: InboxClient, now: Date, platform: Platform = "messenger"): Promise<Conversation[]> {
  const own = await ownIds(c, platform);
  const r = await c.get(`${c.pageId}/conversations`, {
    platform, limit: "25", fields: `id,participants,messages.limit(15){${MESSAGE_FIELDS}}`,
  });
  return (r.data ?? [])
    .map((x: any) => toConversation(x, own))
    .filter((x: Conversation | null): x is Conversation => x !== null && refusal(x, now) === null)
    .sort((a: Conversation, b: Conversation) => Date.parse(a.last!.at) - Date.parse(b.last!.at));
}

/**
 * Sends one answer. `after` is the id of the message being answered: when it isn't the
 * newest any more (the person wrote again, or someone answered), nothing is sent.
 */
export async function reply(
  c: InboxClient, conversationId: string, after: string, text: string, now: Date, platform: Platform = "messenger",
): Promise<{ messageId: string; name: string }> {
  const body = text.trim();
  if (!body) throw new Error("not sent: empty text");
  if (body.length > MAX_TEXT) throw new Error(`not sent: ${body.length} characters, the limit is ${MAX_TEXT}`);
  const own = await ownIds(c, platform);
  const conv = toConversation(
    await c.get(conversationId, { fields: `id,participants,messages.limit(5){${MESSAGE_FIELDS}}` }), own,
  );
  if (!conv) throw new Error("not sent: conversation not readable");
  const why = refusal(conv, now);
  if (why) throw new Error(`not sent: ${why}`);
  if (conv.last!.id !== after) throw new Error("not sent: there is a newer message, read the conversation again");
  return send(c, conv, body);
}

/**
 * Sends the fixed invitation as a second message. `after` is the id of our answer: it must
 * still be the newest. Russian when that answer is written in Russian.
 */
export async function invite(
  c: InboxClient, conversationId: string, after: string, now: Date, platform: Platform = "messenger",
): Promise<{ messageId: string; name: string }> {
  const own = await ownIds(c, platform);
  // The whole history, to know whether this person was ever invited.
  const raw = await c.get(conversationId, { fields: `id,participants,messages.limit(100){${MESSAGE_FIELDS}}` });
  const conv = toConversation(raw, own);
  if (!conv) throw new Error("not sent: conversation not readable");
  if (raw.messages?.paging?.next) throw new Error("not sent: too long to check for an earlier invitation");
  const why = inviteRefusal(conv, now);
  if (why) throw new Error(`not sent: ${why}`);
  if (conv.last!.id !== after) throw new Error("not sent: there is a newer message, read the conversation again");
  return send(c, conv, /\p{Script=Cyrillic}/u.test(conv.last!.text) ? INVITE.ru : INVITE.ro);
}

async function send(c: InboxClient, conv: Conversation, text: string): Promise<{ messageId: string; name: string }> {
  const sent = await c.post(`${c.pageId}/messages`, {
    recipient: JSON.stringify({ id: conv.personId }), messaging_type: "RESPONSE", message: JSON.stringify({ text }),
  });
  return { messageId: sent.message_id, name: conv.name };
}

export type Args = { platform: Platform; reply: string | null; invite: string | null; after: string | null; text: string };

export function parseArgs(argv: string[]): Args {
  const out: Args = { platform: "messenger", reply: null, invite: null, after: null, text: "" };
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--instagram") out.platform = "instagram";
    else if (a === "--reply" || a === "--invite" || a === "--after") {
      const v = argv[++i];
      if (!v || v.startsWith("--")) throw new Error(`${a} needs a value`);
      out[a.slice(2) as "reply" | "invite" | "after"] = v;
    } else if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    else rest.push(a);
  }
  out.text = rest.join(" ").trim();
  if (out.invite) {
    if (out.reply || out.text || !out.after) throw new Error("--invite takes only --after");
  } else if (out.reply ? !out.after || !out.text : out.after || out.text) throw new Error("--reply, --after and the text go together");
  return out;
}

/** The list as printed: names, times in Chișinău, and the ids an answer needs. */
export function formatWaiting(list: Conversation[]): string {
  if (!list.length) return "nimeni nu așteaptă";
  const time = (iso: string) => new Intl.DateTimeFormat("ro-RO", {
    timeZone: "Europe/Chisinau", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date(iso));
  return list.map((c) => [
    `## ${c.name}`,
    `--reply ${c.id} --after ${c.last!.id}`,
    ...c.messages.map((m) => `${time(m.at)} ${m.notice ? "AUTO" : m.fromPage ? "NOI" : "OM"}: ${m.text}`),
  ].join("\n")).join("\n\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const client = clientFromEnv();
    if (args.reply || args.invite) {
      const r = args.invite
        ? await invite(client, args.invite, args.after!, new Date(), args.platform)
        : await reply(client, args.reply!, args.after!, args.text, new Date(), args.platform);
      console.log(`trimis lui ${r.name} (${r.messageId})`);
    } else console.log(formatWaiting(await waiting(client, new Date(), args.platform)));
  } catch (err: any) {
    console.error(`fb:inbox: ${err?.message ?? err}`);
    process.exitCode = 1;
  }
}
