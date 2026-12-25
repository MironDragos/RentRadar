# RentRadar

A real estate price tracker for the Chișinău / Moldova market. RentRadar scrapes listings from [999.md](https://999.md) every day, stores them in Postgres, and surfaces price trends, below-market deals, and per-listing price history through a web UI.

**Live:**
- Frontend: [rent-radar-front.vercel.app](https://rent-radar-front.vercel.app)
- API: [rentradar-api.vercel.app](https://rentradar-api.vercel.app)

> Built as a portfolio project, not a commercial product — see [Notes on scope](#notes-on-scope) below.

## How it works

```mermaid
flowchart LR
    subgraph Daily["GitHub Actions — daily cron"]
        CL[collectLinks.ts<br/>Playwright] --> SC[scrape.ts<br/>fetch + JSON parse]
        SC --> SV[saveListing<br/>insert / update / dedupe]
    end

    SV --> DB[(Postgres<br/>Supabase)]

    DB --> API[Express API<br/>Vercel serverless]
    API --> FE[Next.js frontend<br/>Vercel]
    FE --> User((Browser))
```

1. **Link collection** (`collectLinks.ts`) — Playwright drives a headless Chromium browser through 999.md's paginated apartment listings and collects every listing URL currently live on the site.
2. **Scraping** (`scrape.ts`) — for each URL, a plain `fetch` request pulls the page HTML. 999.md embeds the full listing data as a JSON blob inside the page (`adView`), so the scraper extracts and parses that directly instead of parsing the rendered DOM. A sanity-check filter rejects listings with implausible values (e.g. price/m² wildly out of range) before they reach the database.
3. **Persistence** (`saveListing`) — each listing is matched by its external 999.md ID first; if it's genuinely new, a secondary duplicate check matches on normalized street + house number + rooms + floor + m² range + price range, since re-posted ads on 999.md get a new external ID but describe the same apartment. Price changes are recorded in a `price_history` table.
4. **Inactive tracking** — after each run, any listing not seen in that run gets marked `active = false`; if it reappears later, it's marked `active = true` again.
5. **API** — a thin Express layer reads from Postgres and serves listings, aggregate stats, and "deals" (listings priced well below the average €/m² for their zone).
6. **Frontend** — Next.js App Router pages consume the API: a browsable listings feed with filters, a deals page, a stats/trends page, and an individual listing page with full price history.

The scraper runs independently of the API/frontend, on a daily [GitHub Actions cron job](.github/workflows/scrape.yml) — it writes straight to Supabase and has no dependency on the web app being deployed or awake.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS |
| API | Express 5 + TypeScript, deployed as Vercel serverless functions |
| Database | PostgreSQL (Supabase, free tier) |
| Scraping | Playwright (link discovery) + native `fetch` (listing data) |
| Scheduling | GitHub Actions cron (daily) |
| Hosting | Vercel (frontend + API, two separate projects from one repo) |

## Why these choices

**Postgres over a document store.** Listings reference a `price_history` table, and most of the value of the project comes from aggregate SQL — average price per zone, price/m² percentiles, joins between a listing and its price history. That's a relational access pattern, so a relational database was a better fit than schema-less storage.

**Playwright *and* plain `fetch`, not one or the other.** Playwright is only used for the listing index pages, which load results via client-side JS and need a real browser to paginate through. Individual listing pages don't need a browser at all — 999.md ships the full listing data as inline JSON in the raw HTML, so a plain `fetch` + JSON extraction is far cheaper and faster than spinning up a browser tab per listing, which matters at the scale of ~14k listings re-checked per run.

**Dedup by address, not just by external ID.** 999.md listings can be re-posted with a new external ID for the same physical apartment. Matching only on ID would let the same apartment accumulate as multiple "different" rows over time, so a second pass matches on normalized street name (diacritics stripped, common prefixes like "str." removed) + house number + rooms + floor + a tolerance band on size and price.

**Two separate Vercel projects instead of a single deployment.** The Express API and the Next.js frontend are deployed as two independent Vercel projects from the same monorepo (root directory pointed at the repo root for the API, at `frontend/` for the UI). This keeps the API a plain Express app importable as a Vercel serverless function (`api/index.ts`) without coupling its lifecycle to the frontend's build.

**`/stats` uses `AVG(price/m²)`, not a median.** This was a deliberate simplification — the dataset doesn't currently have enough volume per zone for percentile queries to be meaningfully more accurate than the average, so the average was kept.

## API reference

| Endpoint | Description |
|---|---|
| `GET /listings` | Paginated listings. Query params: `page`, `limit`, `offer_type`, `zone`, `maxPrice` |
| `GET /listings/:id` | Single listing by internal ID |
| `GET /listings/:id/price_history` | Chronological price changes for a listing |
| `GET /stats` | Aggregate stats: totals, averages by offer type, per-zone averages, 7-day trend |
| `GET /deals` | Listings priced well below the average €/m² for their zone (sale + rent) |

## Running locally

**Requirements:** Node.js 20+, a Postgres database (Docker Compose file included for local Postgres).

```bash
# 1. Clone and install
git clone https://github.com/MironDragos/RentRadar.git
cd RentRadar
npm install
cd frontend && npm install && cd ..

# 2. Database
docker compose up -d          # local Postgres 17 on port 5433 (user/password/db: rentradar)
# apply src/db/migration/*.sql in name order (000_baseline.sql mirrors the prod schema):
for f in src/db/migration/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"; done

# 3. Environment variables
# root .env
DATABASE_URL=postgres://rentradar:rentradar@localhost:5433/rentradar
PORT=3001
FRONTEND_URL=http://localhost:3000

# frontend/.env.local
NEXT_PUBLIC_API_URL=http://localhost:3001

# 4. Run
npm start            # API on http://localhost:3001
npm run scrape        # one-off scrape run (needs Playwright browsers: npx playwright install)
cd frontend && npm run dev   # frontend on http://localhost:3000
```

**Tests:** `npm test` runs the unit tests. `npm run test:db` also runs the integration tests against the separate `rentradar_test` database in the same Docker container (it wipes and re-creates its schema; create it once with `psql postgres://rentradar:rentradar@localhost:5433/rentradar -c "CREATE DATABASE rentradar_test"`). Tests refuse to connect to any Supabase URL.

The scraper is meant to run on a schedule (see `.github/workflows/scrape.yml`), not continuously — `npm run scrape` does a single full pass and exits.

## Telegram bot

Live as [@RadarChirii_bot](https://t.me/RadarChirii_bot): the analysis layer on top of 999.md, in Romanian and Russian. Design: `docs/superpowers/specs/2026-12-05-telegram-bot-v2-design.md`; plan and progress by phase: `docs/superpowers/plans/2026-12-05-telegram-bot-v2.md`.

- `src/telegram/bot.ts`: handlers. Menu under the chat (`keyboards.ts`), commands `/start`, `/verifica`, `/cauta`, `/buget`, `/urmarite`, `/limba`, `/ajutor`; `/stats` for the owner (`ADMIN_CHAT_ID`).
- `src/telegram/i18n/{ro,ru}.ts`: every text the bot sends. First language from Telegram (`ru`, `uk`, `be` → Russian, else Romanian).
- `src/telegram/users.ts`: users (`lang`, `source` from `t.me/<bot>?start=<source>`, `last_seen_at`) and usage events (`tg_event`).
- `src/telegram/card.ts`: the price check card (verdict, typical price, facts, alternatives); `signals.ts` the warning signals; `link.ts` reads ad links.
- `src/telegram/estimate.ts`: ads not in our data yet, read live and compared with `similar_estimate()` (`018_estimate.sql`).
- `src/telegram/search.ts`: "Caută acum"; `budget.ts`: "Bugetul meu"; `offer.ts`: "Cât să oferi?".
- `src/telegram/watch.ts`: "Urmărește" and the nightly check, run from `src/index.ts` after the scrape (price drops, gone ads).
- `src/telegram/verify.ts`: re-reads an ad on 999.md (gone / changed).
- Tables: `012_telegram.sql`, `013_telegram_dedup.sql`, `016_telegram_v2.sql`, `017_photo_index.sql`, `019_tg_watch.sql`. The v1 alert tables (`tg_alert`, `tg_sent`) are kept with their data but no longer used.

Setup:

```bash
# root .env
TELEGRAM_BOT_TOKEN=...          # from @BotFather
TELEGRAM_WEBHOOK_SECRET=...     # any long random string
API_URL=https://rentradar-api.vercel.app
SITE_URL=https://rent-radar-front.vercel.app
ADMIN_CHAT_ID=...               # your chat id: /stats answers only you
TELEGRAM_BOT_INFO=...           # optional: the getMe JSON printed by bot:webhook; skips getMe on cold starts
BOT_TIMING=1                    # optional: log durations (cold start, API calls, queries, updates) to find slow taps
TELEGRAM_CHANNEL_ID=@rentradar_md  # the public channel; the bot is an admin there

npm run bot            # local: long polling (use a separate test bot token)
npm run bot:webhook    # production: point Telegram at API_URL/telegram, set commands and descriptions (ro + ru)
npm run bot:announce   # once: tell existing users the bot changed (safe to re-run)
npm run channel:setup  # how the channel and the bot look in Telegram (safe to re-run; --dry-run to preview)
npm run channel:post   # today's channel post (GitHub Actions does this daily); --dry-run --day mon|tue|wed|fri|sat to preview
```

All variables are listed in `.env.example`.

### The channel

[@rentradar_md](https://t.me/rentradar_md) is a public channel where the bot is an admin (post, edit, delete, pin, change info). `npm run channel:setup` sets its title and description (with the words people search for, in Romanian and Russian), its photo (`frontend/public/brand/channel-photo.png`, made by `npx tsx scripts/channelPhoto.ts` from the logo) and posts the welcome message, pinned silently. It also sets the bot's display name, descriptions, commands and menu button (`src/telegram/botProfile.ts`, texts in the bot's i18n; Ukrainian and Belarusian get Russian) and its photo (`bot-photo.jpg`, same script). It compares with what Telegram has and sets only what changed; `npm run bot:webhook` uses the same texts. Everything the bot posts there is kept in `tg_channel_post` (`021_tg_channel.sql`), so a rerun edits the welcome post instead of posting it again. In GitHub Actions, set the `TELEGRAM_CHANNEL_ID` secret.

**Daily posts** (`src/telegram/channelPosts.ts`, `.github/workflows/channel.yml`, 07:00 UTC = 09:00 in Chișinău in winter), by the weekday in Chișinău, at most one a day, and nothing when there isn't enough good material:

- Mon, Wed, Fri: 3 monthly rents. Tue: 3 flats for sale. Sat: "Săptămâna în cifre" (median rent of 1- and 2-room flats per sector, this week vs last, plus the week's cheapest good 2-room flat). Thu, Sun: nothing.
- Every listing (`channelPicks.ts`): a good price 20–45% under similar ones, no warning signal, 5+ photos, first seen in the last 14 days, 25+ m², in a Chișinău sector, not posted in the last 14 days, and re-read live right before posting (gone or changed ones are dropped).
- The three of a day come from three different sectors, if possible with different rooms (studio / 1 / 2 / 3+) and one per price band (rent ≤300 / 300–500 / >500 €; sale ≤60k / 60–90k / >90k €). The price-band rule is dropped first, then the rooms rule; never the sector rule.
- The bot adds "Cele mai bune chirii, în fiecare dimineață: @rentradar_md" under a card or results screen, at most once a day per person and never in their first message. `/stats` shows subscribers, posts in the last 7 days and people who came from the channel (`?start=canal`).
- On Vercel (API project), set `TELEGRAM_CHANNEL_ID` too: the channel line and the `/stats` subscriber count use it.

On Vercel (API project) set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `SITE_URL` and `ADMIN_CHAT_ID`, and optionally `TELEGRAM_BOT_INFO` (the JSON line `npm run bot:webhook` prints at the end). Without `TELEGRAM_WEBHOOK_SECRET` the `/telegram` route is off.

The API's functions run in Paris (`cdg1`, `vercel.json`), next to the Supabase database (eu-west-3), so each query stays in Europe.

## Facebook promo

The goal is growing the Facebook Page **RentRadar Chirii Chișinău** (followers, reach, interactions). Everything we own links to it: the site's footer and every listing page ("Urmărește-ne pe Facebook" / "Мы в Facebook"), the last line of each Telegram channel post, and the bot's `/start` and `/help` texts. The URL lives in one place per package: `src/config/facebook.ts` (API, bot, channel; env `FB_PAGE_URL` overrides it) and `frontend/app/lib/links.ts` (site; env `NEXT_PUBLIC_FB_PAGE_URL`). Both fall back to `https://www.facebook.com/profile.php?id=61597597971491`.

Local commands (they read the database only; `.env` needs `DATABASE_URL`):

| Command | What it does |
|---|---|
| `npm run fb:draft` | Today's post in `out/fb-YYYY-MM-DD/`: `page.png` (1080×1080), `page.txt`, `comment.txt` (the links, for the first comment), and one variant per `native` group in `src/config/fbGroups.json`. Every listing is checked live first. |
| `npm run fb:draft -- --variant piata` | A link-free "piața săptămânii" Page post in `out/fb-YYYY-MM-DD-piata/`: `page.png` and `page.txt` with the typical monthly rent (median, last 7 days) for 1 and 2 rooms in Botanica, Buiucani, Râșcani, Ciocana, Centru and Telecentru, the count of new monthly rents up to 400 € that week, and the comment invitation. No links, no comment file. |
| `npm run fb:draft -- --variant sfat` | A link-free practical tip (`page.png`, `page.txt`), one a week in turn from the fixed list `TIPS` in `src/promo/growth.ts`, with the same comment invitation. Needs no database. |
| `npm run fb:reply "Botanica 2 camere 400"` | A short reply to a comment, with 2-3 checked listings, or `nimic potrivit`. |
| `npm run fb:inbox` | People waiting for an answer in the Page's private messages (last 24 h), with the conversation. `npm run fb:inbox -- --reply <conversation> --after <message id> "text"` sends one answer. It refuses to write first, twice, to a stale message or after 24 h. `--instagram` for Instagram. Needs no database, only `FB_INBOX_TOKEN` (a Page token that also has `pages_messaging`; `instagram_manage_messages` for Instagram). In a cloud session leave it unset: the environment's network secret for `graph.facebook.com` adds the token, so run `NODE_USE_ENV_PROXY=1 node src/promo/inbox.ts`. |
| `npm run fb:stats` | The weekly summary, follower-first: Page followers now, the change over the week and per day (`fb_daily`), the Page's week from Insights (new follows, unfollows, reach, views, interactions), the week's posts with reach and interactions (top 3); then Telegram channel subscribers, clicks by channel/group/variant, top posts and listings, group posts from `fb:log` with clicks per 100 views, `fb:reply` requests. Any figure Facebook doesn't give is `n/a`. `-- --send` also sends it to the admin chat. |
| `npm run fb:log -- --group preturimici --variant lista --views 1.2K --comments 4 --reactions 15` | Records a group post by hand (`fb_group_post`): Facebook doesn't let the Page read group insights. Optional `--date YYYY-MM-DD` (default today, Chișinău), `--note "..."`. `npm run fb:log -- --list` shows the last 10. The group must be a slug from `src/config/fbGroups.json`. |

Links carry `?src=fb-<page|group|reply>-<ddmm>[-<variant>]`; the listing page counts each click once per person and 30 minutes (`promo_click`). For an A/B test pass `-- --variant <slug>` (a letter, then up to 19 letters/digits) to `fb:draft` (files go to `out/fb-YYYY-MM-DD-<variant>/`) or `fb:reply` (`npm run fb:reply -- --variant scurt "Botanica 2 camere 400"`); the `--` is needed or npm eats the flag. `fb:reply` also logs each request (text, zone, rooms, max price, result count) in `fb_reply_query`, best-effort: a failed log never fails the reply.

**Posting rhythm.** Offers posts (the default `fb:draft`, links in the first comment) go out on weekdays; the text says so ("În zilele lucrătoare punem pe pagină..."). Meta may limit some Pages to **2 posts or comments with links a month**: `piata` and `sfat` carry no link at all, so most weeks need only 2 linked posts and the rest of the week is `piata`, `sfat` and answers in the comments. Every post ends with the invitation to write zone, rooms and budget in the comments.

**Graph metrics used** (Meta retired `page_fans`, `page_impressions*` and `post_impressions*` in 2025): `followers_count` (else `page_follows`), `page_daily_follows_unique`, `page_daily_unfollows_unique`, `page_total_media_view_unique` (reach, period `week`), `page_media_view`, `page_post_engagements`, and per post (`/{page}/published_posts`, falling back to `/posts`) `post_total_media_view_unique`, `post_media_view`, `post_clicks`. Each is asked for on its own, so a metric Meta drops later only turns its own figure into `n/a`.

**Vercel crons:** `/cron/fb-snapshot` stores the Page follower count (`fb_daily`) and the Telegram channel's subscribers (`tg_channel_daily`, Bot API `getChatMemberCount` on `TELEGRAM_CHANNEL_ID`) daily: one cron for both. `/cron/fb-weekly` sends the summary to Telegram on Mondays at 08:00 Chișinău.

Migration `030_cron_run.sql` adds `cron_run`: one row per Vercel cron call (path, start, HTTP status, short detail), because Hobby keeps request logs for one hour. `SELECT * FROM cron_run ORDER BY started_at DESC LIMIT 20;` shows what ran.

Tables from migration `028_fb_measure.sql` are applied by hand (Supabase SQL Editor: paste the file and run it; it only creates tables and indexes and is safe to re-run). Until then the summary shows `n/a` for them and `fb:log` says to apply it.

### Getting the Page token

Set these on the API project (Vercel `rentradar-api`) and in `.env` to run `fb:stats` locally:

```bash
FB_PAGE_ID=1234567890          # the Page's numeric id (Page > About > Page transparency, or the Graph Explorer)
FB_PAGE_TOKEN=EAAG...          # a long-lived Page access token, see below
TELEGRAM_ADMIN_CHAT_ID=...     # where the summary goes; falls back to ADMIN_CHAT_ID
FB_GRAPH_VERSION=v23.0         # optional
```

1. At [developers.facebook.com](https://developers.facebook.com/apps) create an app (type **Business**) with your Facebook account. You must be an admin of the Page.
2. Open the [Graph API Explorer](https://developers.facebook.com/tools/explorer/), choose the app, and under **User or Page** pick **Get User Access Token**. Tick `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_posts`, `pages_manage_engagement` and `read_insights`, then generate it and allow the Page.
3. Turn it into a long-lived user token (about 60 days): open the [Access Token Debugger](https://developers.facebook.com/tools/debug/accesstoken/), paste the token and click **Extend Access Token**.
4. With that long-lived user token, call `GET /me/accounts` in the Explorer. The `access_token` next to your Page is a **Page token that doesn't expire** (as long as you stay admin and don't change your password). That's `FB_PAGE_TOKEN`, and `id` is `FB_PAGE_ID`.
5. Check it in the Debugger: Type **Page**, Expires **Never**, scopes include all six permissions above.

If the token stops working, the summary shows `n/a` for Facebook figures (clicks still work) until you repeat steps 2-4. The app can stay in development mode: it only works on your own Page, and you are its admin.

### The Page on autopilot (Vercel crons, `src/promo/pageAuto.ts`)
- `GET /cron/fb-post` (05:47 and 06:47 UTC, Mon-Fri; only the one at 08:xx Chișinău posts): Mon piața săptămânii, Tue/Thu 3 offers with the links in the first comment, Wed the weekly tip, Fri 3 offers without links. Listings are checked live (active, same price) right before, and never reused within 30 days (`fb_page_post`). The image is drawn without a browser (satori + resvg, `cardImage.ts`, fonts in `assets/`). `?force=1&kind=links|nolinks|piata|sfat` posts now (still once a day).
- `GET /cron/fb-comments` (5 times a day): new comments on the Page's posts (last 48 h). A clear request with verified matches gets a reply as the Page (src `fb-reply-<ddmm>-pagina`); anything else goes to the Telegram admin chat with a proposed answer. `FB_AUTO_REPLY=0` sends everything to the admin chat. Handled comments are kept in `fb_page_comment`.
- `GET /cron/fb-snapshot` also stores yesterday's Insights (reach, views, engagements, follows) in `fb_insights_daily`.
- Group requests (Meta has no Groups API): copy the request into the bot as the owner, `/raspuns Botanica 2 camere 400` (or `/raspuns` as a reply to the message), and paste back the answer: 2-3 listings checked live, links with src `fb-reply-<ddmm>-tel`, logged in `fb_reply_query`. Owner = `ADMIN_CHAT_ID` or `TELEGRAM_ADMIN_CHAT_ID`.
- Missing permissions don't break anything: without `pages_manage_posts` the post text goes to the admin chat, without `pages_manage_engagement` the links comment and the replies do, without `read_insights` the figures stay empty. Needs migration 029.

### Waking the messages thread

`GET /inbox-wake` (`src/api/inboxWake.ts`) tells a Claude thread that a private message is waiting, so nobody has to poll the inbox. Supabase calls it every 5 minutes (migration `031_inbox_wake.sql`: pg_cron + pg_net), it reads Messenger and Instagram, and for a message not signalled yet it starts the `Wake` workflow, which leaves a neutral comment on the pull request the thread watches. It never answers anybody.

- Vercel env: `FB_INBOX_TOKEN` (a Page token with `pages_messaging`, plus `instagram_manage_messages` for Instagram) and `GITHUB_DISPATCH_TOKEN`.
- Which pull request: `UPDATE inbox_wake SET pr = <number>;` (`NULL` turns it off). It must stay open.
- Last check: `SELECT checked_at, status FROM inbox_wake;`

## Notes on scope

This is a portfolio project, not a production service — a few things are intentionally left as-is or deferred:

- No automated tests yet (Vitest is installed but unused) — a targeted set of unit tests around the scraper's sanity filters and `saveListing`'s branches is the plan, not full coverage.
- No alerting if a scrape run silently fails or returns near-zero results (a past bug went undetected for several days for this reason) — a Telegram/email alert on low success counts is on the roadmap.
- API query params aren't validated beyond basic parsing.
- Vercel's free tier serverless functions can have a brief cold start after a period of inactivity — not a bug if the first request after a while feels slow.

## License

Personal/portfolio project — no license file yet.