/**
 * One-off operations against the linked database, without waiting for a schedule.
 *   npm run ops -- enrich              enrich every pending job, and send the ones a candidate could be shown for embedding
 *                                      through the Batch API (half price; vectors are stored by the next run or by `collect-embeddings`)
 *   ENRICH_MAX_MS=1500000 npm run ops -- enrich
 *                                      same, but stop after the time budget (used by CI)
 *   npm run ops -- embed [limit]       embed those jobs now, one request at a time at full price (default 1000)
 *   npm run ops -- match <email>       re-run matching for one user
 *   npm run ops -- scrape              write jobs for every due / never-scraped company
 *   npm run ops -- logos [limit]       store a logo for companies with open roles and no logo yet
 *   npm run ops -- logos-upgrade       replace low-resolution stored logos with larger ones from the site, Wikidata or the App Store
 *   npm run ops -- logos-refresh <domain>  re-fetch one company's logo (wrong customer mark, stale file)
 *   npm run ops -- cities              (re)compute the normalized `cities` of every non-closed job from its location text
 *   npm run ops -- lineage             link every job to its role lineage (same company, title, location) so re-listings can be told from new roles
 *   npm run ops -- industries [limit]  classify active companies that have no industry yet (from their job titles)
 *   npm run ops -- families            re-run role_family from title for every active job (picks up new families)
 *   npm run ops -- regions             re-derive countries/regions/in_region for every job marked out of region (run after widening the markets)
 *   npm run ops -- countries           fill in every company's country (from its roles, else its domain) for the markets page
 *   npm run ops -- facts [limit]       read postings nobody has read yet (languages, time zone, visa stance); 600 per batch, repeats until `limit` (default 3000)
 *   npm run ops -- rematch [--apply]  remove "For you" matches that no longer pass the rules, and repeats of the same posting (dry run unless --apply; saved/applied/dismissed are never touched)
 *   npm run ops -- languages          rewrite job_facts.languages as plain language names ("fluent English" → english); phrases naming no language are dropped
 *   npm run ops -- titles [limit]      label job titles the word rules cannot place (title_profiles); 1000 per batch (the API row cap), repeats until `limit` (default 5000)
 */
import { aiConfigured } from '../src/lib/ai/models'
import { closeBrowser } from '../src/lib/engine/browser'
import { profileFromTitle, storedFamily } from '../src/lib/engine/title-profile'
import { labelPendingTitles } from '../src/lib/engine/titles/label'
import { languagesIn } from '../src/lib/languages'
import { sweepStaleMatches } from '../src/lib/match/rematch'
import { mapLimit } from '../src/lib/engine/http'
import { classifyIndustry } from '../src/lib/engine/industry'
import { scrapeCompany } from '../src/lib/engine/scrape'
import { needsBrowser } from '../src/lib/engine/types'
import { deriveFields, enrichPending } from '../src/lib/engine/enrich'
import { loadEmbedFilters } from '../src/lib/engine/embed-filter'
import { collectEmbeddingBatches, embedDailyCap, embedPending, submitEmbeddingBatches } from '../src/lib/engine/embeddings'
import { refreshCompanyCountries } from '../src/lib/engine/discovery/countries'
import { extractPendingJobFacts } from '../src/lib/engine/facts/run'
import { backfillLogos, refreshCompanyLogo, upgradeLogos } from '../src/lib/engine/logo'
import { matchCandidate } from '../src/lib/match/match'
import { selectAll, chunk } from '../src/lib/db/paginate'
import { citiesFromLocation } from '../src/lib/locations/cities'
import { lineageKey } from '../src/lib/engine/history'
import { createServiceClient } from '../src/lib/supabase/service'

const db = createServiceClient()
const [command, arg] = process.argv.slice(2)

if (command === 'enrich') {
  const batch = 1500
  const maxMs = Number(process.env.ENRICH_MAX_MS) || 0
  const started = Date.now()
  if (aiConfigured()) {
    const collected = await collectEmbeddingBatches(db, { deadlineMs: 300_000 })
    console.log(`embedding batches: checked ${collected.checked} · still running ${collected.stillRunning} · stored ${collected.stored} · released ${collected.released}`)
  }
  const filters = aiConfigured() ? await loadEmbedFilters(db) : null
  for (;;) {
    const stats = await enrichPending(db, batch)
    const sent = filters ? await submitEmbeddingBatches(db, { limit: batch, dailyCap: embedDailyCap(), filters }) : null
    console.log(`enriched ${stats.enriched} · described ${stats.described} · skipped ${stats.skipped} · failed ${stats.failed} · sent for embedding ${sent?.submitted ?? 0}`)
    if (stats.enriched + stats.failed === 0 && !sent?.submitted) break
    if (maxMs && Date.now() - started >= maxMs) {
      console.log(`stopping after ${maxMs}ms with work remaining`)
      break
    }
  }
} else if (command === 'embed') {
  console.log(`embedded ${await embedPending(db, Number(arg) || 1000, { onError: console.warn })}`)
} else if (command === 'match' && arg) {
  const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 })
  const user = users.users.find((u) => u.email?.toLowerCase() === arg.toLowerCase())
  if (!user) throw new Error(`No user ${arg}`)
  const { data: c } = await db.from('candidates').select('id').eq('user_id', user.id).single()
  if (!c) throw new Error(`${arg} has no candidate profile`)
  console.log(await matchCandidate(db, c.id, { reason: 'manual' }))
} else if (command === 'scrape') {
  const now = new Date().toISOString()
  await db.from('companies').update({ next_scrape_at: now }).eq('status', 'active').is('last_scraped_at', null)
  const batchId = `ops-scrape:${now}`
  let done = 0
  let jobsNew = 0
  for (;;) {
    const { data, error } = await db.rpc('claim_due_companies', { p_limit: 200 })
    if (error) throw error
    if (!data?.length) break
    const http = data.filter((row) => row.method && !needsBrowser(row.method))
    const browser = data.filter((row) => needsBrowser(row.method))
    const run = async (row: (typeof data)[number]) => {
      const outcome = await scrapeCompany(db, row.company_id, { dryRun: false, batchId })
      done += 1
      jobsNew += outcome.jobsNew
      if (done % 25 === 0) console.log(`  ${done} companies · ${jobsNew} new jobs · last ${outcome.status} ${outcome.jobsFound} found`)
      return outcome
    }
    await Promise.all([mapLimit(http, 8, run), mapLimit(browser, 2, run)])
    const skipped = data.length - http.length - browser.length
    if (skipped) console.log(`  skipped ${skipped} with no recipe`)
  }
  console.log(`scraped ${done} companies, ${jobsNew} new jobs`)
  await closeBrowser()
} else if (command === 'logos') {
  console.log(await backfillLogos(db, { limit: arg ? Number(arg) : 5000 }))
} else if (command === 'logos-upgrade') {
  console.log(await upgradeLogos(db))
} else if (command === 'logos-refresh' && arg) {
  const { data: company, error } = await db
    .from('companies')
    .select('id, domain, website, name, logo_url, company_sources(method, ats_slug)')
    .eq('domain', arg.toLowerCase())
    .maybeSingle()
  if (error) throw error
  if (!company) throw new Error(`No company ${arg}`)
  console.log(await refreshCompanyLogo(db, company))
} else if (command === 'logos-refresh') {
  throw new Error('logos-refresh needs a domain, e.g. npm run ops -- logos-refresh teikametrics.com')
} else if (command === 'cities') {
  const jobs = await selectAll<{ id: string; location_raw: string | null; countries: string[] }>(
    (from, to) => db.from('jobs').select('id, location_raw, countries').neq('status', 'closed').order('id').range(from, to),
  )
  const existing = await selectAll<{ job_id: string; city: string }>(
    (from, to) => db.from('job_cities').select('job_id, city').order('job_id').order('city').range(from, to),
  )
  const have = new Set(existing.map((r) => `${r.job_id}|${r.city}`))
  const jobIds = new Set(jobs.map((j) => j.id))
  const want = new Set<string>()
  const toInsert: { job_id: string; city: string }[] = []
  for (const job of jobs) {
    for (const city of citiesFromLocation(job.location_raw, job.countries)) {
      want.add(`${job.id}|${city}`)
      if (!have.has(`${job.id}|${city}`)) toInsert.push({ job_id: job.id, city })
    }
  }
  // Rows for cities a job no longer matches (its location changed, or the rules did). Rows of closed jobs stay.
  const stale = existing.filter((r) => jobIds.has(r.job_id) && !want.has(`${r.job_id}|${r.city}`))
  for (const batch of chunk(toInsert, 1000)) {
    const { error } = await db.from('job_cities').upsert(batch, { onConflict: 'job_id,city', ignoreDuplicates: true })
    if (error) throw error
  }
  for (const r of stale) {
    const { error } = await db.from('job_cities').delete().eq('job_id', r.job_id).eq('city', r.city)
    if (error) throw error
  }
  console.log(`checked ${jobs.length} jobs: added ${toInsert.length} city links, removed ${stale.length}`)
} else if (command === 'lineage') {
  // Links every job (closed ones too, since a re-listing is a closed job and a newer one) to its role lineage. New jobs get a
  // row when they are inserted, so this only fills in the history from before that. Keyset paging, because the table is large.
  let last = '00000000-0000-0000-0000-000000000000'
  let seen = 0
  let linked = 0
  for (;;) {
    const { data, error } = await db
      .from('jobs')
      .select('id, company_id, title, location_raw')
      .gt('id', last)
      .order('id')
      .limit(1000)
    if (error) throw error
    if (!data?.length) break
    last = data[data.length - 1].id
    seen += data.length
    const rows = data.map((j) => ({ job_id: j.id, lineage_key: lineageKey(j.company_id, j.title, j.location_raw) }))
    const { error: upsertError } = await db.from('job_lineage').upsert(rows, { onConflict: 'job_id', ignoreDuplicates: true })
    if (upsertError) throw upsertError
    linked += rows.length
    if (seen % 20000 === 0) console.log(`  ${seen} jobs`)
  }
  console.log(`checked ${seen} jobs, linked ${linked}`)
} else if (command === 'industries') {
  const limit = arg ? Number(arg) : 2000
  const { data: companies, error } = await db
    .from('companies')
    .select('id, name, domain')
    .eq('status', 'active')
    .is('industry', null)
    .order('active_job_count', { ascending: false })
    .limit(limit)
  if (error) throw error
  let labeled = 0
  let skipped = 0
  await mapLimit(companies ?? [], 8, async (c) => {
    const { data: jobs } = await db.from('jobs').select('title, department').eq('company_id', c.id).eq('status', 'active').limit(80)
    const titles = (jobs ?? []).map((j) => j.title)
    const departments = (jobs ?? []).flatMap((j) => (j.department ? [j.department] : []))
    const industry = await classifyIndustry({ name: c.name, domain: c.domain, titles, departments }, { useLlm: titles.length < 5 })
    if (!industry) {
      skipped += 1
      return
    }
    const { error: updateError } = await db.from('companies').update({ industry }).eq('id', c.id)
    if (updateError) throw updateError
    labeled += 1
  })
  console.log(`labeled ${labeled} companies · skipped ${skipped} (no clear signal) · of ${companies?.length ?? 0} missing an industry`)
} else if (command === 'families') {
  const jobs = await selectAll<{ id: string; title: string; role_family: string | null }>((from, to) =>
    db.from('jobs').select('id, title, role_family').eq('status', 'active').order('id').range(from, to),
  )
  let changed = 0
  for (const part of chunk(jobs, 500)) {
    const updates = part.flatMap((j) => {
      const family = storedFamily(profileFromTitle(j.title))
      return family !== j.role_family ? [{ id: j.id, role_family: family }] : []
    })
    await mapLimit(updates, 10, async (u) => {
      const { error: updateError } = await db.from('jobs').update({ role_family: u.role_family }).eq('id', u.id)
      if (updateError) throw updateError
      changed += 1
    })
  }
  console.log(`checked ${jobs.length} active jobs · updated role_family on ${changed}`)
} else if (command === 'regions') {
  // Jobs set aside as out of region when only the US, UK and EU counted. Re-reading their locations with the current
  // rules brings the rest of the world in; embedding then follows from `enrich` (matchable jobs with no vector).
  // Pages by primary key and filters here: there is no index on in_region = false, so asking the database to find
  // them times out on a busy instance. Each call retries, since this runs alongside scrapes.
  const retry = async <T,>(what: string, fn: () => PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> => {
    for (let attempt = 1; ; attempt += 1) {
      const { data, error } = await fn()
      if (!error) return data as T
      if (attempt >= 6) throw new Error(`${what}: ${error.message}`)
      console.warn(`${what} failed (${error.message}); retry ${attempt}`)
      await new Promise((r) => setTimeout(r, 5000 * attempt))
    }
  }
  const companies: { id: string; region: string }[] = []
  for (let from = 0; ; from += 1000) {
    const page = await retry('companies', () => db.from('companies').select('id, region').order('id').range(from, from + 999))
    companies.push(...page)
    if (page.length < 1000) break
  }
  const regionByCompany = new Map(companies.map((c) => [c.id, c.region]))
  console.log(`loaded ${companies.length} companies`)
  let last = '00000000-0000-0000-0000-000000000000'
  let scanned = 0
  let checked = 0
  let moved = 0
  for (;;) {
    const page = await retry('jobs', () =>
      db
        .from('jobs')
        .select('id, company_id, url, external_id, title, location_raw, countries, workplace, employment_type, in_region, status')
        .gt('id', last)
        .order('id')
        .limit(300),
    )
    if (!page.length) break
    last = page[page.length - 1].id
    scanned += page.length
    const outside = page.filter((j) => j.in_region === false && j.status !== 'closed')
    await mapLimit(outside, 10, async (j) => {
      const f = deriveFields({ ...j, description: null, salary_min: null, salary_max: null, salary_currency: null, countries: j.countries ?? [] }, regionByCompany.get(j.company_id) ?? null)
      checked += 1
      if (!f.in_region) return
      await retry('update', () =>
        db.from('jobs').update({ countries: f.countries, regions: f.regions, workplace: f.workplace, remote_scope: f.remote_scope, in_region: true }).eq('id', j.id).select('id'),
      )
      moved += 1
    })
    console.log(`scanned ${scanned} · out of region ${checked} · now in region ${moved}`)
  }
  console.log(`done: ${moved} of ${checked} out-of-region jobs are now in region`)
} else if (command === 'countries') {
  console.log(await refreshCompanyCountries(db))
} else if (command === 'facts') {
  const cap = Number(arg) || 3000
  let done = 0
  while (done < cap) {
    const stats = await extractPendingJobFacts(db, { limit: Math.min(600, cap - done), concurrency: 10 })
    done += stats.picked
    console.log(`picked ${stats.picked} · saved ${stats.saved} · failed ${stats.failed} · tokens in ${stats.tokens.input} out ${stats.tokens.output}`)
    if (stats.picked < 600 || stats.saved === 0) break
  }
} else if (command === 'languages') {
  const rows = await selectAll<{ job_id: string; languages: string[] }>(
    (from, to) => db.from('job_facts').select('job_id, languages').not('languages', 'eq', '{}').order('job_id').range(from, to),
    200_000,
  )
  const changed = rows
    .map((r) => ({ job_id: r.job_id, before: r.languages, after: [...new Set(r.languages.flatMap(languagesIn))] }))
    .filter((r) => r.before.length !== r.after.length || r.before.some((l, i) => l !== r.after[i]))
  console.log(`${rows.length} postings name languages; ${changed.length} need rewriting`)
  let done = 0
  await mapLimit(changed, 10, async (r) => {
    const { error } = await db.from('job_facts').update({ languages: r.after }).eq('job_id', r.job_id)
    if (error) throw error
    done += 1
  })
  console.log(`rewrote ${done}`)
} else if (command === 'rematch') {
  const apply = arg === '--apply'
  const { data: people } = await db.from('candidates').select('id').not('onboarding_completed_at', 'is', null)
  let failing = 0
  let repeated = 0
  for (const person of people ?? []) {
    const r = await sweepStaleMatches(db, person.id, { apply })
    failing += r.failing
    repeated += r.repeated
    console.log(`${person.id.slice(0, 8)} checked ${r.checked} · fail the rules ${r.failing} · repeats ${r.repeated}${apply ? ` · removed ${r.removed}` : ''}${r.sample.length ? ` · e.g. ${r.sample.slice(0, 4).join(' | ')}` : ''}`)
  }
  console.log(apply ? `removed ${failing + repeated}` : `dry run: would remove ${failing + repeated} (${failing} fail the rules, ${repeated} repeats). Run with --apply to do it.`)
} else if (command === 'titles') {
  const cap = Number(arg) || 5000
  let done = 0
  while (done < cap) {
    const stats = await labelPendingTitles(db, { limit: Math.min(1000, cap - done), concurrency: 6 })
    done += stats.picked
    console.log(`picked ${stats.picked} · by rules ${stats.byRules} · labelled ${stats.labelled} · failed ${stats.failed} · tokens in ${stats.tokens.input} out ${stats.tokens.output}${stats.lastError ? ` · ${stats.lastError}` : ''}`)
    if (stats.picked < 1000 || stats.labelled + stats.byRules === 0) break
  }
} else {
  console.log('usage: npm run ops -- enrich | match <email> | scrape | logos [limit] | logos-upgrade | cities | lineage | industries [limit] | families | regions | countries | facts [limit] | titles [limit] | rematch [--apply] | languages')
  process.exit(1)
}
