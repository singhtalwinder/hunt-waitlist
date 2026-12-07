# Hunt

Real jobs early, straight from company career pages, matched to candidates on actual fit — every department and industry, not just software. Live at [hunt.careers](https://hunt.careers).

Everything is one Next.js app in [`web/`](web): the marketing site, the candidate app (`/app`), the admin area (`/admin`), and the background job engine (`web/src/trigger`, run on Trigger.dev).

## How it works

1. **Companies.** Thousands of employers worldwide (most in the US, UK and Europe) across every industry, each with a *recipe*: how to fetch its jobs (an ATS API such as Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee, Workday, Oracle Recruiting, Eightfold, SAP SuccessFactors Career Site Builder, iCIMS, Personio, Teamtailor, Breezy, Pinpoint or BambooHR; the careers sites of Apple, Google and Amazon; or JSON-LD, sitemap, HTML, headless browser, or LLM extraction).
2. **Scraping.** `scrape-due` runs every 15 minutes, leases companies whose next scrape is due, and fans them out in batches. ATS companies scrape every 12–24 hours on small machines; browser and LLM recipes run on a separate low-concurrency queue. No ATS offers a way to be told about changes on a board we don't own (their webhooks belong to the employer's own account), so the scraper asks cheaply instead, using what the last full read left in `company_sources.config.listState` (`web/src/lib/engine/list-state.ts`):
   - **`ETag`.** Greenhouse, Lever, Ashby, Breezy, Personio and Teamtailor honour `If-None-Match`; a `304` skips the download and the parse. Other vendors send no validator or were not checked.
   - **Body hash.** For single-response JSON/XML boards without an `ETag` (Workable, Pinpoint, BambooHR, Gem, Rippling, HiBob, Keka), the same body as last time skips the diff against the database. Recruitee is left out because its body differs between identical requests.
   - **Never a delist.** A shortcut only marks the stored jobs as seen: nothing is struck, written or reopened. A full read is forced every 72 hours, and any scrape that isn't a clean success leaves the stored state alone.
   - **Quiet boards slow down.** After 4 unchanged scrapes in a row a board is checked half as often, after 12 a quarter as often (a wanted board goes 6 h → 12 h and no further, the rest 24 h → 48 h → 72 h). One change snaps it back. An interval an admin set by hand is left alone.
3. **Robustness.** One broken site never breaks a run:
   - every failure is classified (network, 4xx, 5xx, blocked, empty, invalid, config) and recorded as data, not thrown;
   - only network and 5xx errors retry;
   - invalid rows go to quarantine while the rest are kept;
   - an empty result, a drop of more than half, or a partial list never delists jobs;
   - jobs need two missed scrapes plus a verification check before they close;
   - each company carries a health state (healthy → degraded → broken → paused) with exponential backoff, and a broken recipe triggers automatic re-detection.
4. **Enrichment.** `enrich-jobs` parses location into countries/regions (`us`, `uk`, `eu`, or `other` for everywhere else)/remote scope (named areas such as "Remote - APAC", LATAM, GCC or Africa become the countries they cover), classifies seniority, role family and skills, fills missing descriptions, and sends the jobs a candidate could be shown to the Gemini Batch API for embedding (half price). A job is embedded only if at least one onboarded candidate's own hard filters (the ones the shortlist applies: where they want to work, level, field, employment type, industries they avoid) would let it through, since a vector is only ever searched for those; `web/src/lib/engine/embed-filter.ts` has the rule. `enrich-jobs` (every 15 minutes) claims and submits the next jobs, up to `EMBED_DAILY_CAP` in a rolling day, and `collect-embeddings` (every 10 minutes) stores the vectors of finished batches. A re-enriched posting keeps its vector when the text the vector comes from has not changed (`jobs.embedding_hash`). Someone who onboards or changes their profile gets the 300 newest jobs that pass their filters embedded on the spot, so their first list is not empty; the scheduled batches catch up with the rest.
5. **Matching.** `match-candidate` applies hard filters (including a salary floor: job pay in any currency is converted to the candidate's, with live rates from open.er-api.com and a built-in fallback table; see `web/src/lib/currency.ts`), shortlists by vector similarity (filtered by the countries the candidate wants inside the shortlist, so a candidate in one market isn't ranked against every job in the rest of the world), then has an LLM rank each fit (strong / stretch / skip); only the ten strongest matches of a run get a written explanation from the stronger model, the rest show a rule-based one. What a posting says in its text also decides who sees it: nothing reads postings ahead of time, so each match run reads the 60 best unread survivors itself, once each (the answer is kept). The manual `submit-job-facts` task (start it from the dashboard) can read a backlog through the Gemini Batch API (half price, answered within hours, capped by `JOB_FACTS_DAILY_CAP`), and `collect-job-facts` (every 10 minutes) stores the answers of any batch still out. Each posting is read once with the fast model, which stores the languages it requires (not ones it calls optional or a plus), the time zone a remote role is tied to, its visa stance and a level and kind of work for titles the rules couldn't place; matching then drops a role that requires a language the candidate didn't list (English is assumed; someone who listed none isn't filtered), a remote role tied to hours more than four hours from where they live, and an explicit "no sponsorship" for someone who needs it outside their home country (see `web/src/lib/match/signals.ts`). Candidates see matches in `/app/matches` and get a weekly email digest.
6. **Discovery.** Three stages, each handing its findings to the next:
   - **Find companies.** `discover-companies` follows outbound links from known sites (preferring non-software industries so the mix doesn't drift); `discover-sources` (daily) pulls a16z's portfolio, curated non-software employers, Wikidata's employers of every size (every company listed on a stock exchange, taking its country from its headquarters when it has none, then those that state an employee count, and companies, banks, hospitals and universities with a website whether or not they do), the SEC's list of Nasdaq and NYSE companies (largest first, a window of 1,500 a run, each looked up by name), employers that publish schema.org `JobPosting` data (`jobposting`: Web Data Commons' per-host list from Common Crawl, 2024-12 release, `WDC_RELEASE` picks a newer one; up to 2,500 untracked employers a run, those in countries candidates asked for first, none while 4,000 are still waiting; ATS vendors, job boards and staffing firms are filtered out by name and by a curated list, and detection rejects any site whose postings name many other employers as "Job board or aggregator"), Hacker News "Who is hiring?", Simplify's job listings and the Remote In Tech directory; `discover-yc` and `discover-a16z` add new YC and a16z portfolio companies. New domains land as candidates, carrying any ATS board, careers URL or industry the source knew about. Curated employers whose own site refuses a plain request carry their job board in `SEED_BOARDS` (`industry-seeds.ts`: AIA and HKEX on Workday, HKBU on Oracle, Hang Lung and Kerry Properties on SuccessFactors); `applySeedBoards` gives it to the ones already tracked and queues them, once, and evaluation proves the board without opening the company's site. Companies listed on an exchange (Wikidata or the SEC) are marked `listed`, also when they were already tracked: evaluation reads them first and always with the browser, a model and the agent, and `requeueListed` puts the ones rejected before that (site unreachable, no job source, a guessed board, no usable location) back in the queue, ten per hourly run. `requeueAsia` does the same, fifteen per run, for employers in East, Southeast and South Asia and for curated seeds outside the US, UK and Europe, listed or not: Cathay Pacific, AIA and most Hong Kong and China employers sit behind bot walls and were seeded rather than found on an exchange list, so they would otherwise stay "site unreachable" for good.
   - **Find their careers pages.** `evaluate-candidates` (hourly; companies in Europe and the rest of the world get the browser, a model and the AI-guided agent, and so do companies of unknown region in a country candidates picked, while US and UK companies get the plain HTTP pass; one worker runs at a time, capped per hour, and it stops when the model is out of credit instead of recording "no job source"; companies in a country candidates picked, where few employers have roles, are evaluated first, whatever their region, and `/admin/markets` shows each country's pipeline: wanted by, live jobs and employers, and where its companies stop) and `detect-source` look for each site's careers landing page, job-list pages and careers subdomain (a homepage plain HTTP can't open is tried in the browser before the site is called unreachable), then read `robots.txt` and the sitemaps (including `.gz` and sitemap indexes) for more careers pages and the section that holds job-detail pages. Under-represented industries are evaluated first.
   - **Every company on an ATS.** `discover-boards` (Greenhouse, Lever, Ashby, Workable), `discover-boards-eu` (Personio, Teamtailor, Recruitee, SmartRecruiters, Pinpoint) and `discover-boards-more` (BambooHR, Jobvite, Rippling, Gem, HiBob, Breezy, JazzHR, iCIMS, Zoho Recruit) list each vendor's boards from Common Crawl's URL index and read each board straight from the vendor's API, with no careers-page detection. Each daily run reads one of the three newest crawls (they hold different boards), so three days cover all of them. A board whose company website can't be found is still a real employer with open roles, so it is tracked under a placeholder `<slug>.<vendor>.invalid` domain (no website, logo or company page) rather than dropped; `adopt-board-only` (daily) takes on the boards earlier runs turned down for that reason, a slice at a time, and looks again for the website of each placeholder company once a month, moving the company onto it when found. Lever can't be listed this way (Common Crawl barely indexes it), so its boards come from careers-page detection.
   - **Hand off to scraping.** What was found is saved with the recipe: sitemap locations and job path for `sitemap` recipes, extra list pages for `html` recipes, `careers_url` and `industry` on the company, and every page found in `company_pages` (shown on the admin company page). Evaluation auto-approves any verified own-site job source with openings in market — tech share is a label only.
7. **Location pages.** `/jobs/[role]/[location]` ("software engineer jobs in New York") and `/jobs/in/[location]` (every role in a place) cover cities, countries and remote. A page exists only when it has enough open roles (20 for role + place, 25 for a place; see `web/src/lib/locations/counts.ts`), otherwise it is a 404 and stays out of the sitemap. Titles and descriptions carry rounded counts ("240+ open"). Pages render on first visit and then refresh every six hours. Cities live in a side table (`job_cities`), not on `jobs`, because updating that table's vector-indexed rows is very slow.
8. **Hiring insights.** Reports counted from the jobs table, scoped to US roles and dated by the employer's `posted_at`: a daily X draft, a weekly Hiring Pulse, and monthly, quarterly and yearly reports with CSV/JSON datasets. Each is built in SQL (`insight_stats`, `insight_friction`, `insight_snapshot`), turned into findings whose every figure is traced, frozen in `insight_reports` as a draft, and emailed as copy-ready X text plus branded PNG cards (no X API; posting is by hand). An admin reviews and publishes it at `/admin/insights`, which puts it on `/insights` with JSON-LD, RSS, sitemap and `llms.txt` entries. Per-role trend pages (`/insights/roles/<slug>`) appear once 56 days of daily snapshots exist. Tasks are in `web/src/trigger/insights.ts`; the rules, data audit and operating notes are in [`web/docs/insights.md`](web/docs/insights.md).
9. **Alerts.** Failures go to Sentry; `health-check` emails immediately when a large share of scrapes or a whole method fails, and `health-digest` sends a daily summary.

## Local development

```bash
cd web
npm install
cp .env.example .env.local   # or ask for the current values
npm run dev                  # http://localhost:3000
```

With `TRIGGER_INLINE=1` in `.env.local`, user-facing tasks (resume parsing, matching) run in-process so you don't need a Trigger worker locally. To run the real worker: `npm run trigger:dev`.

The same switch covers "Add an employer" (Settings, and the empty matches view): a candidate's pasted careers URL is checked in-process and, in production, by the `process-employer-submission` task. Every fetch it makes refuses private and internal addresses (`src/lib/engine/ssrf.ts`).

Useful scripts (all run from `web/`):

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests (extractors against real fixtures, delist guard, health, location, matching) |
| `npm run typecheck` / `npm run lint` | Static checks, also run in CI |
| `npm run replay -- stripe.com` | Dry-run one company's stored recipe; add `--write` to apply it |
| `npm run replay -- --detect acme.com` | Run source detection for a domain; prints each step and the careers pages found |
| `npm run replay -- --recipe greenhouse:stripe` | Run any recipe without touching the database |
| `npm run dry-run` | Dry-run every active company and report the success rate by method |
| `npm run seed` | Gather, validate and insert the initial company list (resumable) |
| `npm run ops -- enrich` / `npm run ops -- match <email>` / `npm run ops -- scrape` | Run enrichment, matching, or a real (non-dry-run) scrape by hand |
| `npm run ops -- industries` / `npm run ops -- families` | Backfill company industries; reclassify job role families after taxonomy changes |
| `npm run ops -- regions` | Re-read the location of every job marked out of region and bring in the ones that now count (run after widening the markets; then `npm run ops -- enrich` sends them for embedding). |
| `npm run ops -- embed [limit]` | Embed the jobs a candidate could be shown right now, one request at a time at full price (default 1000). The scheduled path is the Batch API; use this only when someone is waiting. |
| `npm run embed:batch -- submit\|collect\|status\|count` | Run the embedding batch flow by hand (`submit` sends the next jobs, `collect` stores finished vectors, `status` shows what is out and the daily total, `count` shows how many jobs the candidates' filters let through). |
| `npm run ops -- cities` | Recompute which cities each job belongs to (`job_cities`) from its location text. Idempotent; run after editing `web/src/lib/locations/cities.ts`. New jobs get cities during enrichment. |
| `npm run discover -- pipeline` | Local, resumable discover → evaluate → scrape → enrich → embed (also `sources`, `boards` (every company on the ATS vendors, from Common Crawl; `--only` picks vendors, `--offset` picks the crawl), `revive` (track boards once turned down for want of a company website), `domains` (look again for the website of companies tracked by their board alone), `links`, `evaluate`, `scrape`, `enrich`, `report`; see `scripts/discover.mts` for flags) |
| `npm run insights:preview -- weekly` | Build an insights report from live data and print it, with `--png` to write the cards to `.insights-preview/` and `--candidates` to list every finding considered (also `daily`, `monthly`, `quarterly`, `yearly`, or a period key like `2026-W49`). Sends and saves nothing. |
| `npm run history:check` | Health of the job history capture behind the friction findings (`job_events`, `long_listed`, lineage). |
| `npm run db:types` | Regenerate `src/lib/db/database.types.ts` |

**Bulk embedding backfills.** Each embedding write has to update the HNSW index on `jobs.embedding`, and those inserts serialize: tens of thousands of writes take hours and hit statement timeouts. For a large backlog, drop the index first, run `npm run discover -- enrich` (embeds, one request at a time, only jobs a candidate could be shown), then rebuild it once with `set statement_timeout = 0; set max_parallel_maintenance_workers = 0; set maintenance_work_mem = '64MB'; create index jobs_embedding_idx on public.jobs using hnsw (embedding extensions.vector_cosine_ops);` (the parallel build runs out of shared memory on the small instance). Drop-and-backfill took 142 s for about 6k jobs, versus roughly 5 jobs/s with the index in place. Apply SQL with `supabase db query --linked`, not `db push` (migration history isn't tracked).

## Database

Supabase project `mzxtayjoxerndfkopfjz`. Migrations live in `web/supabase/migrations`. Apply a new one with:

```bash
cd web
npx supabase db query --linked -f supabase/migrations/<file>.sql
npm run db:types
```

All tables use row-level security. Engine tables are service-role only. Users can read listings and their own candidate and match rows, and can update only specific columns.

Signup uses an emailed one-time code; see [`web/docs/supabase-email-templates.md`](web/docs/supabase-email-templates.md) for the required Supabase email template.

## Deployment

- **Vercel** builds the site from the `web/` root directory. Functions are pinned to `fra1` in `web/vercel.json` to sit next to the Supabase database (Frankfurt); the default `iad1` added a transatlantic round trip to every query. Keep the two in the same region.
- **Trigger.dev** tasks deploy from GitHub Actions on every push to `main` (`.github/workflows/ci.yml`), once the `TRIGGER_ACCESS_TOKEN` secret and `TRIGGER_PROJECT_REF` variable are set in the repository settings. Manual deploy: `cd web && npm run trigger:deploy`.
- **Enrichment** runs every 30 minutes from `.github/workflows/enrich.yml` (classify, then send pending jobs for embedding through the Batch API and store the vectors of finished batches) until Trigger's `enrich-jobs` schedule is actually deploying. Set `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `GOOGLE_GENERATIVE_AI_API_KEY` as repository secrets. Without the Gemini key, jobs are classified but not embedded.

### Environment variables

| Name | Vercel | Trigger.dev | Notes |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | yes | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | | Supabase publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | yes | Supabase secret key; never prefix with `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_SITE_URL` | yes | yes | `https://hunt.careers` |
| `TRIGGER_SECRET_KEY` | yes | | Trigger.dev **prod** secret key, so the site can start tasks |
| `GOOGLE_GENERATIVE_AI_API_KEY` | yes | yes | Gemini: resume parsing, ranking, embeddings |
| `AI_MODEL_FAST`, `AI_MODEL_SMART`, `AI_EMBEDDING_MODEL` | optional | optional | Model overrides |
| `JOB_FACTS_DAILY_CAP` | | optional | Most postings one manual `submit-job-facts` batch run may claim in a rolling day (default 5000). Nothing schedules it; matching reads postings itself. |
| `EMBED_DAILY_CAP` | | optional | Most jobs sent for embedding in a rolling day (default 25000). A spend dial: embedding costs $0.20 per million tokens at standard rates (the Batch API is billed at half that, to be confirmed on the first Google invoice), roughly 800 tokens a job. Raise it for a one-off catch-up. |
| `EVALUATE_HOURLY_CAP` | | optional | Most companies evaluated in a rolling hour (default 150, about 3,600 a day); each heavy evaluation runs Chromium and the model |
| `RESEND_API_KEY`, `EMAIL_FROM` | yes | yes | Digest and alert email |
| `ALERT_EMAIL` | | yes | Where health alerts go |
| `TWEET_EMAIL` | | optional | Where the hourly new-jobs and insights post drafts go; defaults to `ALERT_EMAIL` |
| `TWEET_RESEND_API_KEY` | | yes (for the drafts) | Resend key used only by the post-draft tasks (`hourly-job-tweet`, insights), kept apart from `RESEND_API_KEY` so it never enables candidate email |
| `ADMIN_EMAILS` | yes | | Comma-separated; these accounts get `/admin` |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | yes | `SENTRY_DSN` | Optional; errors are reported when set |
| `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | optional | | Source map upload |
| `NEXT_PUBLIC_BILLING_ENABLED` | yes | | `false` until Stripe is ready |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` | when billing is on | | Webhook endpoint: `/api/stripe/webhook` |
| `UNSUBSCRIBE_SECRET` | optional | optional | Signs unsubscribe links; defaults to the service-role key |
| `DRY_RUN` | | optional | `true` makes scheduled scrapes record results without writing jobs |
