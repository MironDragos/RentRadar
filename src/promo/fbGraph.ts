// The few Facebook Graph API reads the weekly summary needs. Every function answers
// null on any error (no token, expired token, missing permission, network, odd JSON):
// the summary then prints "n/a" and never fails.
//
// Env: FB_PAGE_ID, FB_PAGE_TOKEN (a long-lived Page token with pages_read_engagement
// and read_insights, see README), FB_GRAPH_VERSION (optional, default below).
// Deprecated metrics (page_impressions, post_impressions*) are not used.

export const DEFAULT_GRAPH_VERSION = "v23.0";

export type Graph = {
  /** GET /{path}?{params}; null on any error. The token goes in a header, never in the URL. */
  get(path: string, params?: Record<string, string>): Promise<any | null>;
  pageId: string;
};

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
  };
}

/** The Page's followers_count, or null. */
export async function followers(g: Graph | null): Promise<number | null> {
  const r = await g?.get(g.pageId, { fields: "followers_count" });
  return Number.isInteger(r?.followers_count) ? r.followers_count : null;
}

export type PostTotals = {
  posts: number; reactions: number; comments: number; shares: number;
  /** Sum of post_media_view over the posts that report it; null when none does. */
  views: number | null;
};

/** Reactions, comments, shares (and post_media_view, when available) of the Page's posts since `since`. */
export async function postTotals(g: Graph | null, since: Date): Promise<PostTotals | null> {
  if (!g) return null;
  const r = await g.get(`${g.pageId}/posts`, {
    since: String(Math.floor(since.getTime() / 1000)),
    fields: "id,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)",
    limit: "100",
  });
  if (!Array.isArray(r?.data)) return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const t: PostTotals = { posts: r.data.length, reactions: 0, comments: 0, shares: 0, views: null };
  for (const p of r.data) {
    t.reactions += n(p?.reactions?.summary?.total_count);
    t.comments += n(p?.comments?.summary?.total_count);
    t.shares += n(p?.shares?.count);
    const v = await g.get(`${p.id}/insights`, { metric: "post_media_view" });
    const value = v?.data?.[0]?.values?.[0]?.value;
    if (typeof value === "number") t.views = (t.views ?? 0) + value;
  }
  return t;
}
