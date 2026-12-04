-- 012_telegram.sql — Telegram bot: users, their alerts, and what was sent.
-- Safe to re-run.

-- One row per person who pressed Start. chat_id is Telegram's id for the chat.
CREATE TABLE IF NOT EXISTS public.tg_user (
  chat_id BIGINT PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- false once the person blocks the bot (Telegram answers 403): never send again.
  active BOOLEAN NOT NULL DEFAULT true,
  -- /stop pauses alerts, /start resumes them.
  paused BOOLEAN NOT NULL DEFAULT false,
  -- Paid users have no limits. Set by hand for now: UPDATE tg_user SET paid = true ...
  paid BOOLEAN NOT NULL DEFAULT false,
  alerts_sent INTEGER NOT NULL DEFAULT 0,
  -- The "free alerts are used up" message goes out once.
  limit_notified BOOLEAN NOT NULL DEFAULT false
);

-- A saved search. NULL means "any" (zone: all of Chișinău, rooms, price).
CREATE TABLE IF NOT EXISTS public.tg_alert (
  id SERIAL PRIMARY KEY,
  chat_id BIGINT NOT NULL REFERENCES public.tg_user(chat_id) ON DELETE CASCADE,
  offer_type TEXT NOT NULL,          -- 'Vând' | 'De închiriat lunar'
  zone TEXT,                         -- as in listing.zone, e.g. 'Botanica'
  rooms INTEGER,                     -- 1, 2, 3, or 4 meaning "4 or more"
  max_price NUMERIC(12,2),           -- EUR (sale: total, rent: per month)
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tg_alert_chat ON public.tg_alert (chat_id);

-- Every listing sent to a person, so nobody gets the same listing twice.
CREATE TABLE IF NOT EXISTS public.tg_sent (
  chat_id BIGINT NOT NULL REFERENCES public.tg_user(chat_id) ON DELETE CASCADE,
  listing_id INTEGER NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, listing_id)
);

-- RLS on, no policies: only the backend's owner role reads these.
ALTER TABLE public.tg_user ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tg_alert ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tg_sent ENABLE ROW LEVEL SECURITY;
