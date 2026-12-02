# Frontend Redesign — Design

Status: draft, 2026-12-02. The owner handed over the calls ("make the calls by yourself"). Everything not quoted from the owner below is a call made for them, marked *(call)*.

## Why
RentRadar collects every apartment and house on 999.md daily, deduplicates reposts and tracks prices. The current site (5 client-rendered pages) shows little of it. The owner wants the site completely redone: "for everyone and very easy to use with lots of filters and data", and "the most important is to not look like AI". The Telegram bot comes later and will link back to this site.

## Goals
- Anyone (renter, buyer, investor) finds relevant listings fast, with rich filters that are still easy to use.
- The data we have is visible: price history, reposts, price drops, "X% below the zone average", zone and market stats, houses.
- The site looks designed by a person for this market, not generated.
- Pages are server-rendered with shareable URLs, so search engines, link previews and the future bot can link straight into a search or a listing.

## Non-goals
- User accounts and login. Saved listings live in the browser.
- Alerts and notifications (the Telegram bot's job).
- A Russian version now. *(call)* Copy is kept in one place so RU can be added later.
- Showing ad descriptions or phone numbers (personal data, and the 999.md ad is one click away).

## Anti-goals (failures even if it works)
- **Looks AI-made**: gradient hero with "Find your dream home", purple/blue gradients, glassy cards, emoji, icon-in-a-circle feature grids, centered marketing copy, generic stock illustrations, inflated rounded cards with soft shadows everywhere, filler copy.
- Filters that are many but confusing: hidden state, filters that reset, no visible count.
- Slow pages: a filter change must not reload the whole site or take seconds.
- Wrong numbers: a stat or deal the user can't trust (e.g. mixing houses into apartment averages, empty zone filters like today's "Rîșcani" bug).

## What exists today
- Next.js 16.3 App Router, React 19, Tailwind 4, no other libraries. Every page is `"use client"` and fetches the Express API (`rentradar-api.vercel.app`) in the browser.
- Pages: home, /listings, /listings/[id], /deals, /stats. Dark theme, Big Shoulders Stencil + Golos Text + PT Mono, square corners.
- API: /listings (offer type, zone, maxPrice, active, kind, land filters, sort, page), /listings/:id, /price_history, /reposts, /stats, /deals (incl. dealsCase).
- Data (2026-12-02): ~44.6k listings, ~18.5k active; 127 zones, 39.8k in the Chișinău municipality; 5 sectors + ~20 suburbs; housing type "Construcţii noi"/"Secundar"; houses arrive from 2026-12-03.
- Bug found: the site's sector filter says "Rîșcani" (6 listings); the data says "Râșcani" (2,071).
- Not stored yet, but present in every 999.md adView: **photos** (`images`: file names), **map point** (`mapPoint`: lat/lon, sometimes `is_invalid`), **total floors** ("Număr de etaje"), **posted date** (`postedIso`).

## Approaches considered
- **A. Rebuild inside the current Next.js app (chosen).** New design system and every page redone, server components reading the API, filters in the URL, new pages, plus the API/data additions they need. Keeps hosting and wiring.
- B. Restyle the existing pages only: too little ("more functionality … EVERYTHING").
- C. New app or framework: throws away working hosting/wiring for no gain.

## Design

### 1. Visual direction *(call)* — "paper classifieds meets market data"
The reference is a well-made newspaper property section and a financial data page, not a startup landing page.
- **Light, paper-toned background** (warm off-white), near-black ink text, **one** strong accent (a deep signal red or ink green, chosen during design) used only for prices dropping / deals, and a muted second color for rent vs sale. Dark mode follows the system.
- **Typography carries the design**: a characterful serif or grotesk for headings, a highly legible text face, tabular (monospaced figures) numbers everywhere prices and m² appear. No stencil display font.
- **Dense, aligned, honest**: tables and lists with real numbers first; thin rules instead of shadows; small radius (2–4px) only on inputs and photos; no decorative illustrations or icons-for-decoration. Charts are small, exact, labeled directly (no legends where avoidable).
- **Copy in plain Romanian**, short and specific ("Scăzut cu 4.000 € acum 2 zile", "12% sub media pe Botanica"), never hype.
- The exact palette, fonts and components are produced with the impeccable design skill during implementation, inside these rules.

### 2. Information architecture *(call)*
Navigation: **Caută** · **Oferte** · **Scăderi de preț** · **Zone** · **Statistici** · **Salvate (n)**.

| Route | What it's for |
|---|---|
| `/` | Quick search (Închiriez / Cumpăr, Apartament / Casă, zone, budget → results), today's market pulse (new today, price drops today, avg €/m² + 30-day change), top 6 deals, latest price drops, zone list with €/m². |
| `/cauta` | The main search: filters + results (list / grid / map). Replaces /listings (old URL redirects). |
| `/anunt/[id]` | Listing page. Replaces /listings/[id] (redirect). |
| `/oferte` | Deals: apartments for sale, apartments for rent, houses; each "X% below comparable listings in the same zone". |
| `/scaderi` | Feed of recent price drops (from price_history), filterable like search. |
| `/zone` and `/zone/[slug]` | All zones with stats; one zone: stats, trend, rooms breakdown, its deals and newest listings. |
| `/statistici` | Market dashboard: trends, per-zone table, rooms, new vs secondary, houses, rent vs sale. |
| `/salvate` | Saved listings (browser storage) + side-by-side comparison of up to 4. |

### 3. Search page (`/cauta`) — the core
- **Every filter is in the URL** (`?tip=vanzare&proprietate=apartament&camere=2,3&zona=botanica,centru&pret_max=90000`). Back/forward work, links are shareable, the bot can generate them.
- Filters *(call)*:
  - **City** *(call)*: default "Chișinău (municipiu)"; a city picker lists every city with listings plus "Toată Moldova". URL `oras=` (slug). The zone list follows the chosen city. Deals, price drops and zone pages work per city with the same rules (other cities mostly fall under the "< 10 listings" cut, which is honest). Daily rentals and other cities are no longer hidden by default in the API: the frontend always sends the city.
  - Offer: Cumpăr / Închiriez lunar / Închiriez pe zi.
  - Property: Apartament / Cameră / Casă (Casă / Duplex / Townhouse).
  - Rooms: 1, 2, 3, 4+ (multi). Apartments only.
  - Price min/max (€), m² min/max, €/m² max.
  - Zone: multi-select grouped "Sectoare" / "Suburbii", with counts; search box inside.
  - Floor: min/max, "nu primul", "nu ultimul" (needs total floors). Apartments only.
  - Housing: Construcție nouă / Secundar. Apartments only.
  - Land min/max (ari), levels. Houses only.
  - Signals: "Doar cu preț scăzut", "Sub media zonei", "Adăugate în ultimele N zile", "Cu poze", "Pe hartă".
  - Status: active (default) / include inactive.
- Filters that don't apply to the chosen property type are hidden, not disabled.
- **Live result count** on the apply button on mobile ("Arată 1.284 anunțuri"); on desktop results update as filters change (debounced), with the count in the header.
- **Active filter chips** above results, each removable; "Resetează".
- Sort: newest, price ↑↓, €/m² ↑, biggest discount vs zone, biggest recent drop, m² ↓, land ↓.
- Views: **list** (default, dense rows with photo thumbnail), **grid** (photo cards), **map** (points with coordinates; listings without coordinates are counted, not shown).
- Desktop: filter column left, results right. Mobile: filter sheet from a sticky "Filtre (3)" button.
- Pagination with page numbers (24 per page) *(call)*; the URL keeps the page.

### 4. Listing card (shared by search, deals, drops, zones, saved)
Photo (first image) · price (big, tabular) and €/m² · title line "2 camere · 54 m² · etaj 3/9 · Botanica" (houses: "Casă · 140 m² · 6 ari · 2 nivele · Durlești") · signals as small text badges: "−4.000 € (acum 2 zile)", "12% sub media zonei", "Reapărut de 3 ori", "Nou azi" · save toggle. No "null" ever: missing values are omitted.

### 5. Listing page (`/anunt/[id]`)
- Photo gallery (all images, keyboard and swipe).
- Key facts table; address; "Vezi pe 999.md" link.
- **Price history chart** with every change and its date, across reposts.
- **Repost timeline**: "Publicat prima dată 12 sep; reapărut 3 ori; preț inițial 98.000 €".
- **Compared with the zone**: its €/m² against the zone average for the same rooms (or houses), shown as one labeled bar.
- Small map if coordinates exist.
- Similar listings (same zone, offer and rooms, ±15% price), 6 items.
- Save and compare buttons; share link.

### 6. Deals (`/oferte`) *(call: one method for everything)*
- Apartments switch to the same method houses already use: compare €/m² with the average of active canonical listings in **the same zone, offer type and room group** (1, 2, 3, 4+; rooms count as 1). Rank by % below. Exclusions: zone group with < 10 listings; sale < €500/m²; rent below €2/m² per month *(call; replaces today's "> 1000 €/m²" cut)*.
- Houses: unchanged (`dealsCase`).
- Each deal shows the reference: "12% sub media (2 camere, Botanica: 1.180 €/m²)".
- Filterable by zone and property; 24 per page.

### 7. Price drops (`/scaderi`)
From `price_history` joined to canonical listings: newest first, with amount and %; filters for offer, property, zone, min % drop; only listings still active by default.

### 8. Zones and stats
- `/zone`: table of zones in the municipality: active count, €/m² sale, average rent by rooms, 30-day change; sortable. Zones under 20 listings collapse into "Alte localități".
- `/zone/[slug]`: header numbers, trend chart (from stats per zone, see data), rooms breakdown, deals and newest listings in the zone.
- `/statistici`: €/m² trend (sale) and average rent trend; per-zone table; rooms breakdown; new vs secondary; houses block; supply (new listings per day, active count).

### 9. Saved and compare
Saved IDs in `localStorage`; `/salvate` fetches them; compare table of up to 4 listings (price, €/m², m², rooms/land, floor, zone, vs zone average, last change). Nothing personal stored server-side.

### 10. Data and API additions
- **Migration 008**:
  - `listing.images TEXT[]` (file names), `lat NUMERIC(9,6)`, `lon NUMERIC(9,6)` (NULL when 999.md marks the point invalid), `total_floors INT`, `posted_at TIMESTAMPTZ`.
  - Zone spelling fix: `Rîșcani` → `Râșcani` in existing rows, and the parser normalizes it.
  - `zone_daily_stats (date, city, zone, kind_group, offer_type, rooms_group, count, avg_price, avg_price_m2, estimated BOOLEAN)` filled by the nightly run, for zone trends and 30-day changes.
  - *(call)* **Backfill 90 days, marked estimated**: a listing counts as online on day d if `first_date ≤ d ≤ last_check`; its price on d comes from `price_history` (the last change on or before d, else the original price). Rows get `estimated = true`; charts draw estimated days in a lighter line with a note "estimat din istoricul anunțurilor". The site launches with real trends.
- **Parser** stores the new fields for apartments and houses. Existing active listings get them on their next daily sighting (the saver already rewrites every field), so within ~1 day all active listings have photos.
- **API** (Express, same project), all read-only and cache-friendly (`Cache-Control: s-maxage=3600, stale-while-revalidate`):
  - `/listings`: all filters in §3, `view=map` returns light points (id, lat, lon, price, kind).
  - `/listings/:id`: one call with listing, history, reposts, zone comparison and similar.
  - `/facets`: zones with counts, price/m²/land ranges for the current filter set.
  - `/deals`: the unified method in §6, paginated, filterable.
  - `/price-drops`, `/zones`, `/zones/:slug`, `/stats` (extended).
  - Input validation: unknown values ignored, never a 500 (fixes the deferred `?kind=constructor` issue).
- **Photos** *(call)*: shown from 999.md's own image server (the ad's own photos, linked to the ad); never copied to our storage.
  - *(Fact, checked 2026-12-02)* `https://i.simpalsmedia.com/999.md/BoardImages/{size}/{file}` serves images to other sites (no Referer block); sizes `320x240` (~11 KB, cards) and `900x900` (~185 KB, gallery) exist. Use plain `<img>` (not Next's optimizer, which would copy them).
  - Fallback if that ever stops working: every card and page must still look complete without a photo (a typographic placeholder with property type and m²), and the "Cu poze" filter and grid view hide themselves. The site never depends on photos to work.
- **Map** *(call)*: Leaflet with OpenStreetMap tiles and attribution, loaded only on map views.

### 11. Tech *(calls)*
- Server components fetch the API; client components only for filters, gallery, map, charts' hover, saved/compare.
- Filters via URL search params; debounced updates with `router.replace` and transitions.
- Charts: hand-written SVG components (small, exact, no chart library look).
- Libraries added: `leaflet` + `react-leaflet` only.
- `/listings`, `/listings/[id]`, `/deals`, `/stats` permanently redirect to the new routes.
- Accessibility: keyboard reachable filters, visible focus, contrast AA, `prefers-reduced-motion`.
- Performance target: listing and search pages interactive in < 2 s on mid-range mobile; filter change → new results < 700 ms.

### 12. Testing
- API: integration tests per new filter and endpoint on the local test DB (existing pattern).
- Parser: new fields from fixtures (photos, valid/invalid map point, total floors). `scripts/save-fixture.ts` strips photos (public repo), so these tests use fixtures with made-up file names and coordinates.
- Frontend: build + type check; a scripted browser pass over each page at mobile and desktop width (no "null", no empty zone, filters round-trip through the URL).

### 13. Rollout
Migration 008 first (columns nullable; old code unaffected), then the scraper/API PR, then after one nightly run (photos filled), the frontend PR. The old routes redirect, so existing links keep working.

## Left to the builder
- Exact palette, fonts, spacing and component styling (inside §1 and the anti-goals).
- SQL for each endpoint, inside the rules above.
- Component structure and file layout in `frontend/app`.
- Chart details.
