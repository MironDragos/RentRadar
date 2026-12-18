-- 029_fb_page_auto.sql: the Facebook Page run from Vercel crons (src/promo/pageAuto.ts),
-- without the Mac. Only adds tables and an index; safe to re-run.
--
-- fb_page_post:      one row per Chișinău day the cron posted (or tried to) on the Page:
--   which post, which listings (never posted twice within 30 days), the first comment.
-- fb_page_comment:   every comment on the Page's posts the cron has handled, so it is
--   answered or forwarded once: replied (as the Page), proposed (to the Telegram admin
--   chat), skipped (ours, too old, or nothing to do).
-- fb_insights_daily: the Page's daily Insights (reach, views, engagements, follows), next
--   to fb_daily's follower count.
CREATE TABLE IF NOT EXISTS public.fb_page_post (
  day DATE PRIMARY KEY,
  -- piata | sfat | links | nolinks
  kind TEXT NOT NULL,
  -- running | posted | failed | skipped
  status TEXT NOT NULL,
  post_id TEXT,
  comment_id TEXT,
  listing_ids INTEGER[] NOT NULL DEFAULT '{}',
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fb_page_comment (
  comment_id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  -- replied | proposed | skipped
  action TEXT NOT NULL,
  reply_id TEXT,
  message TEXT,
  results INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fb_page_comment_created ON public.fb_page_comment (created_at);

CREATE TABLE IF NOT EXISTS public.fb_insights_daily (
  date DATE PRIMARY KEY,
  reach INTEGER CHECK (reach >= 0),
  views INTEGER CHECK (views >= 0),
  engagements INTEGER CHECK (engagements >= 0),
  follows INTEGER CHECK (follows >= 0),
  unfollows INTEGER CHECK (unfollows >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Only the server reads and writes them.
ALTER TABLE public.fb_page_post ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fb_page_comment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fb_insights_daily ENABLE ROW LEVEL SECURITY;
