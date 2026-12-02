# Houses — Design

Status: draft, 2026-12-02. Builds on Phase 1 (`2026-12-02-phase1-data-quality.md`), which is live.

## Why
RentRadar only tracks apartments. The owner wants houses tracked the same way, so people can:
- follow house prices over time,
- find house deals (priced below similar houses),
- later get Telegram alerts for houses (new listings, price drops).

So houses must flow through everything apartments already use: price history, repost linking, scrape runs, the inactive guard, the API, stats and deals.

## Goals
- Scrape 999.md `real-estate/house-and-garden` daily, alongside apartments.
- Store houses in the existing `listing` table with their own kind and house-specific fields.
- Repost linking, price history and the inactive guard work for houses.
- API, stats and deals can show houses on their own; the frontend lets people browse them.

## Non-goals
- Land plots without a house, commercial property, garages.
- A frontend redesign (planned separately). Frontend changes here are the minimum needed to see houses.
- The Telegram bot itself.

## Anti-goals (a failure even if it "works")
- House prices leaking into apartment stats/deals (apartment numbers on the site change because houses were mixed in).
- Houses breaking apartment scraping (one failing category must not stop the other, or deactivate the other's listings).
- Duplicate houses: the same house showing up many times, the problem Phase 1 just fixed for apartments.

## What 999.md gives us (recon, 2026-12-02)
- Category page `https://999.md/ro/list/real-estate/house-and-garden?page=N`, same list markup as apartments (`[data-testid="infinite-ads-list"]`), ~80 ads per page.
- Same adView JSON shape. In `Caracteristici`:
  - `Tip`: `Casă`, `Duplex`, `Townhouse` (others possible).
  - `Suprafața totală` (m²), sometimes `Suprafață locativă`.
  - `Nivele`: "1 etaj", "2 etaje", …
  - `Suprafața terenului`: land area in **ari** (1 ar = 100 m²). Missing for many rentals. Sometimes clearly entered in m² ("7800 ari").
  - `Număr de camere`: present but usually empty.
  - **No** `Etaj` (floor), **no** `Fond locativ`.
- Offer types are the same three: `Vând`, `De închiriat lunar`, `De închiriat pe zi`.
- Location fields (`region`, `city`, `district`, `street`, `appartment`) are the same as for apartments.

## Approaches considered
- **A. Same `listing` table, new kinds + 2 columns (chosen by the owner).** One pipeline, one price history, one place for the bot to read. Cost: a few columns stay empty depending on the kind.
- B. Separate `house` table and scraper: cleaner columns, but duplicates saving, price history, linking and the API, so every future fix and the bot would be done twice.
- C. One table with a JSON "extras" column: flexible, but filtering, sorting and deals on land area become awkward SQL.

## Design

### Data model — migration `007_houses.sql`
- `listing.property_kind` gains values `house`, `duplex`, `townhouse` (existing: `apartment`, `room`). Mapping from `Tip`: `Casă`→`house`, `Duplex`→`duplex`, `Townhouse`→`townhouse`; any other `Tip` is rejected with reason `unknown_house_type` (logged in `scrape_failure`, so we see what else exists).
- New nullable columns:
  - `land_area NUMERIC(10,2)`, in ari.
  - `levels INTEGER`.
- `rooms` and `floor` become nullable (`DROP NOT NULL`). Houses store NULL for both. Apartments are unchanged.
- New index on `(property_kind, offer_type, city)` for the house list and deals queries.
- *(My call)* `insert_daily_stats()` (production DB function, from the baseline) is redefined to count apartments and rooms only, still over all rows as today (no canonical filter), so the history graph doesn't jump when houses arrive.

### Scraping
- `collectLinks(category, pages)`: the category becomes a parameter (`apartments-and-rooms` | `house-and-garden`). Same Playwright logic.
- `src/index.ts` collects both categories and merges the links into one run (one `scrape_run` row). Each category's link count is stored separately: `scrape_run.links_by_category JSONB`, e.g. `{"apartments": 16800, "houses": 4200}`.
- **Inactive guard per category.** The 90% / 10%-failed rules apply to each category on its own, comparing against that category's best of the last 7 runs. Listings are only marked inactive in categories that passed. (Today `markInactiveSince` covers everything; it gains a kind filter.) This keeps a blocked house category from deactivating apartments and the other way around.
- Links are still scraped in ascending id order across both categories (Phase 1 rule).
- *(My call)* The "more than 10% failed" guard counts only failures that say something about the **site**: fetch errors, non-200 pages, save errors. Parse rejections (`sanity_check`, `unknown_house_type`, missing fields) describe the **ad** and no longer count. This applies to apartments too. Otherwise the many odd house ads would stop houses from ever being marked inactive.
- *(Fact, 2026-12-02)* Nightly runs currently take ~3 h. Houses add ~25%, so ~3¾ h, under GitHub's 6 h job limit. The workflow gets an explicit `timeout-minutes: 340`, so a hang fails clearly instead of hitting the default.

### Parsing — `parseHouse(adView)` next to `parseAdView`
- `parseAdView` dispatches on `Tip`: if a `Tip` control exists, it's a house ad → `parseHouse`; else the apartment parser (unchanged).
- House fields: price/currency/EUR, offer type, city/zone, street, house number exactly as apartments (shared helpers). `m2` = `Suprafața totală`. `levels` = first number in `Nivele` (missing → NULL). `land_area` = `Suprafața terenului` (missing → NULL).
- Land normalization: if land > 500 it is treated as m² and divided by 100 ("7800 ari" → 78 ari). Kept as a single named constant.
- Sanity check for houses (separate from apartments): m² 20–2,000; land 0–500 ari; sale €10,000–5,000,000 and €/m² 100–10,000; monthly rent €100–20,000; daily €10–2,000. Failing → `{ ok: false, reason: "sanity_check" }`.
- `Listing` type: `rooms` and `floor` become `number | null`; new optional `land_area: number | null`, `levels: number | null`; `property_kind` union extended.

### Repost linking for houses
- `src/dedup/rules.ts` gets a house branch in `isRepostMatch`, chosen by kind. Same 60-day window and "never link ads online at the same time" rule as apartments.
- With a house number: same kind, offer type, street, house number, levels (if both known); m² within ±10; land equal within ±0.5 ar (if both known); EUR price within ±20%.
- Without a house number: same kind, offer type, zone; exact m², exact land, exact price.
- `findRepost`'s SQL prefilter swaps `rooms`/`floor` for `property_kind`/`levels` when the ad is a house.
- `HOUSE_REPOST_RULES` constants sit next to `REPOST_RULES`, the one place to tune.

### API
- `/listings`:
  - `kind` accepts `apartment | room | house | duplex | townhouse`, plus two groups: `apartments` (apartment + room) and `houses` (house + duplex + townhouse).
  - Default (no `kind`) = all kinds, with the existing Chișinău / no-daily defaults.
  - New optional filters for houses: `minLand`, `maxLand` (ari).
  - New sort options: `land_desc`, `land_asc`.
- `/stats`: existing fields are restricted to apartments + rooms, so current numbers don't move. A new `houses` object holds count, average sale price, average €/m², average monthly rent, and average per zone.
  - *(My call)* Scope: canonical listings in the Chișinău municipality (`city = 'Chișinău'`), all house kinds. Rent averages use monthly rent only (no daily). Active and inactive both count, like the apartment stats.
  - *(My call)* Per-zone averages only for zones with at least 20 houses, so one listing doesn't decide a village's average.
- `/deals`: existing `dealsVanzare` and `dealsChirie` are restricted to apartments + rooms. A new `dealsCase` list holds houses for sale (all three house kinds), **chosen by the owner (option A): cheapest compared to their own area.**
  - Each active, canonical house for sale in the Chișinău municipality is compared with the average €/m² of houses for sale in the **same zone**.
  - Ranked by % below that zone average, biggest discount first; only houses below the average are listed.
  - Excluded: houses under €300/m² (ruins, land-only sales) and zones with fewer than 10 houses for sale (an average needs enough data).
  - Each item includes `zone_avg_price_per_m2` and `discount_pct`, so the site and the bot can say "18% below Durlești average". Limit 21.
  - Rejected alternatives: ranking by € per are of land (misses good houses on small plots), and plain cheapest €/m² (a list of the cheapest villages).

### Frontend (minimum)
- Listings page: a type filter (Toate / Apartamente / Case). House cards show land (ari) and levels instead of rooms and floor.
- Listing detail page: shows "Teren" and "Nivele" for houses, and hides "Etaj" / "Camere" when NULL.
- Deals page and home page: a "Case" section from `dealsCase`. Card text handles `rooms = null`.
- Stats page: a small "Case" block from `stats.houses`.

### Testing
- Fixtures: ~8 real house ads (Casă sale, Duplex, Townhouse, monthly rent, daily rent, no land, "7800 ari"-style land, no house number), saved with `scripts/save-fixture.ts` (already strips personal data).
- Unit: `parseHouse` per fixture, the land normalization, house sanity checks, house repost rules.
- Integration (local `rentradar_test` DB): migration 007, `saveListing` for houses (insert, price change, repost), the per-category guard, API kind/land filters and the restricted stats/deals.
- A real sample run of both categories against the local DB before merging.

### Rollout
Same pattern as Phase 1: apply migration 007 to Supabase first (old code keeps working, since the new columns are nullable and `rooms`/`floor` only lose NOT NULL), then merge. The first nightly run after the merge adds houses. There's no backfill: houses are new data.

## Left to the builder
- Exact SQL of the new stats/deals queries, within the rules above.
- Frontend markup and styling, within the existing look.
- How `links_by_category` is threaded through `runScrape`.
