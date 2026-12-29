# RentRadar status

One page, kept current: every PR updates it before merge.
Last update: 2026-12-29 (the site moved to vreauchirie.md; before that, `fb:inbox`: the Page's private messages without a browser; reading and answering ordinary people both work from a cloud session, with the Page token kept as a network secret for `graph.facebook.com`).

## Live
- Site: https://vreauchirie.md (Vercel project `rent-radar`, deploys from `main`). The old address, rent-radar-front.vercel.app, redirects there with the same path and query (`frontend/app/lib/oldHost.ts`); keep it at least until the end of 2027.
- API: https://rentradar-api.vercel.app (Vercel project `rentradar-api`, Fluid compute, Hobby plan, 300 s per function).
- Bot @RadarChirii_bot (webhook on the API), channel @rentradar_md.
- Database: Supabase Postgres (500 MB plan, 5 GB egress). Migrations are applied by hand after merge:
  `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f src/db/migration/NNN.sql`. Applied up to **025**. **026** (promo_click) and **027** (fb_daily) applied on 2026-12-14, ahead of their PRs (#65, #68): they only add tables. **028** (`028_fb_measure.sql`: tg_channel_daily, fb_reply_query, fb_group_post) not applied yet: paste it into the Supabase SQL Editor and run (only CREATE TABLE/INDEX and RLS on, safe to re-run).

## Schedules
| What | When | How |
|---|---|---|
| Channel post | 09:05 Chișinău (06:05 and 07:05 UTC crons, the earlier one no-ops in winter) | Vercel cron → `GET /cron/channel` |
| Nightly scrape | 01:00 UTC start, ~3 h | Vercel cron → `GET /cron/scrape` → GitHub `workflow_dispatch` (`scrape.yml`); GitHub's 03:00 schedule is the fallback and skips if a run started in the last 20 h |
| listing_card rebuild | end of every scrape | `refresh_listing_card()` builds a new table and swaps it in (023) |
| FB follower + TG subscriber snapshot | 20:50 UTC daily | Vercel cron → `GET /cron/fb-snapshot` → `fb_daily` (needs FB_PAGE_ID, FB_PAGE_TOKEN) and `tg_channel_daily` (needs TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL_ID; each part works without the other) |
| FB Page posts and answers | not scheduled since 2026-12-22 | The owner wants them thought through, not filled in from a template: Claude writes them and posts from Chrome. `/cron/fb-post` and `/cron/fb-comments` still exist but nothing calls them |
| FB weekly summary | Mondays 08:xx Chișinău (05:00 and 06:00 UTC crons, only the one at 08:xx sends) | Vercel cron → `GET /cron/fb-weekly` → Telegram admin chat |

Hobby crons fire anywhere within the scheduled hour.

## Manual steps waiting on the owner
- **Vercel `rentradar-api` env:** `CRON_SECRET` and `GITHUB_DISPATCH_TOKEN` (fine-grained, this repo only, Actions read and write), then redeploy. Without them both cron routes answer 401/500: no automatic channel post, and the scrape starts late from GitHub's own schedule. Missing as of 2026-12-14.
- **Facebook Page token** (after block 6 is merged): `FB_PAGE_ID`, `FB_PAGE_TOKEN` (long-lived Page token, README "Getting the Page token"), optionally `TELEGRAM_ADMIN_CHAT_ID` (falls back to `ADMIN_CHAT_ID`), on Vercel `rentradar-api` and in local `.env`. Without them the summary still sends, with `n/a` for Facebook figures.

## Open PRs
Facebook promo toolkit, one PR per block, each built on the previous one: merge in order.
- #62 docs/STATUS.md
- #63 Block 1: `GET /v2/listings/:id/verify` (live check of the source ad, cached 1 h; also the ad's description and what it says about children, pets, deposit and term, without contacts)
- #64 Block 2: Facebook groups config `src/config/fbGroups.json`
- #65 Block 3: click tracking (`promo_click`, migration 026, `POST /v2/promo/click`)
- #66 Block 4: `npm run fb:draft`
- #67 Block 5: `npm run fb:reply`
- #68 Block 6: page stats and weekly summary (`fb_daily`, migration 027, `npm run fb:stats`, crons)
- Block 7 (auto-posting to the Page, comment pings) waits until the Page token works.

## Egress and size
- 2026-12-09: Supabase egress hit 3.56 of 5 GB, 99.9% from one AI crawler. Fixed by #56/#57 (slimmer /similar, AI crawlers get 403). Check the Supabase dashboard monthly.
- DB ~223 MB of 500 MB on 2026-12-12. listing_card: 125 MB → 62 MB after the first swap rebuild (2026-12-13).

## Facebook groups
Rules per group in `src/config/fbGroups.json` (validated on load; names and URLs confirmed 2026-12-16, member counts in `notes`). Modes: `native` (our own post), `share`, `reply` (no own posts, only answers to requests with `fb:reply`), `blocked`.
- preturimici (60.5K): native, max 500 €, no follow line, no hashtags, admin approval. Joined.
- chiriedirect (76.3K): reply (Page shares deleted 2026-12-14). Joined.
- chiriechisinau (112.7K): blocked (refuses the Page). Joined.
- chiriechisinaugroupmd (259.5K), gazdachirie (116K), chirievinzare (149K): reply only (rules forbid self-promotion / only rental ads / admin approval). Not joined yet.

## Facebook posting (manual for now)
`npm run fb:draft` (local, needs `.env` with DATABASE_URL; reads only) writes `out/fb-YYYY-MM-DD/`: page.png + page.txt + comment.txt, and one png/txt/comment per native group. Post the image with page.txt, then comment.txt as the first comment. To answer a comment: `npm run fb:reply "Botanica 2 camere 400"` prints a short reply with up to 3 live-checked links (or `nimic potrivit`). Ids go to `out/used.json` (gitignored, kept on this machine: don't delete it, or listings repeat).

Measuring (after 028): tag A/B variants with `-- --variant <slug>` on `fb:draft` / `fb:reply` (src `fb-<where>-<ddmm>-<variant>`); after a group post, record its numbers with `npm run fb:log -- --group <slug> --variant <slug> --views N --comments N --reactions N`. The Monday summary shows clicks per variant, per group/variant posts, views and clicks per 100 views, channel subscribers and fb:reply requests.

## Facebook Page growth (current goal)
The priority is the Page's followers, reach and interactions, not site or bot traffic.
- Page link everywhere we own traffic: site footer and listing page, last line of every Telegram channel post, bot `/start` and `/help`. One constant per package: `src/config/facebook.ts` (`FB_PAGE_URL` env) and `frontend/app/lib/links.ts` (`NEXT_PUBLIC_FB_PAGE_URL`).
- Weekly rhythm: 2 linked offers posts (Meta may cap some Pages at 2 link posts/comments a month), plus link-free `npm run fb:draft -- --variant piata` (typical rent per sector, new rents up to 400 €) and `-- --variant sfat` (weekly tip, fixed list in `src/promo/growth.ts`). Every post ends with "Scrieți în comentarii zona, câte camere vă trebuie și bugetul...".
- The Monday summary leads with followers (now, week, per day from `fb_daily`), then Insights (new follows, reach, interactions) and per-post reach/interactions; `n/a` where the token lacks a permission.

## Known issues
- `npx tsc --noEmit`: pre-existing errors only in `test/frontend/lib.test.ts` (import extensions) and `test/telegramChannelSetup.test.ts`.
- `test/promoClick.test.ts` "accepts plain JSON too..." fails against a real test database (200 instead of 201), since #70; not touched by the Page-growth PR.
- Frontend lint: two pre-existing errors (SearchShell refs, SavedList setState).
- Studio flag: rows flagged only by their description fill in at each ad's next full read (within 7 days of 2026-12-12).
- 6 house sales over 1,000 m² stay active (house limits unchanged on purpose; a 1,000 m² cap is one line if wanted).
- "Text pentru grup" exists on the site's listing page, not in the bot card.
- Salvate and /zone pages are Romanian-only; the RU dictionary needs a proofread.
