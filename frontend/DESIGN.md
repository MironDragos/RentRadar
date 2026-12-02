# RentRadar — design system

**World:** paper classifieds meets market data. A well-made newspaper property section crossed with a financial data page. Not a startup landing page.

## Color (tokens in `app/globals.css`, dark mode through `prefers-color-scheme`)
| Token | Light | Dark | Use |
|---|---|---|---|
| paper | #f5f2ea | #171613 | page background |
| sheet | #fbf9f4 | #1f1d19 | inputs, raised rows on hover |
| ink / ink-2 / ink-3 | #1b1a17 / #5d584e / #8a8477 | #ece7dc / #b2ab9d / #847e72 | text, secondary, tertiary |
| rule | #d8d2c4 | #38352e | 1px dividers (no shadows) |
| accent | #b3261e | #f0806f | **only** "cheaper": price drops, % under the zone average |
| rent | #3d5a73 | #9db7cc | rent vs sale distinction |

One accent. Never decorative. Selection is inverted ink on paper.

## Type
- Headings: **Newsreader** 500/600 (newspaper serif, latin-ext for ă â î ș ț). Tight tracking, balanced.
- Text and numbers: **IBM Plex Sans** 400/500/600, tabular lining figures everywhere (`tnum` on body).
- Base 15px, prices 18–28px semibold. No monospace costume, no stencil.

## Shape and structure
- Thin 1px rules, a 2px ink rule over section heads (`.section-head`). No card shadows, no glass, no gradients.
- Radius 2–4px on inputs, buttons, tags and photos only.
- Dense rows before cards: lists with a thumbnail, aligned numbers on the right.
- Tags (`.tag-drop`, `.tag-plain`, `.tag-rent`) are small flat text labels, not pills.
- No icons for decoration; no emoji; no eyebrows above headings.

## Copy
Plain Romanian, specific numbers: "Scăzut cu 4.000 € acum 2 zile", "12% sub media pe Botanica". Missing values are omitted, never "null" or "0 €".
