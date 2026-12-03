# Frontend v3: design

Status: approved in conversation on 2026-12-03 (scope, price-check rules, build order, Russian toggle). Calls made by Claude, not decided by the owner, are marked *(call)*.

## Why
The owner finds the live site soulless ("looks like AI made it") and hard to navigate. They want every ad's price compared with **similar properties**, not just the zone average, for every kind of offer, including daily rentals, which they especially like. The site should be understood at a glance: what it offers, at what price, and whether a price is good.

## Goals
- A visitor understands on the home page what the site offers (monthly rent, sales, daily rent) and what it does for them: fair-price check, price drops, market stats, (later) Telegram alerts.
- Every listing shows a verdict (**under market / fair / over market**) computed against similar listings, with how many it was compared with.
- Search on a map with prices.
- Romanian and Russian, switchable everywhere.

## Non-goals
- Telegram bot (later, separate project).
- Accounts and login (saved ads stay in the browser).
- Phone numbers and ad descriptions (the 999.md link is the contact path).

## Anti-goals
- Generic, templated look; walls of small text; sections that all look the same so the eye skims past.
- A verdict the user can't trust: comparing a house with flats, a new build with a Soviet block, or giving a verdict from 2 ads.
- Publishing statistics that are artifacts of our own scraping (see Statistici).

## Constraints
- Stack stays: Next.js 16 App Router + React 19 + Tailwind 4 + Leaflet/react-leaflet in `frontend/`; Express API in `src/routes`; Supabase Postgres; nightly scrape refreshes `listing_card` via `refresh_listing_card()` (called from `src/scraper/runScrape.ts`).
- No new runtime dependencies unless needed *(call)*. i18n is done with plain dictionaries.
- **Service order everywhere** (owner's rule): monthly rent → sales (apartments, then houses) → daily rent. Applies to drop-downs, tabs, card rows, menus and stats.

## Approaches considered
1. **Restyle the current pages** – cheapest, but keeps the navigation the owner dislikes.
2. **Big-bang rebuild on a branch** – everything changes at once; nothing visible until the end.
3. **Clickable prototype first, then rebuild page by page** – *chosen by the owner.* The prototype (direction C "Tei") is done and approved; each page now ships as its own PR the owner sees live before the next one.

## Visual system ("Tei")
Reference prototype: `.superpowers/proto-src/` (`c.html` for search/detail, `home.html` variant 8 for home, `stats.html`). Not shipped code; the look and behaviour are the spec.
- Colours: page `#f3f5f2`, white `#fff`, text `#1d221f`, muted `#5d655f`, tei green `#285a40`, tei-soft `#e2ece4`, blossom `#e6d57c`, line `#dde2dc`, over/pricier `#a6412c`.
- Type: PT Serif (prices, headings), PT Sans (body). Both have Cyrillic.
- Header: tei green bar, logo "RentRadar" with blossom dot; menu **Chirie · De vânzare · Oferte · Statistici · Salvate**; **RO · RU** toggle (dark fill, white border for contrast).
- Hierarchy rule for cards: at most three levels: the number (big, bold) → key facts (`2 camere · 65 m²`) → muted detail (sector, street). Keep copy short.
- Price verdict visual: a badge on the price row (`−29% (−225 €)` green; `+18% (+150 €)` red), and the **beads** strip: each dot is one similar ad, this ad is the large blossom dot.

## Pages

### Home (`/`)
As prototype `home-8`:
- **Hero** (white, ~600 px tall): large title "Chirii și locuințe de vânzare în Chișinău, la prețul corect", one-line subtitle, and the **sentence search**: "Vreau să [închiriez pe lună | cumpăr | închiriez pe zi] [un apartament | o casă — only for cumpăr] cu [1|2|3 camere — hidden for houses] în [tot Chișinăul | sector]", full-width button whose text follows the choice (Caută chirie / apartamente / case / pe zi), live line "N sub prețul pieței, din M …", 3 quick-search chips.
- **Map card** beside it (about half the width, as tall as the left column): typical price per sector for the current sentence; clicking a sector puts it in the sentence; labels never overlap (nudge algorithm in prototype `untangleLabels`).
- **Ce găsești pe RentRadar**: 4 clickable cards (in service order) with photo, big typical price, muted context, "N sub prețul pieței" badge, "Explorează N anunțuri →".
- **Ce te ajutăm să faci**: 4 white cards, 5–6-word subtitles, one small visual each: price scale, crossed-out price, sparkline → Statistici, Telegram mock ("în curând").
- **Sub prețul pieței azi**: tabs in service order, 4 listing cards.

### Search (`/cauta`)
As prototype C: list on the left, sticky map on the right; filter pills (offer in service order, rooms, sector, price); price pins on the map (green fill = under, red outline = over); clicking a pin highlights the card. "Search this area" when the map is moved *(call)*. `/scaderi` becomes a tab of Oferte, with a redirect *(call)*.

### Oferte (`/oferte`): a page of its own
Owner: "a main plot point for the scope of the website". Its own menu item and its own page, not a search preset.
- Tabs in service order: Chirie pe lună · Apartamente de vânzare · Case · Pe zi; a second switch **Sub prețul pieței / S-au ieftinit** (the old `/scaderi`).
- Filters: sector, rooms, max price, minimum discount (10 / 20 / 30%).
- Sort: biggest discount %, biggest saving in €, newest, most recent price drop.
- Two views *(call)*: **table** (default; one row per ad: photo thumb, price, verdict badge `−29% (−225 €)`, `2 camere · 65 m²`, sector, compared with N, days on market, last price change) and **cards** (same tile as home). The table is sortable by clicking a column header.
- Only listings with a verdict (≥ 5 similar ads) appear; a short line under the title says how the comparison works, in one sentence.
- Shareable URLs for every tab/filter/sort combination; paginated.

### Listing (`/anunt/[id]`)
As prototype C: gallery, price + verdict badge, the sentence ("Mai ieftin decât 7 din 10 anunțuri similare în Botanica") with beads and "comparat cu N anunțuri asemănătoare" linking to them; **Istoria anunțului** timeline (first seen, price changes, reposts); facts; mini map; button **Contactează proprietarul** (opens the 999.md ad).

### Statistici (`/statistici`): extended
Owner wants it "very extended". Tabs in service order (Chirie pe lună · Vânzare apartamente · Case · Pe zi), a sector filter that applies to the whole page, and for each tab:
1. **Key figures:** active ads, typical price, change vs last month, share under market, share that cut the price and the typical cut, typical days on market.
2. **Prices by sector:** table and map (typical price, €/m² for sales, per room count 1/2/3/4+, number of ads).
3. **Price over time:** monthly chart, city line plus any sector highlighted; weekly once enough history exists.
4. **Price spread:** distribution of prices (or €/m²) per sector: cheapest 20%, typical, most expensive 20%.
5. **New build vs old:** price gap per sector (sales and monthly rent).
6. **Price per room / per m²** for rentals, to compare sizes fairly.
7. **Supply:** new ads per week and active stock per sector, over time.
8. **Speed:** how fast ads disappear, per sector and per room count.
9. **Price cuts:** how many ads cut the price, by how much, after how many days; reposts and how often a repost comes with a lower price.
10. **Rent vs buy (investors):** gross rental yield per sector = 12 × typical monthly rent ÷ typical sale price, for 1/2/3 rooms.
11. **Houses:** price, house m², land area, price per m² by zone (incl. suburbs).
12. **Daily rentals:** typical price per night per sector and per room count.

Every chart has a table view and a one-line "what this means" caption. **Gate:** each figure ships only after a check against the data; a figure that fails is left out rather than shown wrong. Known suspects: rental days-on-market of 2–4 days (likely inflated by cancelled runs marking ads inactive) and the monthly rent trend by first-seen month (the August backlog skews it). Data starts 2026-08-24, so time-based charts start in September and say so. Stats are computed nightly into summary tables, not on page load *(call)*.

### Salvate, zone pages
Restyled to Tei; no behaviour change.

## The price check (similar listings)
Computed nightly in the database as part of `refresh_listing_card()`, stored on `listing_card`, exposed by the API.
- **Compared value:** sales → price per m²; monthly rent → monthly price; daily rent → price per night.
- **Similar =** active, canonical (`canonical_id IS NULL`), same `offer_type`, same `property_kind`, same rooms, m² within ±25%, and for sales and monthly rent the same building type (`housing_type`: new build vs old). Houses with no room count match on m² only *(call)*.
- **Scope:** same zone; if fewer than 8 matches, within 2 km (lat/lon); if still fewer than 8, the whole city.
- **Verdict:** vs the median of the matches. ≤ −10% → under; ≥ +10% → over; otherwise fair. Fewer than 5 matches → no verdict, show "prea puține anunțuri asemănătoare".
- **Stored per listing** *(call)*: `sim_n`, `sim_scope` (`zone|2km|city`), `sim_median`, `sim_diff_pct`, `sim_cheaper_share` (how many of 10 similar cost more), `verdict`, and `sim_points` (21 percentiles, 0..100 step 5) so cards can draw the beads without another query. The listing page fetches the actual similar ads from a new endpoint `GET /listings/:id/similar`.
- The old zone-average `discount_pct` stays until every page uses the new fields, then is removed *(call)*.
- Must not push the nightly run past its 300-minute deadline; measure the refresh time in the PR.

## Russian
- Toggle **RO · RU** in the header; the choice is kept in a cookie and reflected in the URL (`/ru/...` prefix) so links can be shared in either language *(call)*.
- All UI copy lives in `frontend/app/lib/i18n/{ro,ru}.ts`; no hard-coded strings in components.
- Sector names get Russian forms (Centru → Центр, Botanica → Ботаника, Râșcani → Рышкань, Buiucani → Буюкань, Ciocana → Чокана, Telecentru → Телецентр, Poșta Veche → Пошта Веке, Durlești → Дурлешты, Sculeni → Скулень…) *(call: owner should proofread)*; other zone and street names stay as in the ad.
- Numbers and money use the same formatting in both languages (space thousands, "€").

## Build order (one PR each, owner checks it live before the next)
1. **Price check** – migration, refresh, API fields + `/listings/:id/similar`, tests against the local test DB.
2. **Shell + listing page** – Tei tokens, fonts, header/footer, RO/RU scaffolding, `/anunt/[id]`.
3. **Search page** – `/cauta` with list + map.
4. **Oferte** – table and cards views; `/scaderi` redirect.
5. **Home page.**
6. **Statistici** – nightly summary tables, then the page, section by section after the data checks.

## Left to the builder
Component structure, SQL vs Node for the similar-ads computation (as long as it fits the nightly budget), test layout, exact responsive breakpoints (must work from 375 px), and the "search this area" interaction details.
