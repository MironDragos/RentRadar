# Telegram bot v2: UX round 2 (owner-approved)

Status: approved by the owner on 2026-12-06, from the "for the owner to decide" list in `2026-12-06-bot-ux-fixes-design.md`. One branch (`feature/bot-ux-2`), one commit per item, shipped straight to production on the owner's request.

| # | Decision | What changed |
|---|---|---|
| 1 | Remove the language row | Menu is [Verifică un preț] [Caută acum] / [Bugetul meu] [Urmărite]. Language via `/limba`, which help now mentions. Old "Limba: RU" / "Язык: RO" buttons on old keyboards still work. |
| 2 | Typed text opens a search | `intent.ts` reads service, rooms, sectors and an "up to" price from ro/ru text ("2 camere Botanica 400", "снять двушку на Ботанике до 450 евро") and answers with the prefilled search card. Text with none of these still gets the menu hint. Event `text_search`. |
| 3 | Russian sector names in Cyrillic | `ru.zoneNames`, used by `zoneName()` wherever a sector is shown: card, alternatives, search lines, summary, zone picker, budget lines and buttons. The database and button data keep the Romanian names. |
| 4 | Offer link (owner: "you choose") | Kept as is: the seller message and "Anunțul original" use the newest copy of the flat, the one most likely still online; the card already says when the pasted link is a copy. |
| 5 | Verdict colours | 🟢 good, 🟡 fair, 🔴 too expensive, on the card's verdict line and in the "Urmărite" list. |
| 6 | Menu at first start | `/start` sends the greeting with the menu, then a short "Limba botului:" message with [Română] [Русский]. `/limba` shows only that picker. |
| 7 | Budget: any rooms and a typed amount | A [Oricâte] rooms choice (all room groups; the trend is the count-weighted average of the groups). The budget question invites a typed amount; a number typed within 30 minutes of it (event `budget_ask`) is that budget. Amounts travel in button data as `a<amount>`, in budget and in search. Out-of-range amounts get `budget.badAmount`. |
| 8 | Alternatives past −15% | Kept (owner's earlier decision). |
| 9 | Example card | "Verifică un preț" offers [Arată un exemplu]: today's best monthly rent as a real card, with a one-line note. Event `example`. |
| 10 | Russian tone | `check.tooMany` now uses «ты» like the rest. |

Tests: each item has tests that failed before it and pass after (`telegram`, `telegramCheck`, `telegramSearch`, `telegramBudget`, `telegramOffer`, new `telegramIntent`).
