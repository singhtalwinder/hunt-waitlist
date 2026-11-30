/**
 * One-off operations against the linked database, without waiting for a schedule.
 *   npm run ops -- enrich              enrich (and embed, if AI is configured) every pending job
 *   ENRICH_MAX_MS=1500000 npm run ops -- enrich
 *                                      same, but stop after the time budget (used by CI)
 *   npm run ops -- match <email>       re-run matching for one user
 *   npm run ops -- scrape              write jobs for every due / never-scraped company
 *   npm run ops -- logos [limit]       store a logo for companies with open roles and no logo yet
 *   npm run ops -- logos-upgrade       replace low-resolution stored logos with larger ones where the site has one
 *   npm run ops -- cities              (re)compute the normalized `cities` of every non-closed job from its location text
 */
import { closeBrowser } from '../src/lib/engine/browser'
import { mapLimit } from '../src/lib/engine/http'
import { scrapeCompany } from '../src/lib/engine/scrape'
import { needsBrowser } from '../src/lib/engine/types'
import { embedPending, enrichPending } from '../src/lib/engine/enrich'
import { backfillLogos, upgradeLogos } from '../src/lib/engine/logo'
import { matchCandidate } from '../src/lib/match/match'
import { selectAll, chunk } from '../src/lib/db/paginate'
import { citiesFromLocation } from '../src/lib/locations/cities'
import { createServiceClient } from '../src/lib/supabase/service'

const db = createServiceClient()
const [command, arg] = process.argv.slice(2)

if (command === 'enrich') {
  const batch = 1500
  const maxMs = Number(process.env.ENRICH_MAX_MS) || 0
  const started = Date.now()
  for (;;) {
    const stats = await enrichPending(db, batch)
    const embedded = await embedPending(db, batch)
    console.log(`enriched ${stats.enriched} · described ${stats.described} · failed ${stats.failed} · embedded ${embedded}`)
    if (stats.enriched + stats.failed === 0 && embedded === 0) break
    if (maxMs && Date.now() - started >= maxMs) {
      console.log(`stopping after ${maxMs}ms with work remaining`)
      break
    }
  }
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
} else {
  console.log('usage: npm run ops -- enrich | match <email> | scrape | logos [limit] | logos-upgrade | cities')
  process.exit(1)
}
