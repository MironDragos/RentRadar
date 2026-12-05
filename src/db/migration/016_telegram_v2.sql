-- 016_telegram_v2.sql — Telegram bot v2: language, where people came from,
-- and usage events. Safe to re-run. The v1 tables (tg_alert, tg_sent) stay
-- with their data; v2 doesn't use them.
-- See docs/superpowers/specs/2026-12-05-telegram-bot-v2-design.md.

ALTER TABLE public.tg_user
  ADD COLUMN IF NOT EXISTS lang TEXT,              -- 'ro' | 'ru'; NULL for v1 users = Romanian
  ADD COLUMN IF NOT EXISTS source TEXT,            -- deep link t.me/<bot>?start=<source>; first one wins
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

-- One row per thing a person did (start, lang, check, search, ...), for /stats.
-- No foreign key: events stay when a user row goes.
CREATE TABLE IF NOT EXISTS public.tg_event (
  id BIGSERIAL PRIMARY KEY,
  chat_id BIGINT NOT NULL,
  kind TEXT NOT NULL,
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tg_event_kind_time ON public.tg_event (kind, created_at);
CREATE INDEX IF NOT EXISTS tg_event_chat ON public.tg_event (chat_id, kind);

-- RLS on, no policies: only the backend's owner role reads it.
ALTER TABLE public.tg_event ENABLE ROW LEVEL SECURITY;
