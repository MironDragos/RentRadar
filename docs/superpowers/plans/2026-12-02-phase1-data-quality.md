# Phase 1 Data Quality Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make RentRadar's scraped data trustworthy: one identity per apartment across reposts, a working price history, correct prices and rooms, and runs that can't corrupt the active flag.

**Architecture:** Split the scraper into pure, tested units: `parse.ts` (adView → Listing), `currency.ts`, and `dedup/rules.ts` (repost matching). `saveListing` runs per listing, sequentially, inside a transaction, against an injectable DB client. Reposts link to a canonical row that holds the apartment's current state. A `scrape_run` table records each run, for the 90% guard.

**Tech Stack:** TypeScript (ESM, tsx), pg, Express 5, Vitest 4, supertest, Postgres 17 (Supabase prod, Docker locally).

**Spec:** `docs/superpowers/specs/2026-12-02-phase1-data-quality.md`

## Global Constraints
- Tests NEVER touch prod. The test helper throws if the DB URL contains `supabase`.
- Repost rules: window 60 days, m² ±5, price ±20% (EUR); without a house number, exact m², exact price, same zone.
- Fixed rates: `EUR = USD / 1.17`, `EUR = MDL / 20`.
- 90% guard: skip inactive-marking if rate-limited, or if `links_found < 0.9 * previous run's links_found`.
- Every schema change is a numbered file in `src/db/migration/`, applied with `psql`.
- One branch per PR: `phase1/01-baseline` … `phase1/05-cleanup`. Never commit to `main`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. Legacy rows (`price_original IS NULL`) must not create a price_history row on their first re-scrape. They are initialized silently. → Task 4 test.
2. Two ads for the same apartment in one batch: the second must link to the first, not insert a second canonical. → Task 6 test (saves are sequential).
3. A rate-limited or short run must not mark listings inactive. → Task 5 test.
4. A malformed adView (missing Caracteristici, surface, floor, rooms or Fond locativ) returns `{ ok: false, reason }` and never throws. → Task 3 test.
5. When a repost is seen, the canonical row must stay active and take the repost's price/link. Otherwise the apartment flips to inactive. → Task 6 test.

---

## PR 1 — `phase1/01-baseline`

### Task 1: Schema baseline + test harness

**Files:**
- Create: `src/db/migration/000_baseline.sql`, `vitest.config.ts`, `test/helpers/db.ts`, `test/helpers/db.test.ts`
- Move: `src/db/migration/001..004_*.sql` → `src/db/migration/legacy/`
- Modify: `docker-compose.yml` (image `postgres:17`), `package.json` (`"test": "vitest run"`), `README.md` (local setup section)

**Interfaces — Produces:**
- `getTestPool(): Pool` reads `TEST_DATABASE_URL`, and throws `"Refusing to run tests against Supabase"` if the URL contains `supabase`.
- `resetTestDb(pool: Pool): Promise<void>` drops and recreates `public`, then applies every `src/db/migration/*.sql` in name order.
- `vitest.config.ts` sets `env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? ""`. `dotenv` doesn't override existing env, so `src/db/db.ts` can never reach prod in tests.
- Integration suites use `describe.skipIf(!process.env.TEST_DATABASE_URL)`.

- [ ] **Step 1:** `pg_dump "$DATABASE_URL" --schema-only --schema=public --no-owner --no-privileges > src/db/migration/000_baseline.sql`. Remove Supabase-only lines (`rls_auto_enable`, event triggers, `\restrict` lines). Keep `listing`, `price_history`, `stats_history`, `avgvanzareprice`, `insert_daily_stats`, and the indexes.
- [ ] **Step 2:** `docker compose up -d`, then `psql "$TEST_DATABASE_URL" -f src/db/migration/000_baseline.sql`. Expected: no errors. `\dt` shows 4 tables.
- [ ] **Step 3:** Write `test/helpers/db.test.ts`. `getTestPool` throws for `postgres://x@aws-1.pooler.supabase.com/db`. After `resetTestDb`, `SELECT to_regclass('public.listing')` is not null.
- [ ] **Step 4:** Implement the helpers. Run `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `chore: add prod schema baseline and test harness`.

---

## PR 2 — `phase1/02-scraper-fixes`

### Task 2: Migration 005 — new columns and tables

**Files:** Create `src/db/migration/005_phase1.sql`. Test: `test/migration.test.ts`.

**Produces (schema):**
- `listing`: `price_original NUMERIC(12,2) NULL`, `currency VARCHAR(3) NULL`, `canonical_id INT NULL REFERENCES listing(id)`, `property_kind VARCHAR(16) NOT NULL DEFAULT 'apartment'`, `city TEXT NULL`. Index on `canonical_id`.
- Backfill: `city = 'Chișinău'` where `zone` is one of the Chișinău sectors/suburbs (`Centru, Botanica, Buiucani, Râșcani, Rîșcani, Ciocana, Telecentru, Poșta Veche, Durlești, Codru, Sculeni, Dumbrava` + the Chișinău keys of `ZONE_MAP` in `src/scripts/normalizeDB.ts`); otherwise `city = zone`. Set `property_kind = 'room', rooms = 1` where `rooms = 0 AND title ILIKE 'O cameră%'`.
- `scrape_run(id SERIAL PK, started_at TIMESTAMPTZ NOT NULL, finished_at TIMESTAMPTZ, links_found INT NOT NULL, scraped_ok INT, failed INT, rate_limited BOOLEAN NOT NULL DEFAULT false, inactive_marked INT, inactive_skipped BOOLEAN NOT NULL DEFAULT false)`.
- `scrape_failure(id SERIAL PK, id_extern TEXT, url TEXT NOT NULL, reason TEXT NOT NULL, raw JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`.

- [ ] **Step 1:** Test: after `resetTestDb`, insert a listing with `zone='Botanica'`, another with `zone='Bălți'`, and an `'O cameră, 16 m²'` row with `rooms=0`. Re-run the 005 backfill statements. Assert `city` is `Chișinău` / `Bălți`, and the room row has `rooms=1, property_kind='room'`.
- [ ] **Step 2:** Run it and see it fail. Write the migration. Run it and see it pass.
- [ ] **Step 3:** Commit: `feat(db): add price_original, canonical_id, city, scrape_run tables`.

### Task 3: Fixtures + pure parser

**Files:**
- Create: `src/scraper/parse.ts`, `src/scraper/normalize.ts` (move `normalizeStreet`, `normalizeHouseNumber` from `scrape.ts`; add the `ул.`, `бул.`, `пр.` prefixes), `src/config/currency.ts`, `test/fixtures/adview/*.json`, `scripts/save-fixture.ts`, `test/parse.test.ts`, `test/currency.test.ts`
- Modify: `src/scraper/scrape.ts` (fetch + `extractAdView` + `parseAdView` only), `src/types/listing.ts`

**Produces:**
- `Listing` gains `price_original: number`, `currency: "EUR" | "USD" | "MDL"`, `property_kind: "apartment" | "room"`, `city: string`. `price` stays EUR.
- `toEur(amount: number, currency: string): number`, rounded to 2 decimals. Throws on an unknown currency.
- `extractAdView(html: string): unknown | null`: the existing brace-matching logic, returning null when `adView` is missing.
- `parseAdView(adView: any): { ok: true; listing: Listing } | { ok: false; reason: string }`. Never throws. Contains the existing sanity filters unchanged.
- Rooms: `"O cameră"` → `rooms 1, kind room`. A text with a digit uses that digit (with "sau mai multe" → that number). Anything else → `{ ok: false, reason: "unknown_rooms" }`.
- `scrape(link): Promise<ScrapeResult>`. `ScrapeResult = { ok: true; listing } | { ok: false; reason; raw?: unknown }`. Throws only `Error("RATE_LIMITED")`.

- [ ] **Step 1:** `scripts/save-fixture.ts <id_extern> <name>` fetches the page and writes `extractAdView(html)` as JSON. Save at least 15 fixtures, picking ids from prod with read-only queries: EUR/USD/MDL sale, monthly rent, daily rent, "O cameră", 5+ rooms, "Parter"/"Demisol" floor, no house number, Cyrillic street, non-Chișinău city, missing Fond locativ. Commit the fixtures.
- [ ] **Step 2:** Write `test/parse.test.ts`. One test per fixture asserts the exact `rooms`, `floor`, `currency`, `price_original`, `price`, `property_kind`, `city`, `street`. Plus malformed cases: `{}`, `{groups: []}`, and Caracteristici without surface / floor / rooms / Fond locativ each return `ok: false` with a reason (Review Focus 4). `test/currency.test.ts`: `toEur(117,'USD') === 100`, `toEur(2000,'MDL') === 100`, `toEur(5,'GBP')` throws.
- [ ] **Step 3:** Run it and see it fail. Implement. Run `npm test` and see it pass.
- [ ] **Step 4:** Commit: `refactor(scraper): pure tested parser with original price and room kind`.

### Task 4: saveListing — price history + original price

**Files:** Modify `src/services/serviceListings.ts`, `src/repositories/repositoryListings.ts`. Test: `test/saveListing.test.ts` (integration).

**Produces:**
- `type Queryable = Pick<PoolClient, "query">`.
- `saveListing(listing: Listing, db: Pool = DB): Promise<SaveOutcome>`. It runs in a transaction on a client from `db`. `SaveOutcome = "inserted" | "repost" | "price_changed" | "unchanged" | "initialized"`. (`repost` is used in Task 6.)
- Repository functions take a `Queryable` as their first argument.
- An existing row with `price_original IS NULL` gets `price_original`/`currency` set, and returns `"initialized"`, with no history row (Review Focus 1).
- If `price_original` or `currency` differ: insert `price_history(property_id = COALESCE(canonical_id, id), old_price, new_price)` (EUR), update price/price_original/currency, return `"price_changed"`.
- Every path that sees an ad sets `last_check = NOW()`, `active = true`.

- [ ] **Step 1:** Tests (local DB):
  - Insert a new listing → `"inserted"`, no history.
  - Same listing with a new `price_original` → `"price_changed"`, 1 history row with the old/new EUR values.
  - Same price again → `"unchanged"`, still 1 row.
  - Legacy row with NULL original → `"initialized"`, 0 rows.
  - USD listing with the same `price_original` but a different EUR → `"unchanged"`.
- [ ] **Step 2:** Run it and see it fail. Implement. Run it and see it pass.
- [ ] **Step 3:** Commit: `fix: restore price_history writes and compare on original price`.

### Task 5: Run loop — isolation, run record, 90% guard

**Files:** Modify `src/index.ts`, `src/repositories/repositoryListings.ts`. Create `src/scraper/runGuard.ts`. Test: `test/runGuard.test.ts`, `test/runLoop.test.ts`.

**Produces:**
- `shouldMarkInactive(args: { linksFound: number; previousLinksFound: number | null; rateLimited: boolean }): boolean`.
- `runScrape(deps: { collectLinks; scrape; saveListing; db: Pool; concurrency?: number }): Promise<RunSummary>`. It scrapes in parallel batches (default 7) with `Promise.allSettled`, then saves the successful ones **sequentially**. A failed parse inserts into `scrape_failure` (with raw). `RATE_LIMITED` stops the loop. It writes a `scrape_run` row, and calls `markInactiveSince` only if the guard passes. `src/index.ts` just calls `runScrape` with the real deps.
- `RunSummary = { linksFound; scrapedOk; failed; outcomes: Record<SaveOutcome, number>; rateLimited; inactiveMarked: number | null }`, logged as one line.

- [ ] **Step 1:** `runGuard.test.ts`:
  - `(1000, null, false)` → true
  - `(900, 1000, false)` → true
  - `(899, 1000, false)` → false
  - `(1000, 1000, true)` → false (Review Focus 3)
- [ ] **Step 2:** `runLoop.test.ts` (local DB, fake `collectLinks`/`scrape`). With 10 links, where link 3 returns `{ok:false}` and link 5 rejects, the other 8 are saved, 2 failures are recorded, and the `scrape_run` row is written. With `scrape` throwing `RATE_LIMITED` at link 4, `inactive_skipped = true` and no rows change `active`.
- [ ] **Step 3:** Run it and see it fail. Implement. Run it and see it pass.
- [ ] **Step 4:** Verify against local DB: `TEST_DATABASE_URL=… npx tsx src/scraper/samplescrape.ts` (pointed at local) shows the summary line.
- [ ] **Step 5:** Commit: `fix(scraper): isolate listings, record runs, guard inactive marking`.

---

## PR 3 — `phase1/03-repost-linking`

### Task 6: Repost matching + linking

**Files:** Create `src/dedup/rules.ts`, `src/dedup/findRepost.ts`. Modify `src/services/serviceListings.ts`, `markInactiveSince` in `src/repositories/repositoryListings.ts`. Remove `findPotentialDuplicate` and `idx_listing_dedup` (in migration `006_dedup_index.sql`, replaced by an index on `(lower(street), house_number, rooms, floor, offer_type)` with no `active` predicate). Test: `test/rules.test.ts`, extend `test/saveListing.test.ts`.

**Produces:**
- `REPOST_RULES = { windowDays: 60, m2Tolerance: 5, priceTolerance: 0.20 }` (exported; the only place to tune).
- `type MatchFields = { street; houseNumber; zone; rooms; floor; offerType; m2; priceEur }`.
- `isRepostMatch(newAd: MatchFields, old: MatchFields & { lastSeen: Date }, now: Date, rules = REPOST_RULES): boolean`. Applies the with-house rules if `newAd.houseNumber !== ""`, otherwise the exact no-house rules.
- `findRepost(db: Queryable, listing: Listing, now: Date): Promise<{ id: number; canonicalId: number; price: number } | null>`. A SQL prefilter on the exact-equality fields, then `isRepostMatch`. Picks the most recent `last_check`. Returns the canonical id (`COALESCE(canonical_id, id)`).
- In `saveListing`, a new id_extern with a match:
  - insert it with `canonical_id = match.canonicalId`
  - if its EUR price differs from the canonical's current price → price_history on the canonical
  - update the canonical row: `price`, `price_original`, `currency`, `link = this ad's link`, `last_check = NOW()`, `active = true`
  - return `"repost"`
- An existing ad that has a `canonical_id` also refreshes its canonical the same way (Review Focus 5).

- [ ] **Step 1:** `rules.test.ts`, one assertion each:
  - match at m² +5 → true; m² +5.1 → false
  - price +20% → true; +21% → false
  - `lastSeen` 60 days ago → true; 61 days ago → false
  - different floor → false
  - no house number with exact fields → true; no house number with m² off by 1 → false
- [ ] **Step 2:** `saveListing.test.ts` additions:
  - Ad A saved, then A marked inactive, then ad B (same apartment, new id, price −10%) → `"repost"`; B's `canonical_id = A.id`; A is active with B's price and link; 1 history row on A.
  - Two new ads for the same apartment saved back-to-back → the second is a `"repost"` (Review Focus 2).
  - A seen 70 days ago → B is `"inserted"`.
- [ ] **Step 3:** Run it and see it fail. Implement. Run it and see it pass.
- [ ] **Step 4:** Commit: `feat(dedup): link reposts to canonical listing with tunable rules`.

---

## PR 4 — `phase1/04-api`

### Task 7: API returns canonical apartments

**Files:** Modify `src/routes/routes.ts`. Test: `test/api.test.ts` (supertest + local DB seeded with 1 canonical, 1 repost, 1 daily rental, 1 Bălți listing).

**Produces:**
- `GET /listings`: always `canonical_id IS NULL`. `city` param defaults to `Chișinău` (`city=all` disables). Excludes `De închiriat pe zi` unless `offer_type` explicitly asks for it. New `kind` param (`apartment` | `room`). Response shape unchanged.
- `GET /listings/:id`: unchanged shape (array).
- New `GET /listings/:id/reposts`: rows where `canonical_id = :id`, ordered by `first_date`.
- `GET /listings/:id/price_history`: `ORDER BY date_change, id`.
- `/stats`, `/deals`: add `canonical_id IS NULL` to every query. Rooms stay included.

- [ ] **Step 1:** Tests:
  - Default `/listings` returns only the canonical Chișinău non-daily row, with `total = 1`.
  - `?offer_type=De închiriat pe zi` returns the daily one.
  - `?city=all` includes Bălți.
  - `/listings/:id/reposts` returns the repost.
  - `/stats.totalListings` counts canonicals only.
- [ ] **Step 2:** Run it and see it fail. Implement. Run it and see it pass.
- [ ] **Step 3:** Run the frontend against the local API (`npm start`, `cd frontend && npm run dev`). Check that /listings, /deals, /stats and one detail page load.
- [ ] **Step 4:** Commit: `feat(api): serve canonical apartments, city and daily-rental defaults`.

---

## PR 5 — `phase1/05-cleanup`

### Task 8: Link existing duplicates (dry run → apply)

**Files:** Create `src/scripts/linkDuplicates.ts`. Test: `test/linkDuplicates.test.ts`.

**Produces:**
- `planLinks(rows: ListingRow[], rules = REPOST_RULES): LinkPlan`. A pure function. It walks rows ordered by `first_date, id`, and links each row to the canonical of the most recent earlier matching row (`isRepostMatch`, with `now = row.first_date` and `lastSeen = earlier.last_check`). For each chain, it records a price change whenever consecutive ads differ in EUR price (`date_change = later.first_date`), and picks the latest ad as the source of the canonical's current state.
- `LinkPlan = { links: { id; canonicalId }[]; priceChanges: { canonicalId; oldPrice; newPrice; date }[]; canonicalUpdates: { canonicalId; fromId }[]; junkIds: number[] }`. `junkIds` = rows with `offer_type IN ('rent','sale')`.
- CLI: `tsx src/scripts/linkDuplicates.ts` (default **dry run**). Prints the counts and writes 30 sample chains to `link-report.csv`. `--apply` writes everything in one transaction: links, price_history inserts, canonical updates, and remapping existing `price_history.property_id` to canonicals, then deletes the junk rows.

- [ ] **Step 1:** Tests on in-memory rows:
  - The 3-ad Spartacus-style chain with prices 98000 → 98000 → 105000 gives 2 links and 1 price change.
  - A gap of more than 60 days starts a new chain.
  - Junk rows are listed.
- [ ] **Step 2:** Run it and see it fail. Implement. Run it and see it pass.
- [ ] **Step 3:** Run a dry run against a local copy of prod data (`pg_dump --data-only` from prod → local). Expected: about 3.5k chains and 4–5k links. Share the counts and `link-report.csv` with the owner. **Stop until the owner approves.**
- [ ] **Step 4:** After approval, run `--apply` on local and re-check the counts. Then the owner runs it against prod.
- [ ] **Step 5:** Commit: `feat(scripts): link existing reposts and rebuild price history`.

---

## Deploying
The cleanup script refuses to run once any `canonical_id` is set, and the new scraper sets `canonical_id` on its first run. So the cleanup must run **before** the new scraper code reaches `main`:

1. Apply `005_phase1.sql` and `006_dedup_index.sql` to Supabase (`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f …`). The old code keeps working with the new columns.
2. Run `npx tsx src/scripts/linkDuplicates.ts` (dry run), review it, then `--apply`, from the `phase1/05-cleanup` branch, against prod.
3. Merge the 5 PRs in order, all before the next 03:00 UTC scrape.

The scraper (GitHub Actions) and the API (Vercel) deploy from `main`.
