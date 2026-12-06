-- 020_tg_lang.sql — the bot switches language by itself to the one a person writes in,
-- until they choose one (a language button). Safe to re-run.
ALTER TABLE public.tg_user ADD COLUMN IF NOT EXISTS lang_chosen BOOLEAN NOT NULL DEFAULT false;
-- Messages in a row that looked Romanian while the bot spoke Russian (2 switch it back).
ALTER TABLE public.tg_user ADD COLUMN IF NOT EXISTS ro_streak SMALLINT NOT NULL DEFAULT 0;
