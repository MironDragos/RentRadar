-- 005_phase1.sql — Phase 1 data quality (see docs/superpowers/specs/2026-12-02-phase1-data-quality.md)
-- Safe to re-run: every statement is idempotent.

ALTER TABLE public.listing
  ADD COLUMN IF NOT EXISTS price_original NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS currency VARCHAR(3),
  ADD COLUMN IF NOT EXISTS canonical_id INTEGER REFERENCES public.listing(id),
  ADD COLUMN IF NOT EXISTS property_kind VARCHAR(16) NOT NULL DEFAULT 'apartment',
  ADD COLUMN IF NOT EXISTS city TEXT;

CREATE INDEX IF NOT EXISTS idx_listing_canonical_id ON public.listing (canonical_id);

-- City backfill: Chișinău sectors and the suburbs inside the municipality.
UPDATE public.listing
SET city = CASE
  WHEN zone IN (
    'Centru', 'Botanica', 'Buiucani', 'Râșcani', 'Rîșcani', 'Ciocana',
    'Telecentru', 'Poșta Veche', 'Durlești', 'Codru', 'Sculeni', 'Dumbrava',
    'Stăuceni', 'Cricova', 'Ciorescu', 'Aeroport', 'Ghidighici', 'Bacioi',
    'Băcioi', 'Trușeni', 'Bubuieci', 'Grătiești', 'Dobrogea', 'Vatra',
    'Sîngera', 'Tohatin', 'Vadul lui Vodă', 'Colonița', 'Budești'
  ) THEN 'Chișinău'
  ELSE zone
END
WHERE city IS NULL;

-- "O cameră" ads are single rooms: store them as 1 room, kind 'room'.
UPDATE public.listing
SET rooms = 1, property_kind = 'room'
WHERE rooms = 0 AND title ILIKE 'O cameră%';

CREATE TABLE IF NOT EXISTS public.scrape_run (
  id SERIAL PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  links_found INTEGER NOT NULL,
  scraped_ok INTEGER,
  failed INTEGER,
  rate_limited BOOLEAN NOT NULL DEFAULT false,
  inactive_marked INTEGER,
  inactive_skipped BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS public.scrape_failure (
  id SERIAL PRIMARY KEY,
  id_extern TEXT,
  url TEXT NOT NULL,
  reason TEXT NOT NULL,
  raw JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.scrape_run ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scrape_failure ENABLE ROW LEVEL SECURITY;
