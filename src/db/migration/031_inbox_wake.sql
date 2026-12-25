-- 031_inbox_wake.sql: the clock and the memory of GET /inbox-wake (src/api/inboxWake.ts):
-- every 5 minutes Supabase asks the API whether a private message waits for an answer.
-- Only adds a table, an extension and a cron job; safe to re-run.
CREATE TABLE IF NOT EXISTS public.inbox_wake (
  -- one row only
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- shared by the cron job below and the API; made here, never copied by hand
  secret TEXT NOT NULL DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  -- the pull request the Claude thread watches; NULL = off
  pr INTEGER,
  -- ids of the messages already signalled and still unanswered
  signalled TEXT[] NOT NULL DEFAULT '{}',
  checked_at TIMESTAMPTZ,
  -- what the last check found, for debugging; never a name or a message
  status TEXT
);
INSERT INTO public.inbox_wake (id) VALUES (1) ON CONFLICT DO NOTHING;

-- The row holds a secret: closed to Supabase's public REST API.
ALTER TABLE public.inbox_wake ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.inbox_wake FROM anon, authenticated;
  END IF;
END $$;

-- pg_cron and pg_net exist on Supabase, not in tests. 06-20 UTC covers 9:00-22:55 in
-- Chișinău in summer and winter; the API ignores the calls outside its hours.
DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net') THEN
    CREATE EXTENSION IF NOT EXISTS pg_net;
    PERFORM cron.schedule('inbox-wake', '*/5 6-20 * * *', $q$
      SELECT net.http_get(
        url := 'https://rentradar-api.vercel.app/inbox-wake',
        headers := jsonb_build_object('Authorization', 'Bearer ' || secret),
        timeout_milliseconds := 30000)
      FROM public.inbox_wake WHERE pr IS NOT NULL
    $q$);
  END IF;
END $$;
