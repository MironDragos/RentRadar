-- 010_scraped_at.sql — incremental nightly scrape. Safe to re-run.
-- The nightly run now opens an ad's page only when it is new, its list price
-- changed, or its weekly full read is due. scraped_at is when the ad's page
-- was last fully read; last_check stays "seen on the list".

ALTER TABLE public.listing ADD COLUMN IF NOT EXISTS scraped_at timestamptz;

-- Ads read on 2026-12-03 went through the current parser (photos, map point);
-- older ones are read again, oldest first, as part of the weekly cycle.
UPDATE public.listing SET scraped_at = last_check::timestamptz
WHERE scraped_at IS NULL AND last_check >= DATE '2026-12-03';

ALTER TABLE public.scrape_run ADD COLUMN IF NOT EXISTS plan jsonb;
ALTER TABLE public.scrape_run ADD COLUMN IF NOT EXISTS timed_out boolean NOT NULL DEFAULT false;
