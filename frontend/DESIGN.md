# RentRadar — design

Practical classifieds look for Moldovan users (people used to 999.md / makler.md):
function and clarity first, nothing decorative.

## Principles
- Search first. The home page opens with the search form; results default to a photo grid.
- The three choices almost everyone makes (offer, property type, rooms) are always visible as pills; everything else lives in the filter panel.
- Price is the biggest text on a card and on the listing page.
- The listing page's main action is one button to the owner's contact on 999.md (fixed to the bottom on phones).
- Plain Romanian, short labels, no jargon.

## Tokens (`app/globals.css`)
- Page `--paper` light gray, cards/inputs `--sheet` white, borders `--rule`.
- `--brand` blue: buttons, links, active nav.
- `--accent` green: cheaper (price drops, below the zone average).
- Dark mode via `prefers-color-scheme`.
- Font: Golos Text (Latin + Cyrillic, ready for a Russian version).
- Radius: 6px inputs/buttons, 10px cards; pills fully rounded.

## Components
- `.panel` white card with border; `.chip` pill toggle (`aria-pressed`); `.btn` / `.btn-solid`; `.field`.
- `ListingCard` (tile by default, `row` for lists), `CardGrid`, `SectionHead`, `QuickSearch`.
