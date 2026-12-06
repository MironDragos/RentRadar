# Bot v2 review fixes: implementation plan

**Spec:** `docs/superpowers/specs/2026-12-06-bot-v2-review-fixes-design.md`
**Branch:** `fix/bot-v2-review`. One PR, one commit per item, then stop for review.
**Tests:** `npm run test:db`, with local Postgres from `docker compose up -d`.
- If the local container runs Postgres 16, comment out `SET transaction_timeout = 0;` in `000_baseline.sql` only for the run, then `git checkout` it. Never commit that change.
- Each item follows the same loop: write the failing test, run it and see it FAIL, fix, run it and see it PASS, commit.

Constraints:
- No user-facing literals in handlers.
- `ru.ts` keeps the same keys as `ro.ts`.
- No text that names 999.md.
- No AI or tool attribution in commits or the PR.

## Task 1: cheap_new for live estimates
- Files: `src/telegram/signals.ts`, `test/telegramCheck.test.ts`.
- Tests:
  - Pure `signalsOf`: `estimate: true, days: null` on a rent at −35% gives `["cheap_new"]`. `days: 10` gives `[]`. A sale estimate gives `[]`.
  - Database:
    - Live: 9 rents at 500 €/month, then a live rent at 325 € (−35%). The card contains `ro.signals.cheap_new`, and the logged warnings are `["cheap_new"]`.
    - Database: the same rent, first seen 10 days ago, has no `cheap_new`.
- Fix: `estimate?: boolean` in `SignalInput`. The "new" condition becomes `r.days !== null ? r.days <= 3 : !!r.estimate`. `CardRow` already has `estimate`, so callers pass it through.
- Commit: `fix(bot): live-checked ads can get the new-and-very-cheap warning`.

## Task 2: a failed send doesn't stop the nightly loop
- Files: `src/telegram/watch.ts`, `src/index.ts`, `test/telegramWatch.test.ts`, `test/helpers/telegram.ts`.
- Harness: `fakeApi` takes an optional `failing: number[]` (chats that answer 400 "Bad Request: x").
- Test:
  - Chats 41, 42 and 43 each follow a flat. All three get cheaper, and chat 42 fails.
  - Messages go to 41 and 43.
  - Chat 42's `last_notified_price` is unchanged, and the result has `failed: 1, dropped: 2`.
  - The next night, with no failure, 42 gets its message.
- Fix:
  - `send()` returns a boolean. Failures are logged as `Watch send to <chat> failed (sendMessage): <description>` and counted in `sum.failed`.
  - Each iteration runs in try/catch, with errors counted in `failed`.
  - The update, delete and log steps happen only after a successful send.
  - `index.ts` logs `failed`.
- Commit: `fix(bot): one failed watch message no longer stops the others`.

## Task 3: a parse failure is "unknown", not "gone"
- Files: `src/telegram/verify.ts`, `test/telegramWatch.test.ts`.
- Tests:
  - `liveCheckWith(fake)`:
    - `parse_error: x` gives `unknown`.
    - `no_adview_http_200` gives `gone`.
    - The same price and zone gives `ok`.
  - Database: a watch on an inactive flat, with `checkWatches(…, liveCheckWith(parseErrorScrape))`. The watch stays and nothing is sent.
- Fix: `liveCheckWith(scrapeFn)` factory; `liveCheck = liveCheckWith(scrape)`; `!r.ok` → `no_adview` prefix ? gone : unknown.
- Callers checked with grep: only `src/index.ts` → `checkWatches`, which skips anything but `gone`.
- Commit: `fix(bot): a page we can't parse no longer counts as a removed ad`.

## Task 4: no webhook without a secret
- Files: `src/telegram/webhook.ts`, `test/telegramWebhook.test.ts` (new, supertest, no database).
- Tests:
  - Env without the secret: `POST /telegram` gives 404.
  - With the secret:
    - A missing or wrong header gives 401, and a spy middleware on the bot never runs.
    - The right header gives 200, and the spy ran once.
  - The test bot is `new Bot("123:test", { botInfo })` with a spy `bot.use`, passed as `mountTelegram(app, { bot })`.
- Fix:
  - No secret: `console.error`, then return without mounting.
  - `mountTelegram(app, opts: { bot? } = {})` uses the given bot, or else `createBot(DB, token)`.
- Commit: `fix(bot): the webhook is off when its secret is missing`.

## Task 5: limit live checks
- Files:
  - `src/telegram/bot.ts`
  - `src/telegram/users.ts` (`liveChecksLastHour`)
  - `src/telegram/i18n/{ro,ru}.ts`
  - `test/telegramCheck.test.ts`
- Tests:
  - Insert 20 `check` events with `in_db: false` for chat 42 in the last hour. A new live link gets `ro.check.tooMany`, and the fake scrape is never called.
  - A database ad still gets its card.
  - 19 recent events plus 5 older than 1 h: the scrape runs.
  - Admin (`ADMIN_CHAT_ID=42`) with 20 events: the scrape runs.
  - Dictionary: the ro/ru texts are exactly the spec's.
- Fix:
  - `LIVE_CHECKS_PER_HOUR = 20` exported from `bot.ts`.
  - In `checkAd`, after `findCard` misses and before "Verific…": if not admin and the count is at or above the limit, `showMenu(ctx, d.check.tooMany)` and log nothing.
- Commit: `fix(bot): at most 20 live checks of new ads per person per hour`.

## Task 6: botInfo from env
- Files:
  - `src/telegram/bot.ts`
  - `src/telegram/setWebhook.ts`
  - `README.md`
  - `test/telegram.test.ts` (harness test, no database needed)
- Tests:
  - With `TELEGRAM_BOT_INFO` set to valid JSON, `createBot` → `init()` → handle an update. There's no `getMe` in the calls, and `bot.botInfo.username` comes from the env.
  - With invalid JSON, `getMe` is called.
- Fix:
  - `botInfoFromEnv()` parses the env and needs an object with a numeric `id` and a string `username`.
  - `new Bot(token, botInfo ? { botInfo } : {})`.
  - `setWebhook.ts` prints the line and the JSON.
  - The README gets an env line and a Vercel note.
- Commit: `perf(bot): skip getMe on cold starts when TELEGRAM_BOT_INFO is set`.

## Finish
- `npx tsc --noEmit -p .` must be clean outside `test/frontend/`.
- `npm run test:db` must pass in full.
- Push and open the PR, listing:
  - the 6 fixes
  - the new env var
  - that there's no migration
  - how to test
- Stop for review.
