# Telegram bot v2: review fixes

Status: from the code review of 2026-12-06. One branch (`fix/bot-v2-review`), one PR, one commit per item.

Base spec: `2026-12-05-telegram-bot-v2-design.md`. Nothing here changes what the bot does for a person, except the new `check.tooMany` answer (item 5). No other text changes. The bot still never names 999.md.

Every item gets at least one test that fails before the fix and passes after.

## 1. Live-checked ads get the "new and very cheap" warning

**Problem.** `estimate.ts` builds the card with `days: null`, and `signalsOf()` only adds `cheap_new` when `days !== null && days <= 3`. Ads that aren't in our database yet are the newest ones (posted after the last nightly scrape), which is exactly the case this signal is for. Right now it never fires for them.

**Change.**
- `SignalInput` gets `estimate?: boolean`.
- In `signalsOf`, the "new" condition becomes `r.days !== null ? r.days <= 3 : !!r.estimate`.
- The card keeps `days: null`, so it doesn't claim "posted today". The other `cheap_new` conditions stay as they are: rent only, `sim_diff_pct <= -30`, and not `suspicious_cheap`.

**Tests.**
- Pure: `signalsOf` with `estimate: true, days: null, sim_diff_pct: -35` on a rent gives `cheap_new`. The same input with `days: 10` and no estimate gives nothing.
- Database: a live check of a monthly rent 35% under the median shows the `cheap_new` line. The same ad from the database, first seen 10 days ago, doesn't.

## 2. One failed send no longer stops the nightly watch messages

**Problem.** In `checkWatches`, `send()` rethrows any error that isn't "blocked". The loop stops, `src/index.ts` catches the error, and nobody after that row gets a message that night.

**Change.**
- `send()` returns `true` or `false`.
- On an error that isn't "blocked", `send()` logs `chat_id`, the method and `err.description`, never the token or the request URL. It then adds 1 to the new `sum.failed` and returns `false`.
- Each watch iteration runs in its own try/catch, so a database or verify error on one watch doesn't stop the loop either. The error is logged and counted in `failed`.
- `last_notified_price` is updated, a "gone" watch is deleted and `watch_notify` is logged only when the send succeeded. A failed message is retried the next night.
- `src/index.ts` adds `failed` to its log line.

**Test.** Three people follow flats that got cheaper, and the fake API answers 400 for the second one. The first and third get their message. The second keeps its old `last_notified_price` and counts as `failed: 1`.

## 3. A parse failure no longer counts as "the ad is gone"

**Problem.** `liveCheck` does `if (!r.ok) return "gone"`. Any parse failure (`missing_floor`, `sanity_check`, `parse_error`, …) makes watchers get "the ad disappeared" and deletes their watch. If 999.md changes its page format, every watched flat that left the database would "disappear" at once.

**Change.**
- `liveCheck` returns `"gone"` only when the reason starts with `no_adview`, as `estimate.ts` already does. Every other reason gives `"unknown"`.
- To test this, `verify.ts` exports `liveCheckWith(scrape)`, and `liveCheck = liveCheckWith(scrape)`.
- Callers: `src/index.ts` passes `liveCheck` to `checkWatches`, its only user. There, anything other than `"gone"` already means "skip, try again tomorrow".

**Tests.**
- `liveCheckWith` with a fake scrape: `{ ok: false, reason: "parse_error: x" }` gives `"unknown"`, and `"no_adview_http_200"` gives `"gone"`.
- `checkWatches` with that same parse-error check: the watch stays and no message is sent.

## 4. The webhook refuses requests when the secret is missing

**Problem.** When `TELEGRAM_WEBHOOK_SECRET` is unset, `webhook.ts` only logs a warning and still mounts `/telegram` without a check. Anyone who knows the URL can post forged updates, including ones "from" `ADMIN_CHAT_ID`.

**Change.**
- Without the secret, log an error and don't mount the route, the same as when there's no token.
- `secretToken` stays passed to `webhookCallback`, so a missing or wrong `X-Telegram-Bot-Api-Secret-Token` header is refused (401) before any handler runs.
- For tests, `mountTelegram(app, opts?)` accepts an already-built bot.

**Tests (supertest).**
- No secret: `POST /telegram` gives 404.
- With a secret, a wrong header gives 401 and the handler doesn't run. The right header gives 200 and the handler runs once.

## 5. A limit on live checks

**Problem.** Every link that isn't in our database makes Vercel fetch the ad from 999.md. One person sending hundreds of links can get the Vercel IP rate-limited, and then the live check stops working for everyone.

**Change.**
- In `checkAd`, before the live estimate, count this chat's `tg_event` rows with `kind = 'check'` and `payload->>'in_db' = 'false'` from the last hour.
- At or above `LIVE_CHECKS_PER_HOUR` (20), the bot doesn't fetch the ad. It answers `check.tooMany`, with the menu.
- Ads already in our database are never limited, and `ADMIN_CHAT_ID` is exempt.
- New dictionary key `check.tooMany`:
  - ro: "Ai verificat multe anunțuri noi în ultima oră. Mai încearcă puțin mai târziu."
  - ru: "Вы проверили много новых объявлений за последний час. Попробуйте чуть позже."

**Test.**
- With 20 live checks logged in the last hour, the 21st link gets `tooMany` and scrape isn't called.
- A link to an ad in the database still gets its card.
- An event older than an hour doesn't count: with 19 recent checks and 5 old ones, the live check runs.
- The admin isn't limited.

## 6. No getMe on every cold start

**Problem.** `createBot()` doesn't pass `botInfo`, so grammY calls `getMe` on every Vercel cold start.

**Change.**
- New optional env var `TELEGRAM_BOT_INFO`, holding the JSON that `getMe` returns. If it's set and parses as an object with an `id` and a `username`, the bot is created with `new Bot(token, { botInfo })`. Otherwise it works as now.
- `setWebhook.ts` ends by printing "Set this as TELEGRAM_BOT_INFO on Vercel" and `JSON.stringify(await api.getMe())`.
- The README lists the variable next to the other bot env vars.

**Test.** With `TELEGRAM_BOT_INFO` set, initialising the bot and handling an update makes no `getMe` call. With invalid JSON, it falls back to `getMe`.

## Out of scope

No other behaviour changes, no new features, and no text changes besides `check.tooMany`.
