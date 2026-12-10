-- 022_cleanup.sql — drops what nothing reads any more, and shrinks
-- listing_card and scrape_failure. Safe to re-run.

-- Bot v1 tables (016 kept them for their data; v2 never used them).
DROP TABLE IF EXISTS public.tg_sent;
DROP TABLE IF EXISTS public.tg_alert;

-- Daily stats snapshot: only the removed v1 /stats route read it;
-- zone_daily_stats replaced it. pg_cron exists on Supabase, not in tests.
DO $$
BEGIN
  -- Dynamic SQL: a plain reference to cron.job fails to plan where pg_cron is absent.
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE $q$SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'daily-stats-snapshot'$q$;
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.insert_daily_stats();
DROP TABLE IF EXISTS public.stats_history;
DROP VIEW IF EXISTS public.avgvanzareprice;

-- listing_card keeps what its readers need, not every ad ever seen:
--   active ads;
--   ads seen in the last 30 days (tg_watch "gone" checks, the channel's
--   two-week medians, detail pages of recently closed ads);
--   apartments first seen in the last 90 days (the market page's
--   "new per day" chart, TREND_DAYS in src/api/market.ts).
-- Older ads: the API answers 410 (src/api/v2.ts).
CREATE OR REPLACE FUNCTION public.refresh_listing_card() RETURNS void
LANGUAGE sql AS $$
  DELETE FROM public.listing_card;
  INSERT INTO public.listing_card
    SELECT * FROM public.listing_enriched
    WHERE active OR last_check >= CURRENT_DATE - 30
       OR (canonical_id IS NULL AND first_seen >= CURRENT_DATE - 90);
  SELECT public.refresh_listing_similar();
$$;

-- Same rule now, without waiting for the nightly rebuild.
DELETE FROM public.listing_card
WHERE NOT (active OR last_check >= CURRENT_DATE - 30
           OR (canonical_id IS NULL AND first_seen >= CURRENT_DATE - 90));

-- scrape_failure: a short excerpt instead of the whole ad JSON; 14 days kept
-- (runScrape deletes older rows after each run).
ALTER TABLE public.scrape_failure ADD COLUMN IF NOT EXISTS excerpt TEXT;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'scrape_failure' AND column_name = 'raw') THEN
    UPDATE public.scrape_failure SET excerpt = left(raw::text, 500) WHERE raw IS NOT NULL;
    ALTER TABLE public.scrape_failure DROP COLUMN raw;
  END IF;
END $$;
DELETE FROM public.scrape_failure WHERE created_at < now() - interval '14 days';
