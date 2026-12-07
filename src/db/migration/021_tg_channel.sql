-- 021_tg_channel.sql — the public channel (TELEGRAM_CHANNEL_ID, @rentradar_md):
-- every message the bot put there, so a rerun edits instead of posting again,
-- nothing is posted twice a day and no listing repeats too soon. Safe to re-run.
CREATE TABLE IF NOT EXISTS public.tg_channel_post (
  id SERIAL PRIMARY KEY,
  -- The day in Chișinău the post is for.
  posted_on DATE NOT NULL,
  -- 'welcome' (pinned intro), 'photo' (channel photo set), 'bot_photo' (the bot's own photo set),
  -- 'rent' | 'sale' | 'weekly' (daily posts).
  kind TEXT NOT NULL,
  -- The message in the channel (the first one of a media group); NULL for 'photo'.
  message_id INTEGER,
  listing_ids INTEGER[] NOT NULL DEFAULT '{}',
  -- Anything else worth keeping, e.g. the photo file's hash.
  meta JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- At most one daily post per day.
CREATE UNIQUE INDEX IF NOT EXISTS tg_channel_post_daily
  ON public.tg_channel_post (posted_on) WHERE kind IN ('rent', 'sale', 'weekly');
CREATE INDEX IF NOT EXISTS tg_channel_post_kind ON public.tg_channel_post (kind, posted_on);
-- Only the server reads and writes it.
ALTER TABLE public.tg_channel_post ENABLE ROW LEVEL SECURITY;
