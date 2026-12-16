-- 028_fb_measure.sql: measurement for the Facebook campaign experiment. Only adds
-- tables and indexes; safe to re-run.
--
-- tg_channel_daily: the Telegram channel's subscriber count once a day (GET /cron/fb-snapshot,
--   Bot API getChatMemberCount on TELEGRAM_CHANNEL_ID), for the weekly change.
-- fb_reply_query:   one row per `npm run fb:reply` run: the request as typed, what was read
--   from it, and how many listings came back (0 = "nimic potrivit").
-- fb_group_post:    a group post recorded by hand (`npm run fb:log`): Facebook doesn't let a
--   Page read group insights, so views, comments and reactions are copied from the post.
CREATE TABLE IF NOT EXISTS public.tg_channel_daily (
  date DATE PRIMARY KEY,
  subscribers INTEGER NOT NULL CHECK (subscribers >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fb_reply_query (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  query TEXT NOT NULL,
  -- r: monthly rent, d: daily rent, s: flat sale, h: house sale; null when nothing was read.
  svc TEXT,
  zones TEXT[],
  -- 0 = any, 1-3, 4 = 4 or more, 5 = garsonieră (src/telegram/search.ts STUDIO).
  rooms INTEGER,
  max_price INTEGER,
  results INTEGER NOT NULL CHECK (results >= 0),
  variant TEXT CHECK (variant ~ '^[a-z][a-z0-9]{0,19}$')
);
CREATE INDEX IF NOT EXISTS fb_reply_query_created ON public.fb_reply_query (created_at);

CREATE TABLE IF NOT EXISTS public.fb_group_post (
  id BIGSERIAL PRIMARY KEY,
  posted_on DATE NOT NULL,
  group_slug TEXT NOT NULL CHECK (group_slug ~ '^[a-z0-9]{2,40}$'),
  variant TEXT CHECK (variant ~ '^[a-z][a-z0-9]{0,19}$'),
  views INTEGER CHECK (views >= 0),
  comments INTEGER CHECK (comments >= 0),
  reactions INTEGER CHECK (reactions >= 0),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fb_group_post_posted ON public.fb_group_post (posted_on);

-- Only the server reads and writes them.
ALTER TABLE public.tg_channel_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fb_reply_query ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fb_group_post ENABLE ROW LEVEL SECURITY;
