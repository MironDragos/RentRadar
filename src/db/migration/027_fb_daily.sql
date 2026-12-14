-- 027_fb_daily.sql: the Facebook Page's follower count, once a day (GET /cron/fb-snapshot),
-- so the weekly summary (npm run fb:stats, GET /cron/fb-weekly) can show the change. Safe to re-run.
CREATE TABLE IF NOT EXISTS public.fb_daily (
  date DATE PRIMARY KEY,
  followers INTEGER NOT NULL CHECK (followers >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Only the server reads and writes it.
ALTER TABLE public.fb_daily ENABLE ROW LEVEL SECURITY;
