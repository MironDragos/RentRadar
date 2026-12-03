# RentRadar brand

**Mark:** a radar inside a map pin, sending a signal. The yellow sweep finds the good listing; the house sits at the centre.

## Files (`frontend/public/brand/`)

| File | Use |
|---|---|
| `mark.svg` / `mark-rev.svg` | Full detail, 64 px and up (light / dark background) |
| `mark-mid.svg` / `mark-mid-rev.svg` | 24–64 px: header, footer (no radar rings) |
| `mark-small.svg` / `mark-small-rev.svg` | 16–24 px: favicon, tab (no signal arcs) |
| `mark-mono.svg`, `mark-black.svg`, `mark-white.svg` | One colour (print, stamps, embroidery) |

App icons: `app/favicon.ico`, `app/icon.svg`, `app/apple-icon.png`, `public/icon-192.png`, `public/icon-512.png`.
Share cards: `public/og.png` (RO), `public/og-ru.png` (RU), 1200×630.

In code, use `<Logo />` (`app/components/Logo.tsx`): `light` on the green header, `detail="full" | "mid" | "small"`.

## Colours

| Name | Hex | Role |
|---|---|---|
| Tei | `#285a40` | Pin, wordmark, header |
| Blossom | `#e6d57c` | Sweep, signal, "this ad" |
| Paper | `#f3f5f2` | Radar face, background |
| Leaf | `#a9cfb4` | Shadow, quiet details |

Red (`#a6412c`) means "pricier than similar ads" on the site: keep it out of the mark.

## Wordmark

"RentRadar" in PT Serif Bold, Tei on light, Paper on Tei. Mark height ≈ 1.6× the cap height; gap ≈ ¼ of the mark.

## Don't

Recolour the pin red, add shadows or gradients, stretch it, or use the full-detail mark below 64 px.
