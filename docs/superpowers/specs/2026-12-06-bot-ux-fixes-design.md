# Telegram bot v2: UX fixes

Status: from a UX check on 2026-12-06. The check ran the bot's flows (ro and ru) on a local, read-only copy of production listings: listing, listing_card, price_history and zone_daily_stats, with no user data. One branch (`fix/bot-ux`), one PR.

These are the clear fixes. Changes that alter product decisions are listed at the end for the owner to approve, and are not in this PR.

## 1. The message to the seller no longer gives away a good price
**Problem.** On a listing priced under similar ones, the ready message says, for example, "apartamente asemănătoare din zonă sunt în jur de 48 500 €. Aș putea oferi 31 500 €". That tells the seller their price is low.

**Change.** When the verdict is `under`, the message leaves out the typical-price sentence. It keeps the time-on-market sentence (from 14 days on). The person still sees the typical price in the "De ce:" list, which only they read.

New keys `offer.msgUnder` and `offer.msgUnderLong` (apartments and houses), in ro and ru.

**Test.** An under-priced sale and an under-priced house: the message contains neither the median nor "asemănătoare" / "похожие". A fair or over-priced listing still mentions the median.

## 2. The card's own actions come first
**Problem.** The buttons are [Trimite cuiva] [Analiza completă] / [Anunțul original] / [♡ Urmărește] [Cât să oferi?]. The spec, section 2, puts the actions first.

**Change.** New order: [♡ Urmărește] [Cât să oferi?] / [Trimite cuiva] [Analiza completă] / [Anunțul original]. Live estimates and inactive ads have no action row, as before.

**Test.** The first row is the watch and offer buttons; an estimate starts with [Trimite cuiva].

## 3. No empty button rows
**Problem.** Budget results with an even number of sectors, and the "Urmărite" list, send an empty row of inline buttons. The empty list sends an empty keyboard.

**Change.** Rows are only started when they have buttons. The empty "Urmărite" list is sent without a keyboard.

**Test.** For 6 and 7 sectors, and for the follow list with 0 and 1 items: no row in `inline_keyboard` is empty.

## 4. Search results can be told apart
**Problem.** Lines look identical, for example "Botanica, 3 camere, 80 m² – 700 €/lună" twice: they are different flats on different floors.

**Change.** Apartment lines show the floor, for example "et. 4/9" (ru: "эт. 4/9"), using the same rules as the card's size line.

**Test.** Two deals that differ only in floor give different lines, and house lines have no floor.

## 5. Long times on the market in years
**Problem.** "Pe piață de 2070 de zile".

**Change.** From 365 days on, the text reads "Pe piață de peste 5 ani" / "На рынке больше 5 лет". This applies to the card, the offer's "De ce:" list and the seller message. The `{n} {days}` placeholders become one `{time}` placeholder.

**Test.** 2070 days gives "peste 5 ani" / "больше 5 лет"; 364 days stays in days; 1 year in ru is "больше 1 года".

## 6. Same m² unit in Russian
**Problem.** The Russian card shows "87 m²" next to "€/м²", and the Russian budget uses "м²".

**Change.** New key `card.m2`, "m²" in ro and "м²" in ru, used in the card, the cheaper-similar lines and the search lines.

**Test.** A Russian card and Russian search line contain "м²" and no Latin "m²".

## For the owner to decide (not in this PR)
- Remove the "Limba: RU" row from the menu, since `/limba` remains.
- Typed text such as "2 camere Botanica 400" opens a prefilled search.
- Russian zone names in Cyrillic (Центр, Ботаника) instead of Latin.
- The offer message and "Anunțul original" use the newest copy's link, not the link the person pasted.
- Colour markers for the verdict (🟢/🟡/🔴).
- Show the menu at first start without waiting for a language tap.
- Budget: an "oricâte camere" choice, and a typed amount.
- Cheaper alternatives past −15% (a house at −27% appeared) are shown when there are too few in 3–15%. This is the owner's earlier decision.
- An example card for people who don't have a link yet.
- The Russian `check.tooMany` uses «Вы», while the rest uses «ты».
- Rent trend in Budget is hidden until 30 days of full history exist (as designed). It will show by itself.
