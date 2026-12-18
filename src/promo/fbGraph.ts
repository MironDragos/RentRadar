// The few Facebook Graph API reads the weekly summary needs. Every function answers
// null on any error (no token, expired token, missing permission, network, odd JSON):
// the summary then prints "n/a" and never fails.
//
// Env: FB_PAGE_ID, FB_PAGE_TOKEN (a long-lived Page token with pages_read_engagement
// and read_insights, see README), FB_GRAPH_VERSION (optional, default below).
//
// Metrics (checked against Meta's docs, Dec 2026): page_fans, page_impressions*,
// post_impressions* and page_posts_impressions* are gone (Nov 2025 / Jun 2025); their
// replacements are page_follows, page_media_view, page_total_media_view_unique,
// post_media_view, post_total_media_view_unique. Each metric is asked for on its own
// where possible, so one that Meta retires later only blanks its own figure.

export const DEFAULT_GRAPH_VERSION = "v23.0";

export type Graph = {
  /** GET /{path}?{params}; null on any error. The token goes in a header, never in the URL. */
  get(path: string, params?: Record<string, string>): Promise<any | null>;
  /**
   * POST /{path} as multipart form (strings, or a Blob for an image). Never throws: the
   * answer says what Meta said. Optional so read-only fakes in tests stay valid.
   */
  post?(path: string, form: Record<string, string | Blob>): Promise<GraphWrite>;
  pageId: string;
};

/** A write's outcome. `code` is Meta's error code (190 bad token, 10 / 200-299 missing permission). */
export type GraphWrite = { ok: boolean; data?: any; code?: number | null; message?: string };

/** True when Meta refused for a token or permission reason (not worth retrying until the token changes). */
export const isPermissionError = (w: GraphWrite) =>
  !w.ok && typeof w.code === "number" && (w.code === 10 || w.code === 190 || w.code === 3 || (w.code >= 200 && w.code < 300));

/** A Graph client from env, or null when FB_PAGE_ID / FB_PAGE_TOKEN aren't set. */
export function graphFromEnv(fetchImpl: typeof fetch = fetch, env = process.env): Graph | null {
  const pageId = env.FB_PAGE_ID?.trim();
  const token = env.FB_PAGE_TOKEN?.trim();
  if (!pageId || !token) return null;
  const version = env.FB_GRAPH_VERSION?.trim() || DEFAULT_GRAPH_VERSION;
  return {
    pageId,
    async get(path, params = {}) {
      try {
        const url = `https://graph.facebook.com/${version}/${path}?${new URLSearchParams(params)}`;
        const res = await fetchImpl(url, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) return null;
        const body = await res.json();
        return body && typeof body === "object" && !("error" in body) ? body : null;
      } catch {
        return null;
      }
    },
    async post(path, form) {
      try {
        const body = new FormData();
        for (const [k, v] of Object.entries(form)) {
          if (typeof v === "string") body.append(k, v);
          else body.append(k, v, "image.png");
        }
        const res = await fetchImpl(`https://graph.facebook.com/${version}/${path}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body,
          signal: AbortSignal.timeout(30_000),
        });
        const data: any = await res.json().catch(() => null);
        if (res.ok && data && typeof data === "object" && !("error" in data)) return { ok: true, data };
        const e = data?.error;
        // Meta's message only (never the request: the token is in a header, but stay safe).
        return { ok: false, code: Number.isInteger(e?.code) ? e.code : null, message: String(e?.message ?? `http_${res.status}`).slice(0, 300) };
      } catch (err: any) {
        return { ok: false, code: null, message: String(err?.name === "TimeoutError" ? "timeout" : err?.message ?? err).slice(0, 300) };
      }
    },
  };
}

/** The Page's followers: the followers_count field, else the last page_follows value; null when neither answers. */
export async function followers(g: Graph | null): Promise<number | null> {
  if (!g) return null;
  const r = await g.get(g.pageId, { fields: "followers_count" });
  if (Number.isInteger(r?.followers_count)) return r.followers_count;
  const v = lastValue(await g.get(`${g.pageId}/insights`, { metric: "page_follows" }));
  return typeof v === "number" && Number.isInteger(v) ? v : null;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The newest value of the first metric in an insights answer (numbers only), or null. */
export function lastValue(r: any): number | null {
  const values = r?.data?.[0]?.values;
  if (!Array.isArray(values)) return null;
  for (let i = values.length - 1; i >= 0; i--) if (finite(values[i]?.value)) return values[i].value;
  return null;
}

/** The sum of a metric's daily values in an insights answer, or null when there are none. */
export function sumValues(r: any): number | null {
  const values = r?.data?.[0]?.values;
  if (!Array.isArray(values)) return null;
  const nums = values.map((v: any) => v?.value).filter(finite);
  return nums.length ? nums.reduce((a: number, b: number) => a + b, 0) : null;
}

/** A value that may be a number or an object of counts (post_reactions_by_type_total): its total. */
const total = (v: unknown): number | null =>
  finite(v) ? v : v && typeof v === "object" ? Object.values(v).filter(finite).reduce((a, b) => a + b, 0) : null;

export type PageWeek = {
  /** page_daily_follows_unique, summed over the days. */
  follows: number | null;
  /** page_daily_unfollows_unique, summed over the days. */
  unfollows: number | null;
  /** page_total_media_view_unique over the week (people reached). */
  reach: number | null;
  /** page_media_view, summed over the days. */
  views: number | null;
  /** page_post_engagements, summed over the days. */
  engagements: number | null;
};

const unix = (d: Date) => String(Math.floor(d.getTime() / 1000));

/** The Page's week from Insights, metric by metric; each one that fails is null. Null without a client. */
export async function pageWeek(g: Graph | null, since: Date, until: Date): Promise<PageWeek | null> {
  if (!g) return null;
  const window = { since: unix(since), until: unix(until) };
  const daily = async (metric: string) => sumValues(await g.get(`${g.pageId}/insights`, { metric, period: "day", ...window }));
  // A week's unique reach isn't the sum of the days: ask for period=week, take the newest.
  const weekly = async (metric: string) => lastValue(await g.get(`${g.pageId}/insights`, { metric, period: "week", ...window }));
  return {
    follows: await daily("page_daily_follows_unique"),
    unfollows: await daily("page_daily_unfollows_unique"),
    reach: await weekly("page_total_media_view_unique"),
    views: await daily("page_media_view"),
    engagements: await daily("page_post_engagements"),
  };
}

export type PostWeek = {
  id: string;
  /** ISO time from Graph. */
  created: string;
  /** The post's first line, at most 40 characters. */
  title: string;
  reactions: number; comments: number; shares: number;
  /** post_total_media_view_unique, post_media_view, post_clicks; null when Insights don't answer. */
  reach: number | null; views: number | null; clicks: number | null;
};

const POST_FIELDS = "id,created_time,message,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)";
const POST_METRICS = ["post_total_media_view_unique", "post_media_view", "post_clicks"] as const;

/** "Piața chiriilor în Chișinău, săptămâna..." → its first line, cut to 40 characters. */
export function postTitle(message: unknown): string {
  const first = typeof message === "string" ? message.split("\n").find((l) => l.trim())?.trim() ?? "" : "";
  return first.length > 40 ? `${first.slice(0, 39).trimEnd()}…` : first;
}

/**
 * The Page's posts since `since`, newest first, each with reactions, comments, shares
 * and (when Insights answer) reach, views and link clicks. Null when the post list fails.
 */
export async function weekPosts(g: Graph | null, since: Date): Promise<PostWeek[] | null> {
  if (!g) return null;
  const params = { since: unix(since), fields: POST_FIELDS, limit: "100" };
  // published_posts is the documented edge for the Page's own posts; /posts is the older one.
  const r = (await g.get(`${g.pageId}/published_posts`, params)) ?? (await g.get(`${g.pageId}/posts`, params));
  if (!Array.isArray(r?.data)) return null;
  const n = (v: unknown) => (finite(v) ? v : 0);
  const out: PostWeek[] = [];
  for (const p of r.data) {
    if (typeof p?.id !== "string") continue;
    const post: PostWeek = {
      id: p.id, created: typeof p.created_time === "string" ? p.created_time : "", title: postTitle(p.message),
      reactions: n(p?.reactions?.summary?.total_count), comments: n(p?.comments?.summary?.total_count), shares: n(p?.shares?.count),
      reach: null, views: null, clicks: null,
    };
    // All three in one call; if Meta refuses one of them, each on its own.
    const all = await g.get(`${p.id}/insights`, { metric: POST_METRICS.join(",") });
    const byName = new Map<string, number | null>();
    if (Array.isArray(all?.data)) for (const m of all.data) byName.set(m?.name, total(m?.values?.at(-1)?.value));
    else for (const metric of POST_METRICS) byName.set(metric, total((await g.get(`${p.id}/insights`, { metric }))?.data?.[0]?.values?.at(-1)?.value));
    post.reach = byName.get("post_total_media_view_unique") ?? null;
    post.views = byName.get("post_media_view") ?? null;
    post.clicks = byName.get("post_clicks") ?? null;
    out.push(post);
  }
  return out.sort((a, b) => b.created.localeCompare(a.created));
}

/** Interactions on a post: reactions, comments and shares. */
export const interactions = (p: PostWeek) => p.reactions + p.comments + p.shares;

export type PostTotals = {
  posts: number; reactions: number; comments: number; shares: number;
  /** Sums over the posts that report it; null when none does. */
  reach: number | null; views: number | null; clicks: number | null;
};

/** The week's posts added up. */
export function postTotals(posts: PostWeek[]): PostTotals {
  const add = (k: "reach" | "views" | "clicks") =>
    posts.some((p) => p[k] !== null) ? posts.reduce((t, p) => t + (p[k] ?? 0), 0) : null;
  return {
    posts: posts.length,
    reactions: posts.reduce((t, p) => t + p.reactions, 0),
    comments: posts.reduce((t, p) => t + p.comments, 0),
    shares: posts.reduce((t, p) => t + p.shares, 0),
    reach: add("reach"), views: add("views"), clicks: add("clicks"),
  };
}
