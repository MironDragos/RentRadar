-- 013_telegram_dedup.sql — remember *which apartment* was sent, not only which ad.
-- Agencies post the same flat many times (same zone, rooms, m², price, floor,
-- different links). With the key stored, a person gets that flat once, even
-- when a new copy of the ad shows up on a later night. Safe to re-run.

ALTER TABLE public.tg_sent ADD COLUMN IF NOT EXISTS offer_key TEXT;
CREATE INDEX IF NOT EXISTS tg_sent_offer_key ON public.tg_sent (chat_id, offer_key);
