# Telegram bot v2: UX round 3

Status: from a live UX test on 2026-12-06 and the owner's adjustments the same day. Three PRs, shipped in order, each straight to production on the owner's request:
- (a) region and timing
- (b) data: studios, rooms in shared flats, thresholds
- (c) texts and buttons

## (a) Region and timing
**Why.** Every tap takes 2–4 s. The API functions run in iad1 (Washington): the `x-vercel-id` response header reads `fra1::iad1::…`. The database is Supabase eu-west-3 (Paris): the pooler host is `aws-1-eu-west-3.pooler.supabase.com`. A tap makes 5–10 queries one after another, and each one crosses the Atlantic. A plain `GET /stats` took 1.30–1.36 s before the change.

**Changes.**
- `vercel.json`: `"regions": ["cdg1"]` (Paris).
- `BOT_TIMING=1` logs the cold start (once per instance), every Telegram API call with its method, every query with its duration and the start of its SQL (no parameters), and each update's total.

**Tests.** With the flag, the logs show one cold-start line, query lines, API lines and per-update totals, and no parameters. Without the flag, nothing is logged.

## (b) Data
1. **Studios.**
   - Find how 999.md marks a studio, both in the official feature options and in real ads.
   - The scraper saves studios as `rooms = 0`. Rooms in a shared flat stay their own kind.
   - Backfill the rows we have, and report the count before and after.
   - The "similar" rules compare only equal rooms, so studios are never compared with 1-room flats (confirmed by a test).
   - A [Garsonieră] / [Гостинка] choice, before 1, in Caută acum and Bugetul meu.
   - Free-text words for studios: garsonieră, garsoniera, гостинка, студия.
2. **Rooms in a shared flat** (`property_kind = 'room'`) are left out of the rooms filters 1–4+ in search and budget.
3. **Good price.**
   - Caută acum shows "the 5 best offers", only listings at least 20% under similar ones (`DEAL_MIN_PCT = 20`), biggest discount first, with pages, and no total counts.
   - Bugetul meu drops "X cu preț bun" and the numbers on sector buttons. It keeps m², the offer count and the trend.
   - The card's verdict keeps the site's 10% rule.

## (c) Texts and buttons
1. **Owner questions** ("dau în chirie", "vreau să vând", "cât să cer", "apartamentul meu" / "сдаю", "сдать", "продаю", "продать", "сколько просить", "моя квартира"): a fixed reply with no search, and an `owner_intent` event.
2. **Automatic language.**
   - Switch ro → ru on the first message that is mostly Cyrillic (at least 5 letters).
   - Switch ru → ro after 2 messages in a row with Romanian diacritics or clear Romanian words.
   - Each switch sends a one-line note once.
   - Never switch after an explicit choice (a language button or /limba). This needs a new flag column, set by migration.
3. **Seller message in the other language:** a button under "Cât să oferi?".
4. **Dead ends.**
   - A gone ad gets [Caută acum], and [Asemănătoare] when it's in our database. [Asemănătoare] opens a search with the same service, zone and rooms.
   - An unknown link gets a text naming 999.md. This is the only bot text that names it (owner decision, 2026-12-06), and a comment in the code says so.
5. **Alternatives on the card.**
   - The difference is shown in money, for example "(cu 50 € mai ieftin)", or per m² for sales, for example "(cu 120 €/m² mai ieftin)".
   - ⚠ goes in front of an alternative that is itself 30% or more under similar ones.
6. **Small texts.**
   - The budget example depends on the service.
   - "Altceva" becomes "Alt tip de anunț" / "Другой тип".
   - In Russian, "Поделиться" and "Найти выгодные".
   - New copy note.
   - Monthly-rent buckets are 200, 250, 300, 400, 500, 700.
   - Full free-text searches open the results directly.
7. **Offer screen for sales:** "1 292 €/m² (≈ 71 000 € pentru 55 m²)". The card stays as it is.
8. **The owner's new greeting** with "Cum îl folosești". The example is "garsonieră Botanica 300" if studios return results after (b), otherwise "2 camere Botanica 400". A test checks that the example opens the right search with results. Help and the bot description no longer say not to type.
