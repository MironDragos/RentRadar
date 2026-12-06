# Bot UX fixes: plan

**Spec:** `docs/superpowers/specs/2026-12-06-bot-ux-fixes-design.md`. Branch `fix/bot-ux`, one commit per item, one PR, then stop.

For each item: write the failing test, see it FAIL, fix, see it PASS, commit. At the end run `npx tsc --noEmit -p .` and `npm run test:db`, then open the PR with the "for the owner to decide" list.

1. Offer message (`offer.ts`, i18n `offer.msgUnder*`) → `test/telegramOffer.test.ts`.
2. Button order (`watch.ts` `cardButtonsWithWatch`) → `test/telegramWatch.test.ts` and `test/telegramCheck.test.ts`.
3. Empty rows (`budget.ts`, `watch.ts`, `bot.ts` showWatches) → `test/telegramBudget.test.ts` and `test/telegramWatch.test.ts`.
4. Floor in search lines (`search.ts` `dealLine`, i18n `search.floor`) → `test/telegramSearch.test.ts`.
5. Years on the market (`card.ts` `onMarketText`, `offer.ts`, i18n) → `test/telegramCheck.test.ts` and `test/telegramOffer.test.ts`.
6. m² unit (i18n `card.m2`, `card.ts`, `search.ts`) → `test/telegramCheck.test.ts` and `test/telegramSearch.test.ts`.
