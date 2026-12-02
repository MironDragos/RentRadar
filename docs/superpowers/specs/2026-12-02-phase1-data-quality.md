# Phase 1 — Scraper Data Quality (Spec)

Agreed with the project owner on 2026-12-02 (grilling session). Goal: reliable listing identity and price history, as the foundation for a future Telegram alert bot.

## Findings that motivate this (prod, 2026-12-02)
- `price_history` has had no writes since 2026-09-04 (insert removed in commit `f17a08c`).
- 3,539 repost chains / 4,659 extra rows. Cause: `findPotentialDuplicate` only matches `active = true`, but sellers repost after the original was already marked inactive.
- 1,275 rows with `rooms = 0` ("O cameră" ads).
- 565 prices with decimals from fixed-rate USD/MDL conversion → fake price changes.
- A rate-limited run stops early, but still marks every unreached listing inactive.
- One failing listing discards its whole batch of 7.
- Prod schema (PG 17.6) has drifted from `src/db/migration/` (`stats_history`, `avgvanzareprice`, `insert_daily_stats`, `idx_listing_dedup`).

## Decisions
**Scope**
- Daily rentals (`De închiriat pe zi`): still scraped; excluded by default from `/listings`, unless explicitly requested.
- Other cities: still scraped; new `city` column; `/listings` defaults to `city = 'Chișinău'`.
- Single rooms ("O cameră"): `rooms = 1`, `property_kind = 'room'`; INCLUDED in stats and deals.

**Duplicates**
- Never merge or delete ad rows. Reposts link to the first ad via `canonical_id` (NULL = canonical).
- The canonical row holds the apartment's current state (price, link, `last_check`, `active`). An apartment is active if any linked ad is active.
- Repost match (with house number): same street, house number, rooms, floor and offer type; m² ±5; EUR price ±20%; earlier ad last seen ≤ 60 days before.
- Repost match (no house number): same zone, rooms, floor and offer type; exact m²; exact EUR price; ≤ 60 days.
- Matching rules live in one module with tunable constants. The owner expects to iterate on them later.

**Prices**
- Store `price_original` + `currency`; detect changes on those. `price` (EUR) is derived from fixed rates in one config file (USD ÷ 1.17, MDL ÷ 20).
- Restore `price_history` writes. They always go to the canonical id. A repost at a different price counts as a price change.

**Reliability**
- Parsing and saving are isolated per listing.
- Skip inactive-marking if the run was rate-limited, or found < 90% of the previous run's links.
- Save the raw adView JSON only for listings that fail to parse (`scrape_failure` table).

**Process**
- `000_baseline.sql` dumped from prod first.
- Fixtures from real 999.md pages; integration tests against local Docker Postgres 17 only.
- 5 PRs: baseline → scraper fixes → repost linking → API → cleanup script (dry run first; owner approves `--apply`).

## Out of scope (later dedup iteration)
- Cyrillic ↔ Latin street transliteration, photo/seller-based matching, frontend display of reposts.
