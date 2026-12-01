# Hunt

Real tech jobs early, straight from company career pages, matched to candidates on actual fit. Live at [hunt.careers](https://hunt.careers).

Everything is one Next.js app in [`web/`](web): the marketing site, the candidate app (`/app`), the admin area (`/admin`), and the background job engine (`web/src/trigger`, run on Trigger.dev).

## How it works

1. **Companies.** About 2,000 US/UK/EU tech companies, each with a *recipe*: how to fetch its jobs (an ATS API such as Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee or Workday; or JSON-LD, sitemap, HTML, headless browser, or LLM extraction).
2. **Scraping.** `scrape-due` runs every 15 minutes, leases companies whose next scrape is due, and fans them out in batches. ATS companies scrape every 12–24 hours on small machines; browser and LLM recipes run on a separate low-concurrency queue.
3. **Robustness.** One broken site never breaks a run:
   - every failure is classified (network, 4xx, 5xx, blocked, empty, invalid, config) and recorded as data, not thrown;
   - only network and 5xx errors retry;
   - invalid rows go to quarantine while the rest are kept;
   - an empty result, a drop of more than half, or a partial list never delists jobs;
   - jobs need two missed scrapes plus a verification check before they close;
   - each company carries a health state (healthy → degraded → broken → paused) with exponential backoff, and a broken recipe triggers automatic re-detection.
4. **Enrichment.** `enrich-jobs` parses location into countries/regions/remote scope, classifies seniority, role family and skills, fills missing descriptions, and embeds each job.
5. **Matching.** `match-candidate` applies hard filters, shortlists by vector similarity, then has an LLM rank and explain each fit (strong / stretch). Candidates see matches in `/app/matches` and get a weekly email digest.
6. **Discovery.** `discover-companies` follows outbound links and ATS references from known companies. It auto-approves only when the evidence is on the company's own site; everything else waits in `/admin/discovery`.
7. **Location pages.** `/jobs/[role]/[location]` ("software engineer jobs in New York") and `/jobs/in/[location]` (every role in a place) cover cities, countries and remote. A page exists only when it has enough open roles (20 for role + place, 25 for a place; see `web/src/lib/locations/counts.ts`), otherwise it is a 404 and stays out of the sitemap. Titles and descriptions carry rounded counts ("240+ open"). Pages render on first visit and then refresh every six hours. Cities live in a side table (`job_cities`), not on `jobs`, because updating that table's vector-indexed rows is very slow.
8. **Alerts.** Failures go to Sentry; `health-check` emails immediately when a large share of scrapes or a whole method fails, and `health-digest` sends a daily summary.

## Local development

```bash
cd web
npm install
cp .env.example .env.local   # or ask for the current values
npm run dev                  # http://localhost:3000
```

With `TRIGGER_INLINE=1` in `.env.local`, user-facing tasks (resume parsing, matching) run in-process so you don't need a Trigger worker locally. To run the real worker: `npm run trigger:dev`.

Useful scripts (all run from `web/`):

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests (extractors against real fixtures, delist guard, health, location, matching) |
| `npm run typecheck` / `npm run lint` | Static checks, also run in CI |
| `npm run replay -- stripe.com` | Dry-run one company's stored recipe; add `--write` to apply it |
| `npm run replay -- --detect acme.com` | Run source detection for a domain |
| `npm run replay -- --recipe greenhouse:stripe` | Run any recipe without touching the database |
| `npm run dry-run` | Dry-run every active company and report the success rate by method |
| `npm run seed` | Gather, validate and insert the initial company list (resumable) |
| `npm run ops -- enrich` / `npm run ops -- match <email>` / `npm run ops -- scrape` | Run enrichment, matching, or a real (non-dry-run) scrape by hand |
| `npm run ops -- cities` | Recompute which cities each job belongs to (`job_cities`) from its location text. Idempotent; run after editing `web/src/lib/locations/cities.ts`. New jobs get cities during enrichment. |
| `npm run db:types` | Regenerate `src/lib/db/database.types.ts` |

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

- **Vercel** builds the site from the `web/` root directory.
- **Trigger.dev** tasks deploy from GitHub Actions on every push to `main` (`.github/workflows/ci.yml`), once the `TRIGGER_ACCESS_TOKEN` secret and `TRIGGER_PROJECT_REF` variable are set in the repository settings. Manual deploy: `cd web && npm run trigger:deploy`.
- **Enrichment** runs every 30 minutes from `.github/workflows/enrich.yml` (classify + embed pending jobs) until Trigger's `enrich-jobs` schedule is actually deploying. Set `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `GOOGLE_GENERATIVE_AI_API_KEY` as repository secrets. Without the Gemini key, jobs are classified but not embedded.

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
| `RESEND_API_KEY`, `EMAIL_FROM` | yes | yes | Digest and alert email |
| `ALERT_EMAIL` | | yes | Where health alerts go |
| `TWEET_EMAIL` | | optional | Where the hourly new-jobs post drafts go; defaults to `ALERT_EMAIL` |
| `TWEET_RESEND_API_KEY` | | yes (for the drafts) | Resend key used only by `hourly-job-tweet`, kept apart from `RESEND_API_KEY` so it never enables candidate email |
| `ADMIN_EMAILS` | yes | | Comma-separated; these accounts get `/admin` |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | yes | `SENTRY_DSN` | Optional; errors are reported when set |
| `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | optional | | Source map upload |
| `NEXT_PUBLIC_BILLING_ENABLED` | yes | | `false` until Stripe is ready |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` | when billing is on | | Webhook endpoint: `/api/stripe/webhook` |
| `UNSUBSCRIBE_SECRET` | optional | optional | Signs unsubscribe links; defaults to the service-role key |
| `DRY_RUN` | | optional | `true` makes scheduled scrapes record results without writing jobs |
