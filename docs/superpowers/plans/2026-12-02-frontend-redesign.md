# Frontend Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the RentRadar website: rich URL-based search, deals, price drops, zones, stats, saved/compare, with photos and a map, on a new data/API layer.

**Architecture:** Two parts, two PRs. **Part A** (data + API): migration 008, parser stores photos/coordinates/floors/posted date, a SQL view `listing_enriched` that computes €/m², zone averages, discounts, drops and repost counts once for every endpoint, zone stats history, and new read-only `/v2/*` endpoints (old endpoints untouched, so the current site keeps working). **Part B** (frontend): a new design system and every page rebuilt as server components on `/v2`, client components only for filters, gallery, map and saved items.

**Tech Stack:** Node/TypeScript ESM, Express 5, pg, Postgres 17, Vitest 4 + supertest; Next.js 16.3 App Router, React 19, Tailwind 4, leaflet + react-leaflet.

**Spec:** `docs/superpowers/specs/2026-12-02-frontend-redesign-design.md`

## Global Constraints
- The anti-goals in the spec are acceptance criteria: no gradients, glass, emoji, decorative icons, "dream home" copy; one accent colour; tabular numbers; plain Romanian copy.
- Never show "null", "NaN", "undefined" or "0 €" for missing data: omit the part.
- Photos: `<img>` from `https://i.simpalsmedia.com/999.md/BoardImages/{320x240|900x900}/{file}`; never Next's image optimizer, never stored by us. Everything works without photos.
- Map: Leaflet + OpenStreetMap tiles with attribution, loaded only in map views.
- API: unknown or invalid query values are ignored, never a 500 (lookups use `Object.hasOwn`). `/v2` responses send `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400`.
- Deal rules: compare with active canonical listings in the same city, zone, kind group, offer type and room group (1, 2, 3, 4+; houses one group); group needs ≥ 10 listings; exclude sale < €500/m² (apartments), < €300/m² (houses), monthly rent < €4/m²; a listing more than 50% under its group's average gets no discount (treated as a typo).
- Default city: "Chișinău" (municipality). `oras=toata-moldova` means all cities.
- Old routes `/listings`, `/listings/[id]`, `/deals`, `/stats` permanently redirect to `/cauta`, `/anunt/[id]`, `/oferte`, `/statistici`.
- Tests: `npm run test:db` (local `rentradar_test`). Never touch prod from tests. Fixtures in a public repo: no real photo names, phones or owners.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. A filter that doesn't apply to the chosen property type (rooms or floor with houses, land with apartments) is ignored, never turning results into zero. → Task 4.
2. A group under 10 listings has no zone average: no "sub media" badge, `discount_pct` null, never 0 or NaN. → Task 3.
3. Zone and city names with diacritics (Râșcani, Poșta Veche, Bălți, Durlești) round-trip through slugs and URLs. → Tasks 6 and 8.
4. A saved or linked id that is now a repost (non-canonical) resolves to its apartment; a missing id gives a "nu mai există" state, not a crash. → Tasks 5 and 14.
5. A listing with no photo and no coordinates renders a complete card and page, and is counted but not drawn on the map. → Tasks 9 and 11.

---

## Part A — data and API (PR 1)

### Task 1: Migration 008

**Files:** Create `src/db/migration/008_redesign.sql`. Test: `test/migration008.test.ts`.

**Produces (schema):**
- `listing`: `images TEXT[]`, `lat NUMERIC(9,6)`, `lon NUMERIC(9,6)`, `total_floors INT`, `posted_at TIMESTAMPTZ` (all nullable).
- `UPDATE listing SET zone = 'Râșcani' WHERE zone = 'Rîșcani'`.
- Table `zone_daily_stats (date DATE, city TEXT, zone TEXT, kind_group TEXT, offer_type TEXT, rooms_group TEXT, count INT, avg_price NUMERIC(12,2), avg_price_m2 NUMERIC(10,2), estimated BOOLEAN NOT NULL DEFAULT false, PRIMARY KEY (date, city, zone, kind_group, offer_type, rooms_group))`, with RLS enabled.
- `kind_group`: 'apartments' | 'houses'. `rooms_group`: '1' | '2' | '3' | '4+' for apartments (rooms ≥ 4 → '4+', room kind → '1'), 'all' for houses.
- View `listing_enriched`: every `listing` column plus
  - `kind_group`, `rooms_group`
  - `price_per_m2` = round(price / m2, 2)
  - `zone_avg_price_m2`: average over active canonical rows in the same (city, zone, kind_group, offer_type, rooms_group) after the exclusions in Global Constraints; NULL when that group has < 10 rows
  - `discount_pct` = round((1 − ppm / avg) × 100, 1), NULL when the average is NULL
  - `last_drop_amount`, `last_drop_date`: the newest `price_history` row with new < old
  - `repost_count`: rows with `canonical_id = id`
  - `first_seen`: least `first_date` over the listing and its reposts

- [ ] **Step 1:** Tests, after `resetTestDb`:
  - The new columns accept values.
  - A 'Rîșcani' row inserted before migration 008 reads 'Râșcani' (insert, then re-run the 008 file).
  - The view gives 11 Botanica 2-room sale listings priced at €1000–€2000/m²: `zone_avg_price_m2` is their mean and `discount_pct` is correct for one row.
  - With only 9 of them, `zone_avg_price_m2` and `discount_pct` are NULL.
  - A house never affects an apartment group's average.
  - A listing with a drop (history 100000 → 90000) has `last_drop_amount = 10000`.
- [ ] **Step 2:** Run it and see it fail. Write the migration. Run it and see it pass. Commit `feat(db): redesign columns, zone stats and enriched listing view`.

### Task 2: Parser stores photos, map point, floors, posted date

**Files:**
- Modify `src/scraper/parseCommon.ts`, `src/scraper/parse.ts`, `src/types/listing.ts`, `src/repositories/repositoryListings.ts` (insert + `updateSeenListing`), `test/helpers/listing.ts`
- Test: `test/parseRedesign.test.ts`

**Produces:**
- `Listing` gains `images: string[]`, `lat: number | null`, `lon: number | null`, `total_floors: number | null`, `posted_at: string | null`.
- `parseCommon` reads `images.value` (strings ending `.jpg|.jpeg|.png|.webp`, max 30), `mapPoint.value` (lat/lon → numbers; NULL if `is_invalid` or missing) and `postedIso`.
- The apartment parser reads `total_floors` from "Număr de etaje". Houses: null.
- `normalizeZone(zone: string): string` in `src/scraper/normalize.ts` maps 'Rîșcani' → 'Râșcani', used for `zone`.

- [ ] **Step 1:** Tests use fixture `sale-eur-botanica` with these fields injected in the test (made-up names `a1.jpg`, `b2.jpg`; lat 47.01, lon 28.86):
  - Parsed `images`, `lat`, `lon`, `posted_at` match.
  - `mapPoint` with `is_invalid` → `lat`/`lon` null.
  - No `images` → `[]`.
  - `total_floors` equals the fixture's "Număr de etaje".
  - A district 'Rîșcani' → zone 'Râșcani'.
  - `saveListing` stores and then updates `images` (integration).
- [ ] **Step 2:** Run it and see it fail. Implement. Run `npm run test:db` and see it pass. Commit `feat(scraper): store photos, map point, floors and posted date`.

### Task 3: Zone stats (nightly + 90-day estimated backfill)

**Files:** Create `src/stats/zoneStats.ts` and `src/scripts/backfillZoneStats.ts`. Modify `src/scraper/runScrape.ts` (call after inactive marking). Test: `test/zoneStats.test.ts`.

**Produces:**
- `recordZoneStats(db: Queryable, date: Date): Promise<number>` upserts from active canonical listings (`estimated=false`, overwrites an estimated row for that date).
- `backfillZoneStats(db: Queryable, today: Date, days = 90): Promise<number>` inserts estimated rows for days with none. A listing counts on day d if `first_date ≤ d ≤ coalesce(last_check, first_date)`; its price on d is the `new_price` of the last history change ≤ d, else the `old_price` of its first change, else the current price. It never overwrites a non-estimated row.
- CLI: `npx tsx src/scripts/backfillZoneStats.ts` (dry-run count) and `--apply`.

- [ ] **Step 1:** Tests:
  - `recordZoneStats` counts and averages per group, matching a hand-computed fixture.
  - A listing first seen 10 days ago at 100000 that dropped to 90000 five days ago appears at 100000 on day −7 and 90000 on day −3.
  - The backfill marks `estimated=true` and skips days that already have a real row.
  - `runScrape` writes today's rows.
- [ ] **Step 2:** Run it and see it fail. Implement. Run it and see it pass. Commit `feat(stats): zone daily stats with estimated backfill`.

### Task 4: `/v2/listings` search

**Files:** Create `src/api/listingFilters.ts`, `src/api/v2.ts` (Express router mounted at `/v2` in `src/routes/routes.ts`, with the cache header middleware). Test: `test/apiV2Listings.test.ts`.

**Produces:**
- `parseListingFilters(query: Record<string, unknown>): ListingFilters` and `buildWhere(f: ListingFilters): { sql: string; params: unknown[] }` (over `listing_enriched`; canonical only).
- Query params (API side, English):
  - `city` (name, or `all`)
  - `offer` (`sale`|`rent`|`daily`)
  - `kind` (`apartments`|`houses`|single kind)
  - `rooms` (csv of 1,2,3,4; 4 = 4+)
  - `zones` (csv of names)
  - `priceMin`, `priceMax`, `m2Min`, `m2Max`, `ppmMax`
  - `floorMin`, `floorMax`, `notFirst`, `notLast` (needs `total_floors`)
  - `housing` (`new`|`secondary`)
  - `landMin`, `landMax`, `levels`
  - `dropped`, `belowAvg`, `photos`, `withMap` (`1`)
  - `days`, `active` (default active only; `all`)
  - `sort` (`newest`|`price_asc`|`price_desc`|`ppm_asc`|`discount`|`drop`|`m2_desc`|`land_desc`)
  - `page`, `limit` (max 48, default 24)
  - `view=map` returns `{ points: {id, lat, lon, price, kind}[], withoutCoords: number }`
- List response: `{ items: CardItem[], total: number, page: number, pageSize: number }`.
- `CardItem` = `{ id, offer_type, property_kind, price, price_per_m2, m2, rooms, floor, total_floors, land_area, levels, zone, city, thumb (first image or null), discount_pct, zone_avg_price_m2, last_drop_amount, last_drop_date, repost_count, first_seen, active }`.
- Apartment-only filters are ignored when `kind` is houses, and house-only filters when `kind` is apartments.

- [ ] **Step 1:** Tests:
  - Each filter narrows a known seed.
  - `kind=houses&rooms=2` returns all houses (Review Focus 1).
  - `kind=apartments&landMin=5` returns all apartments.
  - `sort=constructor` and `kind=__proto__` → 200 with the defaults.
  - `minLand=` (empty) is ignored.
  - `notLast` excludes floor = total_floors.
  - `view=map` counts listings without coordinates.
  - Responses carry the Cache-Control header.
- [ ] **Step 2:** Run it and see it fail. Implement. Run it and see it pass. Commit `feat(api): v2 listing search`.

### Task 5: `/v2/listings/:id` detail

**Files:** Modify `src/api/v2.ts`. Test: `test/apiV2Detail.test.ts`.

**Produces:** `GET /v2/listings/:id` →
- `{ listing: CardItem & { title, street, house_number, housing_type, images, lat, lon, link, last_check, posted_at }, history: {date, old_price, new_price}[], reposts: {id, first_date, last_check, price, link}[], similar: CardItem[] (≤ 6: same city, zone, offer, rooms_group / kind_group, active, price within ±15%, not itself) }`
- A repost id returns 200 with `{ redirectTo: canonicalId }`; an unknown or non-numeric id returns 404 `{ error: "not_found" }`.

- [ ] **Step 1:** Tests:
  - A full payload for a seeded listing with 2 reposts and 1 drop.
  - A repost id gives `redirectTo` (Review Focus 4).
  - `abc` and `999999` → 404.
  - `similar` never contains the listing itself or anything > 15% away.
- [ ] **Step 2:** Red, implement, green. Commit `feat(api): v2 listing detail`.

### Task 6: `/v2/deals`, `/v2/price-drops`, `/v2/facets`, `/v2/zones`, `/v2/stats`

**Files:** Modify `src/api/v2.ts`; create `src/api/slug.ts`. Test: `test/apiV2Market.test.ts`.

**Produces:**
- `slugify(name: string): string` (strip diacritics, lowercase, spaces → '-': "Poșta Veche" → "posta-veche", "Râșcani" → "rascani") and `zoneFromSlug(db, city, slug)`.
- `/v2/deals?<same filters>`: active items with `discount_pct > 0`, sorted by `discount_pct` desc; same response as search.
- `/v2/price-drops?<same filters>&minDropPct`: items with `last_drop_date` within 30 days, sorted by `last_drop_date` desc, then by amount.
- `/v2/facets?<filters>` → `{ cities: {name, slug, count}[], zones: {name, slug, count, group: 'sector'|'suburb'|'other'}[], price: {min, max}, m2: {min, max}, land: {min, max} }`. Counts ignore the zone filter itself. 'sector' = Botanica, Buiucani, Centru, Ciocana, Râșcani.
- `/v2/zones?city=` → `{ zones: {name, slug, active, saleAvgM2, rentAvg: {'1','2','3','4+'}, change30dPct}[] }`. `change30dPct` comes from `zone_daily_stats` (null if either end is missing). Zones with < 20 active listings are grouped under `other`.
- `/v2/zones/:slug?city=` → `{ zone, numbers, trend: {date, avgM2, estimated}[] (90 days, sale apartments), byRooms, deals: CardItem[6], newest: CardItem[6] }`. Unknown slug → 404.
- `/v2/stats?city=` → `{ trendSale, trendRent (90 days, with estimated flags), byRooms, byHousing, houses, supply: {date, newCount, activeCount}[] }`.

- [ ] **Step 1:** Tests:
  - Deals include only `discount_pct > 0`, never from groups < 10, and never a €450/m² sale apartment.
  - Price drops are newest first, and `minDropPct=10` filters.
  - Facets zone counts ignore the selected zone.
  - `slugify` on the 4 names in Review Focus 3, and `zoneFromSlug` round-trips them.
  - Zones: `change30dPct` is computed from seeded `zone_daily_stats`, null when missing.
  - Unknown zone slug → 404.
- [ ] **Step 2:** Red, implement, green. Commit `feat(api): v2 deals, drops, facets, zones, stats`.

### Task 7: Sample run, backfill dry run, PR 1

- [ ] **Step 1:** Run `samplescrape` against the local DB copy (008 applied). Expected: new rows have `images`, most have `lat`/`lon`, apartments have `total_floors`.
- [ ] **Step 2:** Run `backfillZoneStats --apply` locally. Expected: about 90 × groups rows with `estimated = true`, and `/v2/zones/botanica` shows a 90-day trend.
- [ ] **Step 3:** Hit every `/v2` endpoint locally and check the shapes.
- [ ] **Step 4:** Add a "Redesign rollout" section to this plan: apply 008 to Supabase (outside 03:00 UTC; check that `listing_enriched` query time on prod is < 300 ms with `EXPLAIN ANALYZE`) → merge PR 1 → run the backfill on prod (with the owner's OK) → wait one nightly run (photos filled) → Part B.
- [ ] **Step 5:** Commit `chore: redesign data sample run and rollout notes`. Run the final review for Part A, then open PR 1.

---

## Part B — frontend (PR 2, new branch from main after PR 1)

All pages live under `frontend/app/`. Shared code lives in `frontend/app/lib/`. Pure lib functions are tested from the root suite as `test/frontend/*.test.ts`, which `vitest.config.ts` already picks up.

### Task 8: Design system, shell, lib

**Files:**
- Rewrite `frontend/app/globals.css`, `layout.tsx`, `components/navbar.tsx`, `components/footer.tsx`
- Create:
  - `lib/api.ts`: `apiGet<T>(path, params): Promise<T>`, server-side with `next: { revalidate: 3600 }`
  - `lib/format.ts`: `eur(n)`, `eurM2(n)`, `pct(n)`, `relDate(iso)`, `listingLine(item)`
  - `lib/search.ts`: `toApiParams(urlParams)` and `toUrlParams(filters)`, mapping the Romanian URL keys `tip, proprietate, camere, zona, oras, pret_min, pret_max, mp_min, mp_max, pret_mp_max, etaj_min, etaj_max, nu_primul, nu_ultimul, fond, teren_min, teren_max, nivele, scazute, sub_medie, zile, poze, harta, inactive, sort, pagina, vedere` to the `/v2` params
  - `lib/photos.ts`: `photoUrl(file, size)`
- Test: `test/frontend/lib.test.ts`

- [ ] **Step 1:** Load the `impeccable` skill. Produce the design system inside the spec's §1: paper background, ink text, one accent, tabular figures, a heading face and a text face (not Big Shoulders Stencil), 2–4px radius on inputs/photos only, dark mode through `prefers-color-scheme`. Record the choices in `frontend/DESIGN.md`.
- [ ] **Step 2:** Tests:
  - `toUrlParams(toApiParams(x))` round-trips a full filter set, including `zona=rascani,posta-veche`.
  - `eur(55330)` → "55.330 €".
  - `listingLine` for an apartment → "2 camere · 54 m² · etaj 3/9 · Botanica". For a house → "Casă · 140 m² · 6 ari · 2 nivele · Durlești". With nulls, parts are omitted and no "null" appears.
- [ ] **Step 3:** Red, implement, green. `cd frontend && npm run build` passes. Commit `feat(frontend): design system, shell and lib`.

### Task 9: Listing card and shared UI

**Files:** Create `frontend/app/components/ListingCard.tsx` (`variant: "row" | "tile"`), `Badge.tsx`, `PhotoOrPlaceholder.tsx`, `SaveButton.tsx` (client; localStorage key `rr:saved`, try/catch), `Pagination.tsx`, `EmptyState.tsx`.

- [ ] **Step 1:** Build the components, then a temporary `/dev/cards` page with 6 fixture items: with/without photo, house, drop, below average, repost, inactive.
- [ ] **Step 2:** Check in the browser at 375px and 1280px: no "null", the placeholder looks deliberate (Review Focus 5). Delete the dev page. Commit `feat(frontend): listing card and shared UI`.

### Task 10: Search page `/cauta`

**Files:**
- Create `frontend/app/cauta/page.tsx` (server: reads searchParams, fetches `/v2/listings` + `/v2/facets`)
- Create `cauta/Filters.tsx` (client; desktop column, mobile sheet with "Arată N anunțuri"), `cauta/ActiveChips.tsx`, `cauta/SortSelect.tsx`, `cauta/ViewToggle.tsx`
- Behaviour: filters write the URL with `router.replace` + `useTransition`, debounced 300 ms; filters that don't apply to the property type are hidden.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Browser check:
  - Each filter changes the URL and the results.
  - Back/forward restores state.
  - A pasted URL reproduces the search.
  - Chips remove single filters.
  - The mobile sheet count matches the results.
  - Houses hide the rooms/floor filters.
- [ ] **Step 3:** `npm run build` passes. Commit `feat(frontend): search page`.

### Task 11: Map view

**Files:** Create `frontend/app/cauta/MapView.tsx` (client, dynamic import with `ssr:false`; leaflet + react-leaflet; OSM attribution; clustered markers only if > 500 points, via simple grid bucketing, no extra library). Add `leaflet` and `react-leaflet` to frontend dependencies.

- [ ] **Step 1:** Implement. "N anunțuri fără locație" shows under the map (Review Focus 5).
- [ ] **Step 2:** Browser check: markers open a mini card linking to `/anunt/[id]`. The map code isn't in the list view's bundle (check `.next` build output). Commit `feat(frontend): map view`.

### Task 12: Listing page `/anunt/[id]`

**Files:**
- Create `frontend/app/anunt/[id]/page.tsx` (server; `redirectTo` → `redirect()`; 404 → the "nu mai există" state), `Gallery.tsx` (client; keyboard + swipe), `PriceHistoryChart.tsx` (SVG), `RepostTimeline.tsx`, `ZoneComparison.tsx`, `MiniMap.tsx`
- `generateMetadata` gives the title "2 camere, 54 m², Botanica — 55.330 €"

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Browser check on 4 listings: with drops and reposts, a house, no photos/coordinates, and a repost id (redirects). Commit `feat(frontend): listing page`.

### Task 13: Deals `/oferte` and price drops `/scaderi`

**Files:** Create `frontend/app/oferte/page.tsx` (tabs: Apartamente vânzare / Apartamente chirie / Case, plus zone filter), `frontend/app/scaderi/page.tsx` (filters: offer, property, zone, min %). Both reuse `ListingCard` and `Pagination`.

- [ ] **Step 1:** Implement. Each deal shows the reference line "12% sub media (2 camere, Botanica: 1.180 €/m²)".
- [ ] **Step 2:** Browser check and build. Commit `feat(frontend): deals and price drops`.

### Task 14: Zones, stats, home, saved, redirects

**Files:**
- Create:
  - `frontend/app/zone/page.tsx` (sortable table)
  - `zone/[slug]/page.tsx`
  - `statistici/page.tsx`
  - `components/TrendChart.tsx` (SVG; estimated days drawn lighter, with the note "estimat din istoricul anunțurilor")
  - `salvate/page.tsx` (client; reads `rr:saved`, fetches each id, follows `redirectTo`, shows "nu mai există" for 404; compare table up to 4)
- Rewrite `frontend/app/page.tsx` (quick search → `/cauta`, market pulse, 6 deals, latest drops, zone list)
- Add redirects in `frontend/next.config.ts`
- Delete the old pages

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Browser check:
  - Every page at 375px and 1280px.
  - Old URLs redirect.
  - Saved survives reload.
  - A saved repost id shows its apartment (Review Focus 4).
  - Zone slugs with diacritics work (Review Focus 3).
- [ ] **Step 3:** Build. Commit `feat(frontend): zones, stats, home, saved`.

### Task 15: Polish pass and PR 2

- [ ] **Step 1:** Run the `impeccable` critique/audit on every page against the anti-goals: accessibility (keyboard, focus, contrast AA, reduced motion) and copy (plain Romanian, no filler). Fix what it finds.
- [ ] **Step 2:** Performance: production build; measure search page load and filter change on a throttled mobile profile. Targets are < 2 s interactive and < 700 ms per filter change.
- [ ] **Step 3:** Run a scripted browser pass over all routes: no "null"/"NaN"/"undefined" in page text, and no console errors.
- [ ] **Step 4:** Commit `chore(frontend): polish pass`. Run the final review, then open PR 2.

## Redesign rollout

Part A was checked on the local copy of prod (2026-12-02):
- 008 applies in < 1 s, and the view takes 66 ms over 18.5k active listings.
- The sample run stores photos and map points: houses 74%, apartments 38%. Older rows fill in as they're re-seen.
- The 90-day backfill took 8 s for 29k rows.
- Every `/v2` endpoint answers in < 0.3 s, `/v2/stats` in 0.7 s.

Two issues found and fixed during that check:
- A CTE was re-aggregated per row, so `/v2/stats` took 24 s. It now uses MATERIALIZED CTEs.
- Typo prices topped the deals. Rent under €4/m² is now junk, and a listing more than 50% under its group's average gets no discount.

Steps:
1. Apply `008_redesign.sql` to Supabase, outside 03:00–07:00 UTC, in one transaction with `lock_timeout`. Check `EXPLAIN ANALYZE` on a `/v2/stats` query (< 1 s).
2. Merge PR 1 (API + scraper). The old site keeps working: the old routes are untouched. Then re-run 008 once (it's idempotent): a nightly run with the old code in between writes "Rîșcani" and cedilla spellings back.
3. Run `npx tsx src/scripts/backfillZoneStats.ts --apply` against prod.
4. The next nightly run fills photos, map points and floors for every active listing, and writes the first real `zone_daily_stats`.
5. Part B (frontend) goes on a new branch from main.
