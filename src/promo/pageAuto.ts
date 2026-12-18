// The Facebook Page without the Mac: what the Chrome rounds did, from Vercel crons
// (src/api/cron.ts) through the Graph API with FB_PAGE_TOKEN.
//
//   runPagePost      Mon-Fri ~08:47: the day's post with its image (cardImage.ts).
//                    Mon piata, Tue/Thu offers with the links in the first comment,
//                    Wed sfat, Fri offers without links. Every listing checked live
//                    (active, same price) right before; never the same listing twice in 30 days.
//   runPageComments  a few times a day: new comments on the Page's posts. A clear request
//                    ("Botanica 2 camere 400") with verified matches gets a reply as the
//                    Page (FB_AUTO_REPLY=0 turns that off); everything else goes to the
//                    Telegram admin chat with a proposed answer.
//   snapshotInsights daily: reach, views, engagements, follows into fb_insights_daily.
//
// Degrades instead of failing: without pages_manage_posts the post is reported to the
// admin chat (text + why), without pages_manage_engagement the links comment and the
// replies go there to paste by hand, without read_insights the figures stay null.
import type { Pool } from "pg";
import { VerifyUnknown, type Stored, type Verified } from "../api/verify.js";
import { fetchPhoto, marketNode, offersFooter, offersNode, photoUrl, renderCard, tipNode } from "./cardImage.js";
import { isPermissionError, type Graph, type GraphWrite } from "./fbGraph.js";
import { hasLink } from "./draft.js";
import { marketText, marketWeek, tipOfWeek, tipText } from "./growth.js";
import { DRAFT_RULES, draftCandidates, pickVerified, shockOf, type Pick, type VerifyFn } from "./pick.js";
import { logReplyQuery, queryLogRow, replyFor } from "./reply.js";
import { commentText, postText, textProblems } from "./text.js";
import { ownerIntent, readSearch } from "../telegram/intent.js";

export type PageKind = "piata" | "links" | "sfat" | "nolinks";

/** What the Page posts on each weekday in Chișinău (0 = Sunday); null: nothing. */
export const PAGE_PLAN: readonly (PageKind | null)[] = [null, "piata", "links", "sfat", "links", "nolinks", null];

/** Listings posted on the Page in the last N days are not posted again. */
export const REUSE_DAYS = 30;
/** Live checks stop after this long (the function has 300 s). */
const VERIFY_BUDGET_MS = 150_000;
/** Comments older than this are left alone (the first run must not answer old ones). */
export const COMMENT_MAX_AGE_H = 48;
/** At most this many replies as the Page per run. */
export const MAX_REPLIES = 5;
/** The src variant of links in replies to Page comments: fb-reply-<ddmm>-pagina. */
export const REPLY_VARIANT = "pagina";

/** Sends a plain text to the Telegram admin chat; resolves false when it can't. */
export type Notify = (text: string) => Promise<boolean>;

/** A verify that gives up ("unknown") once the budget is spent. */
export function budgeted(verify: VerifyFn, budgetMs = VERIFY_BUDGET_MS, now: () => number = Date.now): VerifyFn {
  const start = now();
  return (l: Stored): Promise<Verified> => {
    if (now() - start > budgetMs) return Promise.reject(new VerifyUnknown("budget"));
    return verify(l);
  };
}

export type PostContent = {
  kind: PageKind;
  text: string;
  image: Buffer;
  /** The first comment (links), or null. */
  comment: string | null;
  listingIds: number[];
};

/** Listings the Page posted in the last REUSE_DAYS days. */
export async function recentlyPosted(db: Pool, day: string): Promise<number[]> {
  const r = await db.query(
    `SELECT DISTINCT unnest(listing_ids) AS id FROM fb_page_post WHERE day >= $1::date - $2::int`,
    [day, REUSE_DAYS],
  );
  return r.rows.map((x: any) => Number(x.id));
}

/**
 * The day's post, built and checked; null with a reason when there isn't enough material
 * (fewer than 3 verified offers, or a thin market week: then the tip is used instead).
 */
export async function buildPagePost(
  db: Pool, o: { day: string; kind: PageKind; verify: VerifyFn; fetch?: typeof fetch },
): Promise<{ content: PostContent | null; reason?: string }> {
  let kind = o.kind;
  if (kind === "piata") {
    const m = await marketWeek(db, o.day);
    if (m) return { content: growthChecked({ kind, text: marketText(m), image: await renderCard(marketNode(m)), comment: null, listingIds: [] }) };
    kind = "sfat"; // not enough listings this week: the tip instead
  }
  if (kind === "sfat") {
    const tip = tipOfWeek(o.day);
    return { content: growthChecked({ kind, text: tipText(tip), image: await renderCard(tipNode(tip)), comment: null, listingIds: [] }) };
  }
  const cands = await draftCandidates(db, await recentlyPosted(db, o.day));
  const picks = await pickVerified(cands, o.verify, DRAFT_RULES.count);
  if (picks.length < DRAFT_RULES.count) {
    return { content: null, reason: `only ${picks.length} of ${DRAFT_RULES.count} listings passed the live check (${cands.length} candidates)` };
  }
  const shock = shockOf(picks);
  const others = picks.filter((p) => p !== shock);
  const withLinks = kind === "links";
  const text = postText(shock, others, { followLine: true, hashtags: true, links: withLinks });
  const comment = withLinks ? commentText([shock, ...others], "page", o.day) : null;
  const photos = new Map<number, string | null>();
  for (const p of picks) photos.set(p.id, await fetchPhoto(photoUrl(p.images[0], p === shock ? "900x900" : "320x240"), o.fetch));
  const image = await renderCard(offersNode(shock, others, offersFooter(o.day, withLinks), photos));
  for (const t of [text, comment ?? ""]) {
    const bad = textProblems(t);
    if (bad.length) throw new Error(`post text: ${bad.join(", ")}`);
  }
  if (!withLinks && hasLink(text)) throw new Error("post text: has a link");
  return { content: { kind, text, image, comment, listingIds: picks.map((p: Pick) => p.id) } };
}

function growthChecked(c: PostContent): PostContent {
  const bad = textProblems(c.text);
  if (hasLink(c.text)) bad.push("has a link");
  if (bad.length) throw new Error(`post text: ${bad.join(", ")}`);
  return c;
}

/** Takes the day for this run; false when it's already posted (or another run is on it). */
async function claimDay(db: Pool, day: string, kind: PageKind): Promise<boolean> {
  const r = await db.query(
    `INSERT INTO fb_page_post (day, kind, status) VALUES ($1, $2, 'running')
     ON CONFLICT (day) DO UPDATE SET kind = EXCLUDED.kind, status = 'running', detail = NULL, updated_at = now()
       WHERE fb_page_post.status IN ('failed', 'skipped')
          OR (fb_page_post.status = 'running' AND fb_page_post.updated_at < now() - interval '15 minutes')
     RETURNING day`,
    [day, kind],
  );
  return (r.rowCount ?? 0) > 0;
}

async function finishDay(
  db: Pool, day: string, f: { status: string; kind?: PageKind; postId?: string | null; commentId?: string | null; listingIds?: number[]; detail?: string | null },
): Promise<void> {
  await db.query(
    `UPDATE fb_page_post SET status = $2, kind = coalesce($3, kind), post_id = $4, comment_id = $5,
       listing_ids = coalesce($6::int[], listing_ids), detail = $7, updated_at = now() WHERE day = $1`,
    [day, f.status, f.kind ?? null, f.postId ?? null, f.commentId ?? null, f.listingIds ?? null, f.detail?.slice(0, 500) ?? null],
  );
}

const why = (w: GraphWrite) => (w.ok ? "" : `${w.code ?? "?"} ${w.message}`);
export const postUrl = (postId: string) => `https://www.facebook.com/${postId}`;

export type PostResult = {
  status: "posted" | "failed" | "skipped" | "busy";
  kind: PageKind;
  postId?: string;
  commentId?: string | null;
  reason?: string;
};

/** The day's Page post, start to end. Never throws for Facebook trouble: the result (and the admin chat) says why. */
export async function runPagePost(
  db: Pool, g: Graph, o: { day: string; kind: PageKind; verify: VerifyFn; notify: Notify; fetch?: typeof fetch },
): Promise<PostResult> {
  if (!(await claimDay(db, o.day, o.kind))) return { status: "busy", kind: o.kind, reason: "already posted today (or a run is on it)" };
  let built: Awaited<ReturnType<typeof buildPagePost>>;
  try {
    built = await buildPagePost(db, o);
  } catch (err: any) {
    const reason = String(err?.message ?? err);
    await finishDay(db, o.day, { status: "failed", detail: reason });
    await o.notify(`Pagina FB: postarea de azi n-a ieșit (${reason}).`);
    return { status: "failed", kind: o.kind, reason };
  }
  const c = built.content;
  if (!c) {
    await finishDay(db, o.day, { status: "skipped", detail: built.reason });
    await o.notify(`Pagina FB: azi nu postez, ${built.reason}.`);
    return { status: "skipped", kind: o.kind, reason: built.reason };
  }
  if (!g.post) throw new Error("graph client can't write");
  const photo = await g.post(`${g.pageId}/photos`, {
    source: new Blob([new Uint8Array(c.image)], { type: "image/png" }), message: c.text, published: "true",
  });
  if (!photo.ok) {
    const reason = `photos: ${why(photo)}`;
    await finishDay(db, o.day, { status: "failed", kind: c.kind, detail: reason });
    await o.notify([
      `Pagina FB: n-am putut posta (${isPermissionError(photo) ? "tokenul n-are pages_manage_posts sau a expirat" : reason}).`,
      "Textul, dacă vrei să-l pui de mână:", "", c.text, ...(c.comment ? ["", "Primul comentariu:", c.comment] : []),
    ].join("\n"));
    return { status: "failed", kind: c.kind, reason };
  }
  const postId: string = photo.data.post_id ?? `${g.pageId}_${photo.data.id}`;
  let commentId: string | null = null;
  let detail: string | null = null;
  if (c.comment) {
    const cm = await g.post(`${postId}/comments`, { message: c.comment });
    if (cm.ok) commentId = cm.data.id ?? null;
    else {
      detail = `comment: ${why(cm)}`;
      await o.notify(`Pagina FB: postarea e sus (${postUrl(postId)}), dar comentariul cu linkuri n-a mers (${why(cm)}). Pune-l de mână:\n\n${c.comment}`);
    }
  }
  await finishDay(db, o.day, { status: "posted", kind: c.kind, postId, commentId, listingIds: c.listingIds, detail });
  if (!detail) await o.notify(`Pagina FB: postat (${c.kind}). ${postUrl(postId)}`);
  return { status: "posted", kind: c.kind, postId, commentId };
}

// ── comments ──

export type PageComment = { id: string; postId: string; permalink: string | null; message: string; created: string; from: { id?: string; name?: string } | null; pageAnswered: boolean };

const COMMENT_FIELDS =
  "id,permalink_url,comments.limit(50){id,message,created_time,from,comments.limit(25){from}}";

/** Top-level comments on the Page's posts of the last week; null when Graph doesn't answer. */
export async function pageComments(g: Graph, now: Date): Promise<PageComment[] | null> {
  const since = String(Math.floor(now.getTime() / 1000) - 7 * 86_400);
  const r = await g.get(`${g.pageId}/published_posts`, { since, fields: COMMENT_FIELDS, limit: "25" });
  if (!Array.isArray(r?.data)) return null;
  const out: PageComment[] = [];
  for (const p of r.data) {
    for (const c of p?.comments?.data ?? []) {
      if (typeof c?.id !== "string" || typeof c?.message !== "string") continue;
      const replies: any[] = c?.comments?.data ?? [];
      out.push({
        id: c.id, postId: String(p.id), permalink: typeof p.permalink_url === "string" ? p.permalink_url : null,
        message: c.message, created: String(c.created_time ?? ""), from: c.from ?? null,
        pageAnswered: replies.some((x) => x?.from?.id === g.pageId),
      });
    }
  }
  return out;
}

/** Worth answering as the Page on its own: a clear search, not someone offering a flat. */
export const isClearRequest = (text: string) => !!readSearch(text)?.full && !ownerIntent(text);

export type CommentsResult = { ok: boolean; seen: number; replied: number; proposed: number; skipped: number; reason?: string };

async function record(db: Pool, c: PageComment, action: string, replyId: string | null, results: number | null): Promise<void> {
  await db.query(
    `INSERT INTO fb_page_comment (comment_id, post_id, action, reply_id, message, results)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (comment_id) DO NOTHING`,
    [c.id, c.postId, action, replyId, c.message.slice(0, 1000), results],
  );
}

/** New comments on the Page: replies to clear requests, the rest to the admin chat. */
export async function runPageComments(
  db: Pool, g: Graph,
  o: { day: string; now: Date; verify: VerifyFn; notify: Notify; autoReply: boolean; maxReplies?: number },
): Promise<CommentsResult> {
  const res: CommentsResult = { ok: true, seen: 0, replied: 0, proposed: 0, skipped: 0 };
  const all = await pageComments(g, o.now);
  if (!all) return { ...res, ok: false, reason: "published_posts n/a (token without pages_read_engagement / pages_read_user_content?)" };
  if (!all.length) return res;
  const done = new Set(
    (await db.query("SELECT comment_id FROM fb_page_comment WHERE comment_id = ANY($1)", [all.map((c) => c.id)])).rows.map((r: any) => r.comment_id),
  );
  const oldest = o.now.getTime() - COMMENT_MAX_AGE_H * 3_600_000;
  let writeBlocked = false;
  for (const c of all) {
    if (done.has(c.id)) continue;
    res.seen++;
    const mine = c.from?.id === g.pageId;
    const old = !(Date.parse(c.created) >= oldest);
    if (mine || old || c.pageAnswered) {
      await record(db, c, "skipped", null, null);
      res.skipped++;
      continue;
    }
    const clear = isClearRequest(c.message);
    const r = clear ? await replyFor(db, c.message, { day: o.day, verify: o.verify, variant: REPLY_VARIANT }) : null;
    if (r) await logReplyQuery(db, queryLogRow(c.message, r, REPLY_VARIANT));
    if (r && r.results > 0 && o.autoReply && !writeBlocked && g.post && res.replied < (o.maxReplies ?? MAX_REPLIES)) {
      const w = await g.post(`${c.id}/comments`, { message: r.text });
      if (w.ok) {
        await record(db, c, "replied", w.data?.id ?? null, r.results);
        res.replied++;
        continue;
      }
      if (isPermissionError(w)) writeBlocked = true;
    }
    const link = c.permalink ?? postUrl(c.postId);
    const proposal = r && r.results > 0
      ? `Răspuns propus (linkuri verificate acum):\n${r.text}`
      : clear
        ? "Nu am găsit nimic verificat pentru cererea asta. Poți răspunde că acum nu e nimic potrivit și că mai căutăm."
        : "Nu pare o cerere de chirie: răspunde tu dacă e cazul.";
    const sent = await o.notify([`Comentariu nou pe Pagină${c.from?.name ? ` (${c.from.name})` : ""}:`, `«${c.message.slice(0, 500)}»`, link, "", proposal].join("\n"));
    await record(db, c, sent ? "proposed" : "skipped", null, r?.results ?? null);
    if (sent) res.proposed++;
    else res.skipped++;
  }
  if (writeBlocked) res.reason = "replies refused: token without pages_manage_engagement?";
  return res;
}

// ── insights ──

export type DayInsights = { date: string; reach: number | null; views: number | null; engagements: number | null; follows: number | null; unfollows: number | null };

const INSIGHT_METRICS = {
  reach: "page_total_media_view_unique",
  views: "page_media_view",
  engagements: "page_post_engagements",
  follows: "page_daily_follows_unique",
  unfollows: "page_daily_unfollows_unique",
} as const;

/** The newest complete day of a daily metric: its value and the day it covers (end_time minus one day). */
export function lastDaily(r: any): { date: string; value: number } | null {
  const values = r?.data?.[0]?.values;
  if (!Array.isArray(values)) return null;
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i];
    const end = Date.parse(v?.end_time);
    if (typeof v?.value === "number" && Number.isFinite(v.value) && Number.isFinite(end)) {
      return { date: new Date(end - 86_400_000).toISOString().slice(0, 10), value: Math.max(0, Math.round(v.value)) };
    }
  }
  return null;
}

/** Yesterday's Page Insights into fb_insights_daily; null when Insights don't answer at all (no read_insights). */
export async function snapshotInsights(db: Pool, g: Graph, now: Date): Promise<DayInsights | null> {
  const until = Math.floor(now.getTime() / 1000);
  const window = { period: "day", since: String(until - 3 * 86_400), until: String(until) };
  const got: Partial<Record<keyof typeof INSIGHT_METRICS, { date: string; value: number } | null>> = {};
  for (const [k, metric] of Object.entries(INSIGHT_METRICS) as [keyof typeof INSIGHT_METRICS, string][]) {
    got[k] = lastDaily(await g.get(`${g.pageId}/insights`, { metric, ...window }));
  }
  const dates = Object.values(got).filter(Boolean).map((v) => v!.date).sort();
  if (!dates.length) return null;
  const date = dates.at(-1)!;
  const val = (k: keyof typeof INSIGHT_METRICS) => (got[k]?.date === date ? got[k]!.value : null);
  const row: DayInsights = { date, reach: val("reach"), views: val("views"), engagements: val("engagements"), follows: val("follows"), unfollows: val("unfollows") };
  await db.query(
    `INSERT INTO fb_insights_daily (date, reach, views, engagements, follows, unfollows) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (date) DO UPDATE SET reach = coalesce(EXCLUDED.reach, fb_insights_daily.reach),
       views = coalesce(EXCLUDED.views, fb_insights_daily.views),
       engagements = coalesce(EXCLUDED.engagements, fb_insights_daily.engagements),
       follows = coalesce(EXCLUDED.follows, fb_insights_daily.follows),
       unfollows = coalesce(EXCLUDED.unfollows, fb_insights_daily.unfollows), created_at = now()`,
    [row.date, row.reach, row.views, row.engagements, row.follows, row.unfollows],
  );
  return row;
}
