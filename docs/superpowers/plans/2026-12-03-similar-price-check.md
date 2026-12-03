# Similar-listings price check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every active listing gets a verdict (under / fair / over market) computed nightly against similar listings, served by the v2 API, plus an endpoint listing those similar ads.

**Architecture:** One SQL function `similar_pairs(only_id)` defines "similar" once (used by the nightly bulk refresh and by the per-listing endpoint). `refresh_listing_card()` keeps copying `listing_enriched`, then fills new `sim_*` columns at the end of `listing_card` from the pairs. The v2 API adds those columns to every card and gets `GET /v2/listings/:id/similar`.

**Tech Stack:** Postgres 17 (Supabase), Express 5, vitest + supertest against the local Docker DB (`npm run test:db`).

**Spec:** `docs/superpowers/specs/2026-12-03-frontend-v3-design.md` → "The price check (similar listings)".

## Global Constraints
- Compared value: sale → price/m²; monthly rent → price; daily rent → price per night (`price`).
- Similar = active, `canonical_id IS NULL`, same `offer_type`, same `property_kind`, same rooms (`rooms IS NOT DISTINCT FROM`; houses/duplex/townhouse ignore rooms), `m2` within ±25% of the listing's m², and for `Vând` and `De închiriat lunar` the same `housing_type`.
- Scope: same `zone` (and city); if < 8 matches → within 2 km (needs lat/lon on both); if < 8 → same `city`.
- Verdict vs the median: diff ≤ −10% → `under`; ≥ +10% → `over`; else `fair`. < 5 matches → no verdict (`verdict` NULL, `sim_n` still stored).
- Junk never compares and never gets a verdict: sale apartments < 500 €/m², sale houses < 300 €/m², monthly rent < 4 €/m², m2 NULL or ≤ 0, price ≤ 0; a listing more than 50% under its median gets no verdict (typo rule kept from 008).
- Stored columns (end of `listing_card`): `sim_n int`, `sim_scope text` (`zone|2km|city`), `sim_median numeric`, `sim_diff_pct numeric(6,1)` (signed, negative = cheaper), `sim_cheaper_share int` (0–10: how many of 10 similar cost more), `verdict text` (`under|fair|over`), `sim_points numeric[]` (21 percentiles 0, 5 … 100).
- Nightly refresh must stay well inside the 300-minute run; record its time on prod.

## Review Focus
1. Listing without lat/lon → skips the 2 km step, goes zone → city (test in Task 1).
2. Garsonieră (`rooms = 0`) and rooms NULL apartments → match only their own kind (Task 1, rooms test).
3. A listing whose zone has 0 other ads but the city has plenty → city scope, verdict present (Task 1).
4. Reposts (`canonical_id` set) and inactive ads → neither get a verdict nor count as matches (Task 1).
5. `/similar` for an unknown id, a repost id, or a listing with no verdict → 404 / redirect / empty list with `n` (Task 2).

---

### Task 1: `similar_pairs` + nightly verdict columns

**Files:**
- Create: `src/db/migration/011_similar.sql`
- Create: `test/similar.test.ts`
- Modify: `test/listingCard.test.ts` (column test: `listing_card` starts with every `listing_enriched` column, then the `sim_*` columns)

**Interfaces:**
- Produces: `similar_pairs(only_id int DEFAULT NULL) RETURNS TABLE(id int, match_id int, v numeric, mv numeric, scope int)` where scope 0 = same zone, 1 = within 2 km (not same zone), 2 = same city only; `refresh_listing_similar()`; `refresh_listing_card()` now ends by calling it.

- [ ] **Step 1: Write failing tests** in `test/similar.test.ts` (seed with `test/helpers/seed.ts`, then `SELECT refresh_listing_card()`, read `listing_card`):
  - `uses the zone when it has 8 matches`: 9 sale flats 2 rooms 50 m² Botanica at 1000 €/m² + target at 800 €/m² → `sim_scope='zone'`, `sim_n=9`, `sim_median=1000`, `sim_diff_pct=-20.0`, `verdict='under'`, `sim_cheaper_share=10`, `array_length(sim_points,1)=21`.
  - `widens to 2 km, then the city`: 3 matches in zone + 6 within 2 km → `2km`, n 9; without coords → `city`.
  - `no verdict under 5 matches`: 4 matches → `verdict IS NULL`, `sim_n=4`.
  - thresholds: target at −9.9% → `fair`; +10% → `over`; −10% → `under`.
  - `rooms, kind, building type and size must match`: a 3-room, a house, a `Construcţii noi`, a 70 m² (±25% of 50 excluded) do not count.
  - `houses ignore rooms`: houses with different/null rooms of similar m² match.
  - `daily and monthly compare the price, sales €/m²`.
  - `reposts and inactive ads are skipped` (no verdict for them, not counted).
  - `junk and typos get no verdict`: sale flat at 300 €/m²; flat at 40% of median.

- [ ] **Step 2:** `npm run test:db -- test/similar.test.ts` → FAIL (column `sim_n` does not exist).

- [ ] **Step 3: Implement `011_similar.sql`** (safe to re-run): `ALTER TABLE listing_card ADD COLUMN IF NOT EXISTS …` for the 7 columns; `similar_pairs` as a `LANGUAGE sql STABLE` function over `listing_card` (value expression and junk filter from Global Constraints; distance via haversine on lat/lon, 2000 m); `refresh_listing_similar()` aggregates pairs per id with `FILTER (WHERE scope <= k)` for k = 0,1,2, picks the first scope with ≥ 8 (else the city), computes median, 21-point `percentile_cont(ARRAY[...])`, cheaper share = round(10 × count(mv > v) / n), diff, verdict, typo rule; one `UPDATE listing_card … FROM (…)` after `UPDATE listing_card SET sim_* = NULL`. Redefine `refresh_listing_card()` to `DELETE; INSERT INTO listing_card SELECT * FROM listing_enriched; SELECT refresh_listing_similar();` (extra trailing columns take defaults). Index `listing_card (offer_type, property_kind, rooms) WHERE canonical_id IS NULL AND active`.

- [ ] **Step 4:** `npm run test:db` → all pass (whole suite, incl. updated `listingCard.test.ts`).

- [ ] **Step 5: Commit** `feat(db): similar-listings verdict computed nightly`.

### Task 2: API fields + `GET /v2/listings/:id/similar`

**Files:**
- Modify: `src/api/listingFilters.ts` (`CARD_COLUMNS` += `verdict, sim_n, sim_scope, sim_median, sim_diff_pct, sim_cheaper_share, sim_points`; `toCard` converts `sim_median`, `sim_diff_pct` to numbers and `sim_points` to `number[]`)
- Modify: `src/api/v2.ts` (new route)
- Test: `test/apiV2Similar.test.ts`

**Interfaces:**
- Consumes: `similar_pairs(only_id)` from Task 1.
- Produces: `GET /v2/listings/:id/similar?limit=24` → `{ scope, n, median, verdict, values: number[] /* all matched values in scope, ascending */, items: Card[] /* closest value first, up to limit (max 60) */ }`. Unknown id → 404; repost → `{ redirectTo }`.

- [ ] **Step 1: Write failing tests**: card from `/v2/listings` carries `verdict:'under'`, `sim_n:9`, numeric `sim_diff_pct:-20`; `/similar` returns n 9, 9 values ascending, items ordered by closeness, scope `zone`; unknown id 404; repost id → redirectTo; listing with 3 matches → `verdict:null`, `n:3`.
- [ ] **Step 2:** `npm run test:db -- test/apiV2Similar.test.ts` → FAIL.
- [ ] **Step 3: Implement** the route: pick the listing's stored `sim_scope` (fall back to `city` when NULL), select pairs with `scope <= chosen`, join `listing_card` for cards.
- [ ] **Step 4:** `npm run test:db` → all pass.
- [ ] **Step 5: Commit** `feat(api): verdict fields on cards and /v2/listings/:id/similar`.

### Task 3: Apply on production and report
- [ ] Open a PR; after CI passes and the owner agrees, merge.
- [ ] Apply `011_similar.sql` on Supabase, run `SELECT refresh_listing_card()` and time it.
- [ ] Report: refresh time; share of active listings with a verdict per service (monthly / sale flats / houses / daily); split under/fair/over; scope split; 5 example listings per service with their verdict.
