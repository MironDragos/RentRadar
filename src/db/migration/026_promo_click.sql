-- 026_promo_click.sql — clicks on our tracked links (?src=fb-<group>-<ddmm>) to a
-- listing page. Written by POST /v2/promo/click (src/api/promo.ts). Safe to re-run.
--
-- ua_hash: sha256 of the visitor's user agent and IP, cut to 32 hex chars: enough
-- to count one person once (same listing and src within 30 minutes), and nothing
-- that identifies them.
CREATE TABLE IF NOT EXISTS public.promo_click (
  id BIGSERIAL PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES public.listing(id) ON DELETE CASCADE,
  src TEXT NOT NULL CHECK (src ~ '^[a-z0-9-]{1,64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ua_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS promo_click_dedupe ON public.promo_click (listing_id, src, ua_hash, created_at);
CREATE INDEX IF NOT EXISTS promo_click_created ON public.promo_click (created_at);
-- Only the server reads and writes it.
ALTER TABLE public.promo_click ENABLE ROW LEVEL SECURITY;
