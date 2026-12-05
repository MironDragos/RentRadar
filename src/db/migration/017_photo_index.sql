-- 017_photo_index.sql — finds ads that share a photo file (bot: "Pozele apar și în alt anunț").
-- Safe to re-run. listing_card is refilled every night (DELETE + INSERT); the index stays.
CREATE INDEX IF NOT EXISTS listing_card_images ON public.listing_card USING gin (images) WHERE active;
