# Telegram bot v2: design

Status: approved in conversation on 2026-12-05. Calls made during design, not decided by the owner, are marked *(call)*.

## Why
The v1 bot is built around "alerts" (create / list / delete), which feel like a programmer's concept, push messages nobody asked for, and force you to redo the whole menu to change one criterion. The owner also worries: why use RentRadar instead of filtering on 999.md?

Answer: RentRadar is the analysis layer on top of 999.md, not another listings site. It answers what 999.md doesn't: is this a good price, is it the same flat posted 5 times, did it get cheaper, how long has it been for sale, what to offer, and is this deal too good to be true.

Rule for every feature: if it can be done the same way on 999.md, don't build it. Every listing still links back to 999.md.

Research (Ziarul de Gardă investigation, Aug 2025; police data; market articles) shows the biggest fear when renting in Chișinău is scams: fake listings with photos copied from real agency ads, prices far below market, and a request for an advance before any viewing. Police counted 78 fake-rental cases in 2024; one family lost 450 €. Fake listings spike in student season (Aug–Sep) and over the winter holidays. A RentRadar "deal" and a scam look the same (far below market, nice photos), so the bot must tell them apart from day one, or it becomes a tool for scammers.

What RentRadar gives people, from our data, most valuable first:
1. The best offers on the market: listings under the median of similar apartments.
2. What a listing is worth: cheap, fair or expensive compared with the median, and by how much.
3. What a budget buys: in which sector you get the most m² or rooms for the same money.
4. What housing really costs, per sector, rooms and building type.
5. Where prices are going in an area (rising, flat, falling), so you know whether to hurry or wait.
6. Sellers likely to negotiate: already cheaper, or on the market for a long time.
7. Cheaper alternatives to a flat you like.
8. The right asking price for people who sell or rent out.
9. Whether buying to rent out pays off: rent compared with price, per area.
10. Prices too low to be real: typos or bait.

1–2 are the base. 3–5 answer "where" and "when", not just "how much", and make people come back; without them the bot is used once, for one listing. 8–9 open a new audience (owners, investors) who are the most likely to pay.

## Goals (first wave)
1. Foundation: Romanian + Russian, source tracking from deep links, usage events, /stats for the owner. Old alerts removed.
2. **Verifică un preț**: send any 999.md link, get the verdict card, with warning signals.
3. **Trimite cuiva**: share button on the verdict card.
4. **Caută acum**: quick filters, best current deals, no duplicates, no suspicious ones on top.
5. **Urmărește (heart on one flat)**: the only unsolicited messages, and only for a flat the person chose: when it gets cheaper or disappears.
6. **Cât să oferi?**: a suggested offer range plus a ready message to the seller.
7. **Bugetul meu**: where a budget buys the most, and whether prices there are rising or falling.

All offer types, in the site's service order: monthly rent → sale flats → houses → daily rent. Everything free.

## Non-goals (later)
- "Piața" (market stats in the bot): the numbers go to the public channel and the monthly report first.
- General alerts / saved searches / morning messages.
- Payments and limits.
- Full inline mode, bot in group chats, compare two links, rent-vs-buy, image cards for Instagram.
- Free-text search. Charts as images. Mini App.
- Total monthly cost (rent + utilities), see Open questions.
- The public channel (separate spec).

## Anti-goals
- Any bot message longer than one phone screen.
- A verdict or offer suggestion the person can't trust: same rules as the site; when we don't have enough data, say so instead of guessing.
- Presenting a probable scam or typo as a deal.
- Typing commands: everything reachable by buttons, commands are only shortcuts.
- A second definition of "copy" or of "similar": the bot uses the site's (`canonical_id`, `similar_pairs()`, `011_similar.sql`).

## Constraints
- grammY in `src/telegram/`, webhook on the Express API (`/telegram`, Vercel), long polling for local dev (`npm run bot`).
- Webhook is stateless: state lives in callback data (max 64 bytes) or in the database.
- Reuse existing data and queries: `listing_card` (verdict, `sim_median`, `sim_diff_pct`, `sim_n`, `sim_scope`, `canonical_id`, `rooms_group`, `kind_group`, `first_seen`, `repost_count`, `last_drop_*`, `images`, `floor`, `total_floors`), `price_history`, the logic of `GET /v2/listings/:id/similar`, `notJunk()`, `scrape()`, `verify.ts`.
- Webhook replies finish well under 10 s. Anything slower (a live 999.md scrape) answers "Verific…" first and then edits that message.
- All strings in `src/telegram/i18n/{ro,ru}.ts` (plain dictionaries like `frontend/app/lib/i18n`). No string literals in handlers. Russian strings get checked by a native speaker before release.

## Copy
The owner's greeting (section 1) is the model for every text. Say what RentRadar is for and what the person gets, in whole, calm sentences and everyday words: "bună, corectă sau prea scumpă", "cele mai avantajoase oferte", not "sub / la / peste piață" or "verdict". Reassure where it helps ("pas cu pas, fără comenzi de scris"). Introductions never list the functions one by one: the menu shows them, and more will come. No stock phrases ("Te ajut să…", "Gata!"). Owner feedback, 2026-12-05.

No bot text names 999.md (same rule as the site). The bot still accepts 999.md links, and every listing still has a button to the original ad, labelled without the site name ("Anunțul original" / "Оригинал объявления").

## Menu
Persistent reply keyboard, always visible:
  RO: [Verifică un preț] [Caută acum] / [Bugetul meu] [Urmărite] / [Limba: RU]
  RU: [Проверить цену] [Искать сейчас] / [Мой бюджет] [Отслеживаемые] / [Язык: RO]
Shortcut commands, set for `ro` and `ru` with setMyCommands: /start, /verifica, /cauta, /buget, /urmarite, /limba, /ajutor.

## 1. Foundation
- First start: pre-select Russian if `from.language_code` is ru, uk or be, otherwise Romanian. The message names no source site and no single function, so it stays valid however many functions we add:
  RO: "RentRadar compară prețul fiecărei locuințe din Chișinău cu apartamente asemănătoare. Așa vezi dacă o ofertă e bună, corectă sau prea scumpă, și găsești cele mai avantajoase oferte de pe piață.\n\nÎn meniul de jos găsești tot ce poți face, fie că închiriezi, cumperi sau doar vrei să știi cum stă piața. Fiecare buton te duce pas cu pas, fără comenzi de scris." + [Română ✓] [Русский]
  RU: "RentRadar сравнивает цену каждого жилья в Кишинёве с похожими квартирами. Так ты видишь, хорошее это предложение, нормальное или слишком дорогое, и находишь самые выгодные предложения на рынке.\n\nВ меню внизу — всё, что можно сделать, снимаешь ли ты жильё, покупаешь или просто хочешь понять, что происходит на рынке. Каждая кнопка ведёт шаг за шагом, ничего не нужно печатать." + [Română] [Русский ✓]
  Pressing a language edits the message into that language, saves it, and shows the menu.
- Deep link `t.me/<bot>?start=<source>`: save as `tg_user.source`, first one wins; allowed `[a-z0-9_]{1,32}`, anything else → `other`.
- New columns: `tg_user.lang`, `tg_user.source`, `tg_user.last_seen_at`. New table `tg_event (id, chat_id, kind, payload jsonb, created_at)`; kinds: start, lang, check (in_db, verdict, warnings), warning_shown (signals), share, search (svc, filters, results), open_listing, watch_add, watch_remove, watch_notify, offer, budget (svc, rooms, budget, sectors shown), budget_open_zone.
- `/stats` answers only for `ADMIN_CHAT_ID` (env): users total / new 7 days / active 7 days, users by source, uses per function this week, share of checks found in our database, share of checks with a warning, active watches.
- Remove v1 alerts: alert sending from `src/index.ts`, the alert menu, /alerta, /alertele_mele, /stop, the free-quota code, `OFFER_KEY`. Keep the tables `tg_user`, `tg_alert`, `tg_sent` and their data (no DROP).
- One-time script `npm run bot:announce` *(call)*: tells current users, in their language, that the bot changed. Run by hand, once.
- `bot:webhook` also sets description, short description and commands for `ro` and `ru`.

## 2. Verifică un preț
Trigger: the menu button (answers "Trimite-mi link-ul anunțului" / "Пришли ссылку на объявление"), or any message containing a 999.md ad link, at any time.
Link parsing: ad id from `999.md/(ro|ru)/<digits>`, also `m.999.md` and links with query strings. No id → "Nu recunosc link-ul. Trimite link-ul unui anunț de locuință din Chișinău."

A. Ad in our database (match `id_extern`). If it's a copy (`canonical_id` set), use the apartment's row and mention it. Card, in this order (headline → price → verdict → warnings → facts → cheaper similar → buttons):

```
  Apartament cu 2 camere, Botanica · 52 m² · etaj 7/9
  65 000 € · 1 250 €/m²

  Sub piață: −24%
  Median pentru apartamente asemănătoare: 1 650 €/m² (38 de anunțuri, în aceeași zonă)

  ⚠ Anunț nou și mult sub piață: verifică-l cu atenție.

  • Pe piață de 41 de zile · ieftinit de 2 ori (−4 500 €)
  • Același apartament e postat de 3 ori

  Mai ieftine și asemănătoare:
  1. 2 camere, Botanica, 55 m² – 62 000 € (−28%)
  2. …

  [Cât să oferi?] [♡ Urmărește]
  [Trimite cuiva] [Analiza completă]
```

- Verdict from `listing_card.verdict`, in the Copy style: under ("Preț bun: cu X% mai ieftin decât apartamentele asemănătoare"), fair ("Preț corect: cam cât apartamentele asemănătoare"), over ("Prea scump: cu X% mai scump decât apartamentele asemănătoare"), none ("Nu sunt destule anunțuri asemănătoare ca să compar prețul."). Houses say "casele asemănătoare". The median line says "Prețul obișnuit". Exception: see "Suspiciously cheap" in 2b. Median line names its sample (`sim_n`) and scope (`sim_scope`: same zone / nearby / whole city). Rent and daily rent compare price, sales compare €/m².
- Facts line only when they exist: days on market (`first_seen`), price drops (ignoring typo drops, as the view does), copies (`repost_count`), floor context ("etaj 1" / "ultimul etaj", plus "de obicei cu 10–15% mai ieftin"), heating type if we have it (e.g. "încălzire autonomă").
- Cheaper and similar: up to 3 from the same set as `/v2/listings/:id/similar`, active, one per apartment, without any warning signal, and only 3–15% cheaper than this one (compared value): far cheaper flats are another class (no renovation, worse building), not an alternative (owner feedback, 2026-12-05). Biggest saving first; the % shown is versus this listing. None → line omitted.
- "Analiza completă" opens `/anunt/<id>` on the site.

B. Ad not in our database: reply "Verific anunțul…", live `scrape(link)`. Gone → "Anunțul nu mai e publicat." Not something we cover → "Pot verifica doar locuințe din Chișinău." Otherwise compute an estimate with the same rules as `011_similar.sql` (same offer type and kind, m² ±25%, same zone → within 2 km → city, at least 8 similar ads, under ≤ 0.9 × median, over ≥ 1.1 × median, the same junk and typo exclusions). Do it as a SQL function next to `similar_pairs()` that takes the scraped values instead of an id, so site and bot can't drift. Edit "Verific…" into the same card, marked "(estimare: anunțul e nou și nu e încă în baza noastră)", with the warning signals that can be computed, without history, without "Urmărește". Don't save the scraped ad *(call)*. Built as `similar_estimate()` in `018_estimate.sql`, `src/telegram/estimate.ts`. The estimate card has no "Analiza completă" (no site page yet) and "Trimite cuiva" shares the original ad. 999.md rate limits and network errors → "Nu am putut deschide anunțul acum. Încearcă din nou peste câteva minute." Checked against the nightly numbers on 4 real ads: same median and verdict; 0.9–1.7 s per check.

## 2b. Semnale de atenție
Shown on the verdict card and as a badge in search results. At most 3 lines, most serious first:
- **Suspiciously cheap**: `sim_median` exists but the verdict is NULL because the price is over 50% under similar ads (the typo/bait cut in `011_similar.sql`), or the price is under the site's junk floor (`notJunk()`: never compared, same case). Replaces the "not enough similar" wording: RO "Preț suspect de mic: de obicei e o greșeală sau o momeală." / RU "Подозрительно низкая цена: обычно это ошибка или приманка." Never shown as a deal.
- **Very cheap and very new**: rent, `sim_diff_pct` ≤ −30 and first seen ≤ 3 days ago: RO "Anunț nou și mult mai ieftin decât cele asemănătoare: verifică-l cu atenție." / RU "Новое объявление и намного дешевле похожих: проверь внимательно."
- **Reused photos**: an image file of this ad also appears in another active ad that is not one of its copies (different `canonical_id` group, or different zone/price/m²). RO "Pozele apar și în alt anunț." / RU "Эти фото есть и в другом объявлении." *(call: exact-filename match on `listing.images` only, no image hashing in this version. First check on real data that 999.md image ids repeat when photos are copied; if not, drop this signal and note it.)*
  Checked on 2026-12-05: file names do repeat, but the literal rule would flag about 30% of ads, mostly the same flat relisted with another price or missing fields. Final rule: rents only (agencies post the same sale flat in several zones on purpose), and only when the other ad is in another zone or this one is at least 15% cheaper. That flags about 7% of rents. `reusedPhotosSql()` in `src/telegram/card.ts`, index `017_photo_index.sql`.
- Always on rent cards, as the last line, even with no other signal: RO "Nu plăti niciodată avans înainte de vizionare." / RU "Никогда не плати аванс до просмотра."
Log `warning_shown` with the signal names.

## 3. Trimite cuiva
A URL button to `https://t.me/share/url?url=<site listing URL>&text=<one line: headline + verdict>`. No inline mode needed. The site page already has share cards. Log a `share` event when pressed *(call: if logging needs an extra tap, skip logging)*.

## 4. Caută acum
One message that edits itself; state in callback data, e.g. `c:<svc>:<zoneMask>:<rooms>:<price>:<page>`.
- Step 1, service (site order): [Chirie lunară] [Cumpărare apartament] / [Cumpărare casă] [Chirie pe zi].
- Step 2, search card prefilled with "any", so results are one tap away:
  "Chirie lunară · tot Chișinăul · oricâte camere · orice preț" + [Zone] [Camere] [Preț] / [Arată ofertele (24)]
  The count = under-market apartments matching right now.
- Zone: toggles with ✓, several at once (Centru, Botanica, Buiucani, Râșcani, Ciocana, Telecentru, Poșta Veche; "Tot orașul" clears the rest), [Gata] back to the card. Stored as a bitmask.
- Camere: 1, 2, 3, 4+, oricâte (hidden for houses).
- Preț buckets *(call)*: rent 300/400/500/700/any €/lună; sale flats 50k/75k/100k/150k/any; houses 75k/100k/150k/250k/any; daily 25/35/50/75/any €/zi.
- Results: ONE message, up to 5 apartments, best deal first, with pagination (not 5 photo messages):
  "1. Botanica, 2 camere, 54 m² – 320 €/lună (−27%)" … + [1] [2] [3] [4] [5] / [← Filtre] [Mai multe →]
  A number opens that apartment as the verdict card from section 2.
- Filter: `verdict = 'under'`, active, `canonical_id IS NULL`, city Chișinău, ordered by `sim_diff_pct`. Threshold = the site's 10% *(call)*. "Suspiciously cheap" listings never appear (verdict is NULL). Listings with another signal get "⚠" before the line and sort after unflagged listings in the same 10-point discount band *(call)*.
- No results → "Nu sunt oferte cu preț bun acum cu filtrele astea." (Copy rule: no "sub piață") + [Tot orașul] [Orice preț] [← Filtre].
- [Vezi toate pe site] → `/cauta` with the same filters.
- As built (2026-12-05): the order follows the owner's feedback on alternatives: discounts down to −30% first, biggest first; deeper ones after, closest first (no hard cap). The 10-point bands and "flagged after unflagged" apply inside each part. Rows with the same zone, kind, rooms, m², floor or land and price count once: copies the nightly grouping missed, mostly houses (about 7% of rents). Counts checked on production: every service has well over 10 good-price listings (rent 1 618, flats 4 097, houses 908, daily 388), so none is hidden. [Altceva] on the search card goes back to the service step. State: `c:<view>:<svc>:<zones>:<rooms>:<price>:<page>`, views k/z/r/p/l; a number is `o:<id>`.

## 5. Urmărește (heart on one flat)
- "♡ Urmărește" on a verdict card (only for ads in our database) saves a watch on the apartment (canonical id). Button turns into "♥ Urmărit" (press again to remove). Max 20 watches per person *(call)*.
- New table `tg_watch (chat_id, listing_id, price_at_watch, last_notified_price, created_at, PRIMARY KEY (chat_id, listing_id))`.
- After the nightly `refresh_listing_card`, for every watch:
  - price below `last_notified_price` (and not a typo drop) → "S-a ieftinit apartamentul urmărit: 65 000 € → 61 500 € (−3 500 €)" + the card; update `last_notified_price`.
  - apartment inactive and no active copy → confirm with `liveCheck` from `verify.ts`; gone → "Apartamentul urmărit nu mai e publicat." and delete the watch; unknown → wait for the next night.
- Menu "Urmărite": list with current price, change since watching, verdict, and [Scoate] per row.
- Chats that blocked the bot (403 / chat not found) → `active = false`, as v1 did.
- As built (2026-12-05): `019_tg_watch.sql`, `src/telegram/watch.ts`, run from `src/index.ts` after the nightly scrape (a failure there never fails the scrape). When the watched row goes inactive, the watch moves to an active row of the same flat (same offer, kind, zone, rooms, m², floor or land, floors in the building, building type; price left out, since a new copy may have a new price), and a lower price there is told as a drop. A price rise moves the reference up silently, so the next drop is measured from the higher price. Buttons: `f:+:<id>` / `f:-:<id>` on the card, `f:x:<id>` in the list; the limit answers with a pop-up.

## 6. Cât să oferi?
Button on the verdict card; only for monthly rent and sales, with a verdict (not "none"), and not when a "suspiciously cheap" or "reused photos" signal is present *(call: no daily rent)*.
Suggested range *(call, tune later)*, where "median price" = `sim_median` (rent) or `sim_median × m2` (sale):
- over → from median price × 0.97 to median price
- fair → from price × 0.93 to price × 0.97; on market over 60 days → from × 0.90
- under → from price × 0.97 to price, plus "E deja sub piață: nu întinde coarda."
Round to 500 € (sale) or 10 € (rent). Always show the reasons (days on market, number of drops, median). Then a ready message to copy for the seller. It asks for a viewing: normal politeness, and it filters out fake owners who avoid meeting:
  RO: "Bună ziua! Mă interesează apartamentul: <link>. Văd că e pe piață de <X> zile, iar apartamente asemănătoare din zonă sunt în jur de <median>. Aș putea oferi <suma>. Când l-aș putea vedea?"
  RU: "Здравствуйте! Меня интересует квартира: <link>. Вижу, что она на рынке уже <X> дней, а похожие квартиры в районе стоят около <median>. Могу предложить <сумма>. Когда можно посмотреть?"
Leave out the days sentence when under 14 days. Log an `offer` event.
As built (2026-12-05, `src/telegram/offer.ts`): Copy rule wording instead of "sub piață": under → "Prețul e deja bun: nu negocia mult, altfel îl ia altcineva." Every answer starts with a one-line reason for its range, then the reasons, beginning with the asked price. Houses get "casa / case asemănătoare". The seller message is in `<code>`: one tap copies it. The button sits next to [♡ Urmărește] (callback `n:<id>`); it isn't shown on estimates, as they have no history. "New and very cheap" still gets the button: the answer there says not to haggle.

## 7. Bugetul meu
Answers "where should I look with this money, and is now a good time?" (points 3–5 in Why). One message that edits itself; state in callback data, e.g. `b:<svc>:<rooms>:<budget>`.
- Step 1, service (site order): same 4 buttons as Caută acum.
- Step 2, rooms: 1, 2, 3, 4+ (houses: skipped).
- Step 3, budget: the same buckets as Caută acum's price, without "any".
- Result, one message, one line per sector, at most 7 sectors:
  RO example:
    "Chirie lunară · 1 cameră · până la 400 €/lună

    Ciocana — 41 m² în medie · 14 oferte, 5 sub piață · prețuri stabile
    Botanica — 38 m² · 22 oferte, 4 sub piață · −3% față de luna trecută
    Râșcani — 36 m² · 18 oferte, 2 sub piață · stabil
    Centru — 29 m² · 6 oferte, 0 sub piață · +5%, se scumpește"
    + one button per sector, "[Ciocana (5)]" etc., opening Caută acum results with that service, zone, rooms and budget; plus [← Schimbă bugetul].
- Per sector, over active apartments (`canonical_id IS NULL`, city Chișinău, `notJunk`) with that service and rooms and price ≤ budget:
  - offers = count; under = count with `verdict = 'under'`;
  - typical size = median m²;
  - trend = sector median (price for rent and daily rent, €/m² for sales), now vs 30 days ago, from the same history the site's statistics use (`zone_daily_stats` / `/v2/market/:tab`). Within ±2% → "stabil"; otherwise "+X% / −X%" with "se scumpește" / "se ieftinește" *(call: ±2%)*.
- Sort: by `under` desc, then offers desc *(call)*. Sectors with fewer offers than the site's `SECTOR_MIN` (5, `src/api/v3.ts`) are left out. No sector qualifies → "Cu bugetul ăsta nu sunt destule oferte acum." + [Mărește bugetul].
- Same numbers as the site: reuse the market queries, don't write new medians.
- Log a `budget` event (svc, rooms, budget, sectors shown) and `budget_open_zone` when a sector button is pressed.
- As built (2026-12-05, `src/telegram/budget.ts`): sectors are the same 7 as Caută acum, so a sector button opens its search (same service, rooms and price bucket) as a new message; the overview stays above. "Cu preț bun" counts like Caută acum (one per apartment), so the button number and the results match. Copy rule: "5 cu preț bun", not "5 sub piață". The trend uses `zone_daily_stats` averages (the site's history; it has no medians) through `change30d()`, now in `src/stats/trend.ts` with `SECTOR_MIN`, shared with the site. Days counted on fewer than half of today's listings are left out: in early November rents were back-filled estimates from 16–18 listings, which made "+23%" out of nothing. Until rents have 30 days of full history (about 12 December 2026), rent lines show no trend, and the trend sentence of the intro is only shown when a line has one.

## Build order (one PR each)
1. Foundation (i18n, language, /start + source, menu with "În curând" placeholders, tg_event, /stats, v1 alerts removed, announce script).
2. Verifică un preț, case A + Trimite cuiva + signals "suspiciously cheap", "very cheap and very new", the "no advance" line.
3. Reused-photos signal (small PR: check the approach on real data first).
4. Verifică un preț, case B (live scrape + SQL estimate function).
5. Caută acum.
6. Urmărește + nightly watch check + Urmărite list.
7. Cât să oferi?
8. Bugetul meu.

## Tests
- Pure: link parsing (ro/ru/m./query/garbage), callback-data encode/decode, zone bitmask, price buckets, offer-range math and rounding, message formatting in both languages.
- Signals: wording for each signal in both languages; "suspiciously cheap" replaces "not enough similar"; at most 3 lines; the rent "no advance" line is always there; reused photos: same filename in a copy of the same flat → no signal, in an unrelated ad → signal; no "Cât să oferi?" button when blocked by a signal.
- Database (existing harness): verdict card for an ad, a copy, "not enough similar"; estimate function matches `listing_card` verdicts for ads already in the database; search filters, one per apartment, order (flagged after unflagged in the same band), pagination; watch notifications (drop, typo drop ignored, gone, unknown); events recorded.
- Budget: callback encode/decode; result numbers equal the site's market numbers for the same data; sectors under SECTOR_MIN hidden; sort order; trend wording at the ±2% edges; sector button opens search with the right filters.
- Bot flows through `bot.handleUpdate` with a fake API, as in `test/telegram.test.ts`.

## Open questions
- Daily rent and houses: enough similar listings for useful verdicts? Check counts before PR 5; hide a service from search if it has too few under-market listings.
- Should search show fair-priced listings when there are very few under-market ones? Default: no.
- Heating type, renovation state and owner-vs-agency: do we already parse them from 999.md? If yes, show them on the card. If not, a separate scraper task. Heating and renovation split the market a lot (renovated 1-room ≈ 400–500 €/month, old stock ≈ 300–350 €), so the site's "similar" rule may need them too. That is a site-level change, not a bot one.
- Total monthly cost (rent + estimated utilities by heating type): bills reach 200–300 €/month for 2–3 rooms. A later section, once heating type is reliable.
- From 23 January 2027 Moldova keeps a public list of certified real-estate agents (Law 40/2026, "Agenți imobiliari" module in the price register). Later: show "agent certificat" when the seller is an agency.
- People who sell or rent out (points 8–9 in Why): "Verifică un preț" already works on their own listing. Later, a dedicated flow: "what should I ask for my flat?" (price from similar listings + how fast similar ones disappear) and, for investors, rent vs price per area. This is the most likely first paid feature.
