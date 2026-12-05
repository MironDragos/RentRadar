# Telegram bot v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn @RadarChirii_bot from an alerts bot into the analysis layer on top of 999.md: check a price, search deals, watch one flat, suggest an offer, show what a budget buys, in Romanian and Russian, with scam signals.

**Architecture:** grammY handlers in `src/telegram/`, stateless (callback data ≤ 64 bytes or the database). Every listing number comes from `listing_card` and the site's SQL (`similar_pairs()`, `011_similar.sql`, `canonical_id`); the bot adds no second definition of "similar" or "copy". All user-facing text lives in `src/telegram/i18n/{ro,ru}.ts`. One PR per phase, in the spec's build order; the owner tests each PR live before the next one starts.

**Tech Stack:** TypeScript (ESM, tsx), grammY, Express on Vercel (webhook), Postgres/Supabase, Vitest with the local Docker database (`npm run test:db`).

**Spec:** `docs/superpowers/specs/2026-12-05-telegram-bot-v2-design.md`

## Global Constraints

- No string literals shown to users in handlers: every text comes from `src/telegram/i18n/ro.ts` / `ru.ts`; `ru.ts` has the same keys as `ro.ts` (TypeScript checks it, `type Dict = typeof ro`).
- Languages: `ro` and `ru` only. First start: `ru` if `from.language_code` is `ru`, `uk` or `be`, otherwise `ro`.
- Callback data ≤ 64 bytes (assert in tests for the longest value each encoder can make).
- Webhook replies well under 10 s; slow work (live 999.md scrape) answers "Verific…" first, then edits that message.
- No message longer than one phone screen (aim: ≤ 15 lines).
- Services in site order: monthly rent → sale flats → houses → daily rent.
- Never present a probable scam or typo as a deal: a NULL verdict with a median never appears in search and never gets "Cât să oferi?".
- Keep tables `tg_user`, `tg_alert`, `tg_sent` and their data. No DROP.
- Migrations are numbered from `016_`; each is safe to re-run (`IF NOT EXISTS`).
- Git: commits and PRs authored by the owner, no AI or tool attribution anywhere (commit messages, PR text, branch names, code comments).
- Every listing shown links back to the original ad, but no bot text names 999.md: the button is "Anunțul original" / "Оригинал объявления". 999.md links are still accepted.
- Copy style: the owner's greeting (spec, section 1) is the model for every text; see the spec's "Copy" section.

## Review Focus

1. A person who never pressed a language button (old v1 users, `lang IS NULL`) must get Romanian everywhere, not `undefined` text. Test: `t(null)` returns the `ro` dict; a v1 user without `lang` pressing a menu button gets Romanian text.
2. Buttons from v1 (`w:…`, `d:…`, `x`) still sit in old chats; pressing one must answer "this button is no longer active" in the person's language, not crash. Test in Task 1.4.
3. A deep-link payload with junk (`?start=Hello World!`, 50 chars, emoji) must store `other`, and a second deep link must not overwrite the first source. Test in Task 1.2.
4. Russian menu labels must route to the same handlers as Romanian ones, also after the person switched language (an old keyboard in the other language still on screen). Test in Task 1.4: both labels of each button work regardless of saved language.
5. Links pasted with extra text around them (`uite: https://m.999.md/ru/12345678?utm=x pls`) must be recognised; a 999.md link that isn't an ad (category page) must give the "Nu recunosc link-ul" answer. Test in Task 2.1.

---

## File structure (end state)

| File | Responsibility |
|---|---|
| `src/telegram/i18n/ro.ts`, `ru.ts` | All bot text. |
| `src/telegram/i18n/index.ts` | `Lang`, `t(lang)`, `fmt`, `plural`, `langFromTelegram`. |
| `src/telegram/bot.ts` | `createBot(db, token)`: wires handlers only. |
| `src/telegram/keyboards.ts` | Menu reply keyboard and language keyboard; label → action lookup. |
| `src/telegram/users.ts` | `tg_user` and `tg_event` access (replaces `repo.ts`). |
| `src/telegram/source.ts` | Deep-link payload → source. |
| `src/telegram/stats.ts` | `/stats` numbers and text. |
| `src/telegram/announce.ts` | One-off "the bot changed" message. |
| `src/telegram/link.ts` | 999.md link → ad id (phase 2). |
| `src/telegram/card.ts` | Verdict card data (SQL) and text (phase 2). |
| `src/telegram/signals.ts` | Warning signals (phases 2–3). |
| `src/telegram/estimate.ts` | Case B: live scrape + SQL estimate (phase 4). |
| `src/telegram/search.ts` | "Caută acum" state, queries, text (phase 5). |
| `src/telegram/watch.ts` | Watches, nightly check, "Urmărite" (phase 6). |
| `src/telegram/offer.ts` | "Cât să oferi?" math and text (phase 7). |
| `src/telegram/budget.ts` | "Bugetul meu" state, sector numbers, text (phase 8). |
| `src/telegram/send.ts`, `verify.ts`, `format.ts` | Kept: `isBlocked`, `withRetry`, `liveCheck`, `esc`, `num`, `SITE_URL`, `listingUrl`, `coverPhoto`. |
| Removed | `alerts.ts`, `menu.ts`, `repo.ts`. |

---

## Phase 1 — Foundation (PR 1)

### Task 1.1: Schema and i18n

**Files:**
- Create: `src/db/migration/016_telegram_v2.sql`
- Create: `src/telegram/i18n/ro.ts`, `src/telegram/i18n/ru.ts`, `src/telegram/i18n/index.ts`
- Test: `test/telegram.test.ts`

**Interfaces:**
- Produces: `type Lang = "ro" | "ru"`; `t(lang: Lang | null | undefined): Dict` (null → ro); `fmt(s, vars)`; `plural(lang, n, forms)` (same rules as `frontend/app/lib/i18n/index.ts`); `langFromTelegram(code?: string): Lang`.
- Dict keys used by later tasks: `start.greeting`, `start.langPicked`, `lang.ro`, `lang.ru`, `menu.check`, `menu.search`, `menu.watched`, `menu.switchLang`, `menu.soon`, `menu.hint`, `help`, `oldButton`, `error`, `commands` (array of `{command, description}`), `description`, `shortDescription`, `announce`, `stats.*`.

Migration:
```sql
ALTER TABLE public.tg_user
  ADD COLUMN IF NOT EXISTS lang TEXT,
  ADD COLUMN IF NOT EXISTS source TEXT,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS public.tg_event (
  id BIGSERIAL PRIMARY KEY,
  chat_id BIGINT NOT NULL,
  kind TEXT NOT NULL,
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tg_event_kind_time ON public.tg_event (kind, created_at);
ALTER TABLE public.tg_event ENABLE ROW LEVEL SECURITY;
```
(No FK on `tg_event.chat_id`: events outlive a user row.)

- [ ] **Step 1: Write failing tests** `describe("bot i18n")`:
  - `langFromTelegram("ru"|"uk"|"be"|"ru-RU")` → `"ru"`; `("ro"|"en"|undefined)` → `"ro"`.
  - `t(null) === t("ro")`; `t("ru").menu.check === "Проверить цену"`.
  - Every key path in `ro` exists in `ru` and no value is empty (walk both objects).
  - `t("ro").start.greeting` equals the spec's RO text exactly; same for RU.
- [ ] **Step 2: Run** `npm run test:db -- test/telegram.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** the migration and the three i18n files. Greeting and menu labels are copied verbatim from the spec ("Menu", "1. Foundation").
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(bot): i18n dictionaries and v2 schema`.

### Task 1.2: Users, sources and events

**Files:**
- Create: `src/telegram/users.ts`, `src/telegram/source.ts`
- Delete: `src/telegram/repo.ts` (after Task 1.4 stops importing it)
- Test: `test/telegram.test.ts`

**Interfaces:**
- Produces:
  - `parseSource(payload: string | undefined): string | null` — empty/undefined → null; matches `^[a-z0-9_]{1,32}$` → itself; anything else → `"other"`.
  - `touchUser(db, u: { chat_id: number; username?: string; first_name?: string; language_code?: string; source?: string | null }): Promise<{ lang: Lang; isNew: boolean }>` — upsert; sets `active = true`, `last_seen_at = now()`; `source` only if currently NULL (first wins); `lang` only if currently NULL (from `langFromTelegram`). Returns the saved lang.
  - `setLang(db, chatId, lang): Promise<void>`; `getLang(db, chatId): Promise<Lang>` (NULL → ro).
  - `markBlocked(db, chatId): Promise<void>` (moved from repo.ts).
  - `logEvent(db, chatId, kind: EventKind, payload?: object): Promise<void>` with `type EventKind = "start" | "lang" | "check" | "warning_shown" | "share" | "search" | "open_listing" | "watch_add" | "watch_remove" | "watch_notify" | "offer" | "announce"`.

- [ ] **Step 1: Write failing tests:**
  - `parseSource`: `"tiktok_bio"` → `"tiktok_bio"`; `"Hello World!"`, `"a".repeat(33)`, `"🙂"` → `"other"`; `""`/`undefined` → `null`.
  - DB: `touchUser({chat_id: 1, language_code: "uk", source: "fb"})` → `{lang: "ru", isNew: true}`; second call with `source: "ig"`, `language_code: "ro"` keeps `source = 'fb'`, `lang = 'ru'`, `isNew: false`; a row with `active = false` becomes active.
  - `logEvent(db, 1, "start", {source: "fb"})` stores one row with that payload.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `isNew` from `INSERT … ON CONFLICT … RETURNING (xmax = 0) AS is_new`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(bot): users, deep-link sources and usage events`.

### Task 1.3: Owner stats

**Files:**
- Create: `src/telegram/stats.ts`
- Test: `test/telegram.test.ts`

**Interfaces:**
- Produces: `ownerStats(db): Promise<Stats>` where `Stats = { users: number; new7: number; active7: number; bySource: {source: string; n: number}[]; uses7: {kind: string; n: number}[]; checks7: number; checksInDb: number; checksWarned: number; watches: number | null }`; `statsText(s: Stats, d: Dict): string`.
- `isAdmin(chatId: number): boolean` — `String(chatId) === process.env.ADMIN_CHAT_ID`.
- `watches` is `null` until `tg_watch` exists (phase 6): use `to_regclass('public.tg_watch')`.
- Source NULL counts as `"direct"`. "Active 7 days" = `last_seen_at >= now() - 7 days`. Checks share uses `payload->>'in_db' = 'true'` and `jsonb_array_length(payload->'warnings') > 0` on `kind = 'check'` in the last 7 days.

- [ ] **Step 1: Failing test:** seed 3 users (sources `fb`, NULL, `fb`; one created 10 days ago; one seen today), events (2 `check` with in_db true/false and warnings `[]`/`["cheap_new"]`, 1 `search`); expect `{users: 3, new7: 2, active7: 1, bySource: [{source:"fb",n:2},{source:"direct",n:1}], checks7: 2, checksInDb: 1, checksWarned: 1, watches: null}`; `statsText` contains `"50%"` twice.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(bot): /stats for the owner`.

### Task 1.4: The bot: start, language, menu, placeholders; v1 removed

**Files:**
- Create: `src/telegram/keyboards.ts`
- Rewrite: `src/telegram/bot.ts`
- Modify: `src/telegram/setWebhook.ts`, `src/telegram/format.ts` (drop `describeAlert`, `listingText`, `AlertListing.offer_key`), `src/telegram/send.ts` (keep `isBlocked`, `withRetry`; drop `sendListing`/`listingButtons` until phase 2 needs them), `src/index.ts` (remove alert sending), `README.md` (Telegram section)
- Delete: `src/telegram/alerts.ts`, `src/telegram/menu.ts`, `src/telegram/repo.ts`
- Test: rewrite `test/telegram.test.ts` (keep `isBlocked` tests; drop alert tests)

**Interfaces:**
- Consumes: Task 1.1–1.3.
- Produces:
  - `menuKeyboard(lang): Keyboard` (reply keyboard, `resized`, `persistent`): rows `[check, search]`, `[watched, switchLang]`.
  - `langKeyboard(selected: Lang): InlineKeyboard` — buttons `l:ro`, `l:ru`, ✓ on `selected`.
  - `menuAction(text: string): "check" | "search" | "watched" | "switchLang" | null` — matches the label in either language.
  - `COMMANDS(lang)` from the dict: `start, verifica, cauta, urmarite, limba, ajutor`.
- Handlers:
  - `/start [payload]`: `touchUser` with `parseSource(ctx.match)`; `logEvent("start", {source, isNew})`; reply `greeting` + `langKeyboard(lang)`.
  - `l:ro` / `l:ru`: `setLang`, `logEvent("lang", {lang})`, edit the greeting into that language with ✓ moved, then send `start.langPicked` with `menuKeyboard(lang)`.
  - `/limba`: reply greeting + language keyboard. Menu "Limba: RU": switch to the other language and send `start.langPicked` with the new menu.
  - `/verifica`, `/cauta`, `/urmarite` and their menu buttons: reply `menu.soon` with the menu keyboard (placeholders until phases 2, 5, 6).
  - `/ajutor`: `help`. `/stats`: only `isAdmin`, else treated like unknown text.
  - Unknown callback data (incl. v1 `w…`, `d:…`, `x`): `answerCallbackQuery(oldButton)` in the person's language.
  - Any other private text: `menu.hint` + menu keyboard.
  - Middleware: every private update calls `touchUser` (keeps `last_seen_at`, re-activates), and puts `lang` on the context for handlers (`ctx.lang`, `ctx.d = t(lang)`), via grammY context flavor.
  - Error middleware stays (answer `error` text in the person's language).
- `setWebhook.ts`: `setMyCommands(COMMANDS("ro"))` (default), `setMyCommands(COMMANDS("ro"), {language_code: "ro"})`, `setMyCommands(COMMANDS("ru"), {language_code: "ru"})`; same pattern for `setMyDescription` / `setMyShortDescription`.

- [ ] **Step 1: Failing bot-flow tests** with the fake API from the old `test/telegram.test.ts` harness:
  - `/start fb_ads` from a `language_code: "ru"` user → reply text = RU greeting, inline buttons `l:ro`, `l:ru` with ✓ on Русский; DB `source = 'fb_ads'`, `lang = 'ru'`; one `start` event.
  - press `l:ro` → `editMessageText` with RO greeting and ✓ on Română; then `sendMessage` whose `reply_markup.keyboard` rows equal `[["Verifică un preț","Caută acum"],["Urmărite","Limba: RU"]]`; `lang = 'ro'`; one `lang` event.
  - text `"Искать сейчас"` while lang = ro → RO `menu.soon` (Review Focus 4); text `"Limba: RU"` → RU menu, `lang = 'ru'`.
  - press `w:s:bo` (v1 button) → `answerCallbackQuery` with RU `oldButton`.
  - v1 user row with `lang` NULL (inserted directly) sends `"Caută acum"` → RO text (Review Focus 1).
  - `/stats` from chat 42 with `ADMIN_CHAT_ID=42` → text contains the users count; from chat 7 → `menu.hint`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** handlers, keyboards, setWebhook; delete v1 files; remove the alerts block from `src/index.ts`.
- [ ] **Step 4: Run** `npx tsc --noEmit -p .` (no errors outside `test/frontend/`) and `npm run test:db` → all PASS.
- [ ] **Step 5: Commit** `feat(bot): v2 start, language and menu; remove v1 alerts`.

### Task 1.5: Announce script

**Files:**
- Create: `src/telegram/announce.ts`; Modify: `package.json` (`"bot:announce": "tsx src/telegram/announce.ts"`)
- Test: `test/telegram.test.ts`

**Interfaces:**
- Produces: `announce(db, api: Api): Promise<{sent: number; blocked: number; failed: number; skipped: number}>` — every `active` user without an `announce` event gets `t(lang).announce` with `menuKeyboard(lang)`; logs an `announce` event per send (so a second run skips them); 403/chat-not-found → `markBlocked`; 350 ms between messages (`TG_SEND_GAP_MS`, 0 in tests). The file's top level runs it only when executed directly (`import.meta.url === pathToFileURL(process.argv[1]).href`).

- [ ] **Step 1: Failing test:** 3 users (ro, ru, one returns 403 from the fake API) → `{sent: 2, blocked: 1}`, RU user got the RU text; second call → `{sent: 0, skipped: 2}`.
- [ ] **Step 2–4:** run FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(bot): one-off announcement of the new bot`.

### Task 1.6: PR 1 and live handover

- [ ] Push `feature/bot-v2-foundation`, open the PR (what changed, migration 016 to run, env `ADMIN_CHAT_ID`, how to test).
- [ ] Owner runs migration 016 on production; then merge, wait for the Vercel deploy, set `ADMIN_CHAT_ID` in Vercel production env, run `npm run bot:webhook`.
- [ ] Stop. Owner tests live; `npm run bot:announce` only when the owner says so.

### Task 1.7: Foundation follow-up (spec update of 2026-12-05: budget button, owner's greeting)

**Files:** Modify `src/telegram/i18n/{ro,ru}.ts`, `keyboards.ts`, `bot.ts`, `users.ts`; Test `test/telegram.test.ts`.

- `ru.start.greeting` = the spec's RU text verbatim.
- Dict: `menu.budget` ("Bugetul meu" / "Мой бюджет"); command `buget` ("Vezi ce poți găsi cu bugetul tău" / "Что можно найти за твой бюджет") between `cauta` and `urmarite`.
- `menuKeyboard`: rows `[check, search]`, `[budget, watched]`, `[switchLang]`; `MenuAction` gains `"budget"`.
- `/buget` and the menu button answer `menu.soon` until phase 8.
- `EventKind` gains `"budget" | "budget_open_zone"`.
- [ ] Tests: RO/RU menu rows equal the spec's; "Мой бюджет" routes to `budget` in either language; `/buget` answers `menu.soon`; commands list = `start, verifica, cauta, buget, urmarite, limba, ajutor`; no dict value contains "999".
- [ ] Commit, PR, merge, deploy, `npm run bot:webhook` (new command list). Stop for the owner's live test.

---

## Phase 2 — Verifică un preț, case A + Trimite cuiva + first signals (PR 2)

### Task 2.1: Link parsing
**Files:** Create `src/telegram/link.ts`; Test `test/telegram.test.ts`.
**Produces:** `adIdFromText(text: string): string | null` — first match of `(?:https?://)?(?:www\.|m\.)?999\.md/(?:ro|ru)/(\d{5,12})(?=[/?#\s]|$)`.
- [ ] Tests: `999.md/ro/12345678` → `"12345678"`; `https://m.999.md/ru/12345678?utm=x` inside other text → id (Review Focus 5); `https://999.md/ro/list/real-estate/apartments-and-rooms` → null; `https://evil.com/999.md/ro/123456` → null; garbage → null. Then implement, run, commit `feat(bot): read the ad id from a 999.md link`.

### Task 2.2: Signals (first two + no-advance line)
**Files:** Create `src/telegram/signals.ts`; Test.
**Produces:** `type Signal = "suspicious_cheap" | "cheap_new" | "reused_photos"`; `signalsOf(l: CardRow): Signal[]` (order = severity: suspicious_cheap, reused_photos, cheap_new; at most 3); `warningLines(l: CardRow, d: Dict): string[]` = signal lines + `noAdvance` for monthly/daily rent (always last).
- `suspicious_cheap`: `sim_median !== null && verdict === null && compared value < 0.5 × sim_median` (compared value = price for rents, price/m² for sales).
- `cheap_new`: rent (monthly or daily), `sim_diff_pct <= -30`, `first_seen >= today − 3 days`.
- `reused_photos`: phase 3 fills it; here `CardRow.reused_photos` is always false.
- [ ] Tests: each signal's RO and RU wording equals the spec; a suspicious_cheap row gets no "not enough similar" verdict line (Task 2.3 test); sale card has no `noAdvance`; rent card with no signal still has it; never more than 3 signal lines. Commit `feat(bot): warning signals`.

### Task 2.3: Verdict card
**Files:** Create `src/telegram/card.ts`; Modify `src/telegram/format.ts`; Test (DB).
**Produces:**
- `type CardRow` = `listing_card` fields: `id, id_extern, offer_type, property_kind, zone, rooms, m2, price, floor, total_floors, link, images, verdict, sim_median, sim_diff_pct, sim_n, sim_scope, first_seen, repost_count, active` + `drops: number` (price drops in `price_history` that pass the 014 typo rule), `drop_total: number`, `was_copy: boolean`, `reused_photos: boolean`.
- `findCard(db, idExtern: string): Promise<CardRow | null>` — by `listing.id_extern`; if the row is a copy, return the apartment's row with `was_copy = true`.
- `cheaperSimilar(db, id: number, limit = 3): Promise<CardRow[]>` — `similar_pairs(ARRAY[id])` within the row's scope (same as `GET /v2/listings/:id/similar`), joined to `listing_card`, `active AND canonical_id IS NULL`, cheaper (compared value), no signal, ordered by `sim_diff_pct`.
- `cardText(row: CardRow, similar: CardRow[], d: Dict, lang: Lang): string` (HTML, ≤ 15 lines) in the spec's order; `cardButtons(row, d, lang): InlineKeyboard` with `[Trimite cuiva]` (URL `https://t.me/share/url?url=<listingUrl>&text=<headline + verdict>`), `[Analiza completă]` (URL `listingUrl(id)`) and `[Anunțul original]` (URL `row.link`); "Cât să oferi?" and "Urmărește" are added in phases 7 and 6.
- Verdict wording: under `Sub piață: −X%`, fair `Preț corect`, over `Peste piață: +X%`, none `Nu sunt destule anunțuri asemănătoare ca să compar`, except when `suspicious_cheap` (no verdict line, the signal says it). Median line: rents by price, sales by €/m², with `sim_n` and scope (`zone` → "în aceeași zonă", `2km` → "în apropiere", `city` → "în tot orașul").
- Facts: days on market (`first_seen`), drops count and total, copies (`repost_count`), floor 1 / last floor note.
**Bot:** any private message containing a link → `findCard` → card with cover photo (`coverPhoto`) or text; logs `check {in_db, verdict, warnings}` and, when warnings exist, `warning_shown {signals}`. Menu "Verifică un preț" / `/verifica` → `check.askLink` ("Trimite-mi link-ul anunțului" / "Пришли ссылку на объявление"). Unrecognised link → `check.badLink`. Not in DB → phase 4 (until then: `check.notInDb`).
- [ ] DB tests: card for an ad (verdict under, median line with n and scope, drops "ieftinit de 2 ori (−4 500 €)"), for a copy (apartment's numbers + copy line), for "not enough similar", for a suspicious-cheap ad (signal, no verdict line); cheaper similar excludes flagged and copies; bot flow: sending a link replies with the card and records both events. Commit `feat(bot): price check for ads in the database`.

### Task 2.4: PR 2 and live handover (as Task 1.6, no migration).

## Phase 3 — Reused photos (PR 3)

### Task 3.1: Check the approach on real data
- [ ] On production (read-only): how often an `images[1..n]` filename appears in two active ads that are not in the same `canonical_id` group, and sample 10 such pairs by hand (same flat by another agency, or copied photos?). Write the finding in the PR. If filenames never repeat across ads, drop the signal: note it in the spec's open questions and stop this phase.

### Task 3.2: Signal
**Files:** Create `src/db/migration/017_photo_index.sql` (GIN index on `listing.images` for active canonical ads, or an `unnest` lookup), Modify `card.ts` (`reused_photos` in `findCard` / search queries), `signals.ts`.
- [ ] Tests: same filename in a copy of the same flat → no signal; in an unrelated active ad (other group, or other zone/price/m²) → signal; inactive other ad → no signal. Commit, PR, handover.

## Phase 4 — Verifică un preț, case B (PR 4)

### Task 4.1: SQL estimate function
**Files:** Create `src/db/migration/018_estimate.sql`.
**Produces:** `similar_estimate(offer_type text, property_kind text, rooms int, m2 numeric, price numeric, housing_type text, city text, zone text, lat float8, lon float8) RETURNS TABLE (n int, scope text, median numeric, diff_pct numeric, verdict text)` built on `similar_base()` with the same rules as `refresh_listing_similar()` (zone → 2 km → city when fewer than 8; no verdict under 5; ≤ −10% under, ≥ +10% over; NULL verdict for junk and for more than 50% under). Shared CTE text, not a copy: refactor `refresh_listing_similar()` and this function to call one SQL function for "matches of a value set" if the planner allows; otherwise a test pins them equal.
- [ ] DB test: for 10 seeded ads already in `listing_card`, `similar_estimate(<their values>)` returns the same `sim_n`, `sim_scope`, `sim_median`, `verdict` (excluding the ad itself). Commit.

### Task 4.2: Live check flow
**Files:** Create `src/telegram/estimate.ts`; Modify `bot.ts`, `card.ts` (estimate variant: marked "(estimare…)", no history, no Urmărește).
- Reply `check.checking`, then `scrape(link)`; gone/404 → `check.gone`; not Chișinău housing → `check.notCovered`; else `similar_estimate` → edit the message into the card. Don't save the ad. Log `check {in_db: false, …}`.
- [ ] Tests with a fake `scrape`: gone, not covered, estimated card text in RO/RU. Commit, PR, handover.

## Phase 5 — Caută acum (PR 5)

### Task 5.0: Check counts (open question)
- [ ] On production: under-market counts per service (houses, daily rent). Hide a service in step 1 if it has fewer than 10. Note the numbers in the PR.

### Task 5.1: State and filters
**Files:** Create `src/telegram/search.ts`; Test.
**Produces:** `type SearchState = { svc: "r" | "s" | "h" | "d"; zones: number /* bitmask over ZONES order */; rooms: 0 | 1 | 2 | 3 | 4; price: number /* bucket index, 0 = any */; page: number }`; `encodeSearch(s, view: "card" | "zones" | "rooms" | "price" | "list"): string` → `c:<view>:<svc>:<zones>:<rooms>:<price>:<page>`; `decodeSearch(data): {view, state} | null`; `ZONES` (7 names, spec order); `PRICE_BUCKETS` (spec values per service); `toggleZone(mask, i)`; `searchWhere(s): {sql, params}`.
- [ ] Tests: round trip for every view; longest value ≤ 64 bytes; garbage → null; bitmask toggles and "Tot orașul" = 0; rooms hidden for houses; buckets equal the spec.

### Task 5.2: Query and screens
**Produces:** `countDeals(db, s): Promise<number>`; `findDeals(db, s, page): Promise<{rows: CardRow[]; total: number}>` — `verdict = 'under' AND active AND canonical_id IS NULL AND city = 'Chișinău'`, filters, order: band `floor(sim_diff_pct / 10)`, then unflagged before flagged, then `sim_diff_pct`; 5 per page; `searchCardText`, `resultsText` (one line per apartment, "⚠" for flagged), keyboards; "Vezi toate pe site" → site `/cauta` URL with the same filters (map to the site's query params from `src/api/listingFilters.ts`).
**Bot:** `/cauta`, menu button → service picker; callbacks `c:…` edit the same message; a number opens the verdict card (as a new message) and logs `open_listing`; log `search {svc, filters, results}` when results are shown; empty → `search.none` + [Lărgește zona] [Orice preț].
- [ ] DB tests: filters, one per apartment, flagged after unflagged in the same band, pagination, empty result buttons; bot flow from service to page 2. Commit, PR, handover.

## Phase 6 — Urmărește (PR 6)

### Task 6.1: Table and toggling
**Files:** Create `src/db/migration/019_tg_watch.sql` (`tg_watch` as in the spec, FK to `tg_user` ON DELETE CASCADE, RLS on), `src/telegram/watch.ts`; Modify `card.ts` (button `w:<listingId>` "♡ Urmărește" / "♥ Urmărit"), `stats.ts` (watches count).
**Produces:** `toggleWatch(db, chatId, listingId): Promise<"added" | "removed" | "full">` (max 20, `WATCH_MAX`); `listWatches(db, chatId)`; events `watch_add` / `watch_remove`.
- [ ] Tests: toggle twice, the 21st is refused, button text flips via `editMessageReplyMarkup`.

### Task 6.2: Nightly check
**Produces:** `checkWatches(db, api, verify = liveCheck): Promise<{notified: number; gone: number; unknown: number; blocked: number}>` called from `src/index.ts` after the scrape (failure must not fail the run). Drop: current price < `last_notified_price` and the drop passes the 014 typo rule → `watch.cheaper` + card, update `last_notified_price`. Gone: apartment inactive and no active copy → `verify`; "gone" → `watch.gone`, delete; "unknown" → keep. Blocked chat → `markBlocked`. Log `watch_notify`.
- [ ] DB tests: drop, typo drop ignored, gone, unknown kept, blocked user.

### Task 6.3: "Urmărite" list
- Menu/`/urmarite`: list (current price, change since watching, verdict) with [Scoate] per row (`u:<listingId>`), empty text when none.
- [ ] Bot-flow test. Commit, PR, handover.

## Phase 7 — Cât să oferi? (PR 7)

### Task 7.1: Math and text
**Files:** Create `src/telegram/offer.ts`; Modify `card.ts` (button `o:<id>` only for monthly rent and sales, verdict not NULL, no `suspicious_cheap`/`reused_photos`).
**Produces:** `offerRange(row: CardRow, today: Date): { from: number; to: number; reasons: ...; note?: "already_under" } | null` with the spec's factors (over: median price × 0.97 → median price; fair: price × 0.93 → × 0.97, `from` × 0.90 when on market > 60 days; under: price × 0.97 → price + note); round to 500 € (sale) / 10 € (rent); `offerText(row, range, d, lang)` with reasons and the seller message (days sentence only when ≥ 14 days). Log `offer`.
- [ ] Tests: each verdict's range with the spec's factors and rounding; > 60 days widens; days sentence omitted under 14; no button for daily rent, for NULL verdict and when blocked by a signal; RO and RU seller messages equal the spec's templates. Commit, PR, handover.

## Phase 8 — Bugetul meu (PR 8)

### Task 8.0: Check the history (read-only, production)
- [ ] `zone_daily_stats` has real (`estimated = false`) or estimated rows 30 days back for each sector, service and rooms group; note the coverage in the PR. It stores averages (`avg_price`, `avg_price_m2`), not medians: the trend uses the same averages and the same `change30d()` rule as the site's statistics (`src/api/market.ts`), so the bot's "+5%" equals the site's. The spec's "sector median" for the trend is read as "the site's sector figure".

### Task 8.1: State and numbers
**Files:** Create `src/telegram/budget.ts`; Modify `src/api/market.ts` (export the per-sector trend query it already uses, so the bot calls it instead of a copy); Test `test/telegram.test.ts` (pure) and DB tests.
**Produces:**
- `type BudgetState = { svc: "r" | "s" | "h" | "d"; rooms: 0 | 1 | 2 | 3 | 4; budget: number /* bucket index, no "any" */ }`; `encodeBudget(step: "svc" | "rooms" | "budget" | "result", s: Partial<BudgetState>): string` → `b:<step>:<svc>:<rooms>:<budget>`; `decodeBudget(data)`; buckets = `PRICE_BUCKETS` from `search.ts` without "any".
- `budgetSectors(db, s): Promise<{ zone: string; offers: number; under: number; m2Median: number; trendPct: number | null }[]>` — active, `canonical_id IS NULL`, city Chișinău, `notJunk`, service and rooms, `price <= budget`, `GROUP BY zone HAVING count(*) >= SECTOR_MIN` (import `SECTOR_MIN` from `src/api/v3.ts`, exported); trend via the shared market query and `change30d()` (sale: €/m², rent and daily: price); order `under DESC, offers DESC`; at most 7.
- `trendWord(pct: number | null, d)`: `|pct| <= 2` → "stabil"; `> 2` → "+X%, se scumpește"; `< −2` → "−X%, se ieftinește"; null → omitted.
- `budgetText(s, sectors, d, lang)` (example layout in the spec), keyboard: one button per sector `[Ciocana (5)]` → `c:list:<svc>:<zoneMask>:<rooms>:<priceIndex>:0` (search results, phase 5), plus `[← Schimbă bugetul]`; empty → `budget.none` + `[Mărește bugetul]` (next bucket).
- [ ] Tests: encode/decode round trip and ≤ 64 bytes; trend wording at −2, −2.1, +2, +2.1; sectors under 5 offers hidden; sort order; on seeded data, `offers`, `m2Median` and `trendPct` equal what `/v2/market/:tab` returns for the same sector; the sector button decodes to the right search filters.

### Task 8.2: Bot flow
- `/buget` and the menu button start at the service step; houses skip the rooms step; result as above. Log `budget {svc, rooms, budget, sectors}` and `budget_open_zone {zone}`.
- [ ] Bot-flow test from service to a sector's search results. Commit, PR, handover.

---

## Self-review notes

- Spec coverage: Foundation → 1.1–1.5, 1.7; Bugetul meu → 8; Verifică A + share + signals → 2.1–2.3; reused photos → 3; case B → 4; Caută → 5; Urmărește → 6; Cât să oferi → 7; /stats watches → 1.3 (null) + 6.1; open question on counts → 5.0.
- Spec says "at least 8 similar ads" for case B; `011_similar.sql` widens under 8 and gives no verdict under 5. The plan follows `011_similar.sql` (the spec's rule: no second definition of similar).
- Event kind `announce` is added beyond the spec's list, so the announce script can be re-run safely.
