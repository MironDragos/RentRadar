# RentRadar — design

Practical classifieds look for Moldovan users (people used to 999.md / makler.md):
function and clarity first, nothing decorative.

## Principles
- Search first. The home page opens with the search form; results default to a photo grid.
- The three choices almost everyone makes (offer, property type, rooms) are always visible as pills; everything else lives in the filter panel.
- Price is the biggest text on a card and on the listing page.
- The listing page's main action is one button to the owner's contact on 999.md (fixed to the bottom on phones).
- Plain Romanian, short labels, no jargon.

## Signature element
- `PriceMeter`: on every listing, where its price sits against comparable listings in the zone
  (green = cheaper, wine = pricier, gray = ordinary; gaps under 5% are "ordinary"). Logic in `lib/fairness.ts`.

## Tokens (`app/globals.css`)
- Page `--paper` limestone `#eceee8`, surfaces `--sheet` white, ink `#1d2320`.
- `--brand` = ink: solid buttons and active choices. Links are ink with a permanent underline.
- `--cheap` forest green `#1e6b4a`, `--dear` wine `#8a2846`. No other accent colors.
- Listing tiles are not boxed: photo, then text on the page. Boxes (`.panel`) only for things you operate.
- No `·` separators or `→` arrows; facts are joined with commas.
- Dark mode via `prefers-color-scheme`.
- Font: Golos Text (Latin + Cyrillic, ready for a Russian version).
- Radius: 6px inputs/buttons, 10px cards; pills fully rounded.

## Components
- `.panel` white card with border; `.chip` pill toggle (`aria-pressed`); `.btn` / `.btn-solid`; `.field`.
- `ListingCard` (tile by default, `row` for lists), `CardGrid`, `SectionHead`, `QuickSearch`.
