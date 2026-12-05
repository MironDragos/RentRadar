-- 019_tg_watch.sql — "Urmărește": apartments a person follows in the bot.
-- listing_id is the apartment's own row (canonical); the nightly check moves it
-- to an active copy when that row goes away. Safe to re-run.
CREATE TABLE IF NOT EXISTS public.tg_watch (
  chat_id BIGINT NOT NULL REFERENCES public.tg_user (chat_id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL REFERENCES public.listing (id) ON DELETE CASCADE,
  price_at_watch NUMERIC NOT NULL,
  -- The price last told to the person (or seen, when it went up): drops are measured from here.
  last_notified_price NUMERIC NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, listing_id)
);
CREATE INDEX IF NOT EXISTS tg_watch_listing ON public.tg_watch (listing_id);
-- Only the server (service role) reads and writes it.
ALTER TABLE public.tg_watch ENABLE ROW LEVEL SECURITY;
