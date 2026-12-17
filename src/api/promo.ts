// POST /v2/promo/click: a visit to a listing page from one of our tracked links
// (?src=fb-preturimici-1412). The site sends it with navigator.sendBeacon, so the
// body arrives as text/plain JSON (no CORS preflight); plain JSON works too.
import { createHash } from "node:crypto";
import express, { Router } from "express";
import type { Pool } from "pg";

export const SRC = /^[a-z0-9-]{1,64}$/;
/** The same person, listing and src count once in this window. */
export const DEDUPE_MINUTES = 30;

/** Crawlers, link previews and headless browsers: never counted as clicks. */
export const BOT_UA =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|facebookcatalog|meta-externalagent|headless|lighthouse|phantom|python-requests|curl|wget|httpclient|go-http/i;

export const isBotUA = (ua: string) => ua.trim() === "" || BOT_UA.test(ua);

export const uaHash = (ua: string, ip: string) =>
  createHash("sha256").update(`${ua}\n${ip}`).digest("hex").slice(0, 32);

/** Saves a click unless the same one was saved in the last 30 minutes. True when saved. */
export async function recordClick(db: Pool, listingId: number, src: string, hash: string): Promise<boolean> {
  const r = await db.query(
    `INSERT INTO promo_click (listing_id, src, ua_hash)
     SELECT $1, $2, $3
     WHERE EXISTS (SELECT 1 FROM listing WHERE id = $1)
       AND NOT EXISTS (SELECT 1 FROM promo_click WHERE listing_id = $1 AND src = $2 AND ua_hash = $3
                        AND created_at > now() - make_interval(mins => $4))`,
    [listingId, src, hash, DEDUPE_MINUTES],
  );
  return (r.rowCount ?? 0) > 0;
}

export function promoRouter(db: () => Pool): Router {
  const r = Router();
  r.post("/click", express.text({ type: "text/plain", limit: "1kb" }), async (req, res) => {
    res.set("Cache-Control", "no-store");
    let body: any = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch { body = null; }
    }
    const id = Number(body?.listing_id);
    const src = typeof body?.src === "string" ? body.src.trim().toLowerCase() : "";
    if (!Number.isInteger(id) || id <= 0 || !SRC.test(src)) {
      res.status(400).json({ error: "bad_request" });
      return;
    }
    const ua = String(req.headers["user-agent"] ?? "");
    if (isBotUA(ua)) {
      res.status(200).json({ saved: false });
      return;
    }
    const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0]!.trim();
    try {
      const saved = await recordClick(db(), id, src, uaHash(ua, ip));
      res.status(saved ? 201 : 200).json({ saved });
    } catch (err: any) {
      console.error("promo click failed:", err?.message ?? err);
      res.status(500).json({ error: "failed" });
    }
  });
  return r;
}
