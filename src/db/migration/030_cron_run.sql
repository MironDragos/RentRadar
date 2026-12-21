-- 030_cron_run.sql: one row per Vercel cron call (src/api/cron.ts), so we can see what ran
-- and what failed: Vercel's Hobby plan keeps request logs for one hour only.
-- Only adds a table and an index; safe to re-run.
CREATE TABLE IF NOT EXISTS public.cron_run (
  id BIGSERIAL PRIMARY KEY,
  -- the path with its query, e.g. /fb-comments?h=16
  name TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  -- HTTP status of the answer (null while running or if the function died)
  status INTEGER,
  -- short summary of the JSON answer: reason, error, sent/posted flags
  detail TEXT
);

CREATE INDEX IF NOT EXISTS cron_run_name_started_idx ON public.cron_run (name, started_at DESC);
