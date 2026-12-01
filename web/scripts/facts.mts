/**
 * Extract structured matching signals with a model. Dry run by default: prints what it found, how it compares to the
 * current rules, the token usage and what the full backfill would cost. Nothing is saved without --write.
 *
 *   npm run facts -- companies [--limit 40] [--all] [--redo] [--tier low,medium] [--domains a.com,b.com] [--concurrency 6] [--write]
 *       Company type, size, age, ownership, HQ (and industry, where missing). Samples at random unless --all.
 *       Each company's homepage title and description go to the model so it knows which company a domain is.
 *   npm run facts -- jobs [--limit 60] [--write]
 *       Level, years required, visa stance, languages and so on, read from each job's description. Random sample.
 */
import { randomUUID } from 'node:crypto'
import { fastModelId } from '../src/lib/ai/models'
import { mapLimit } from '../src/lib/engine/http'
import { fetchEvidence } from '../src/lib/engine/facts/company-evidence'
import { extractCompanyFacts, type CompanyFacts } from '../src/lib/engine/facts/company-facts'
import { descriptionHash, extractJobFacts, type JobFacts, type RawJobFacts } from '../src/lib/engine/facts/job-facts'
import { createServiceClient } from '../src/lib/supabase/service'

const db = createServiceClient()
const args = process.argv.slice(2)
const command = args[0]
const flag = (name: string) => args.includes(`--${name}`)
const num = (name: string, fallback: number) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback
}

// Google's published rates per 1M tokens for gemini-3.5-flash-lite; the Batch API is half of standard.
const PRICE = { input: 0.3, output: 2.5 }
const usd = (t: { input: number; output: number }, batch = false) => ((t.input * PRICE.input + t.output * PRICE.output) / 1e6) * (batch ? 0.5 : 1)
const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : 'n/a')
const tally = <T,>(items: T[], key: (t: T) => string | null | undefined) => {
  const m = new Map<string, number>()
  for (const i of items) m.set(key(i) ?? 'null', (m.get(key(i) ?? 'null') ?? 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ')
}
const clip = (s: string | null | undefined, n: number) => ((s ?? '').length > n ? `${(s ?? '').slice(0, n - 1)}…` : (s ?? '').padEnd(n))


/** Supabase errors from an unhealthy project carry a whole Cloudflare HTML page; keep the part that says what happened. */
const shortError = (err: unknown) => {
  const raw = String((err as { message?: string })?.message ?? err)
  const title = raw.match(/<title>([^<]+)<\/title>/i)?.[1]
  return (title ?? raw).replace(/\s+/g, ' ').slice(0, 160)
}

/** Retries a database call that failed because the project was briefly unreachable (5xx, timeouts), with growing waits. */
async function withRetry<T>(label: string, run: () => PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const { data, error } = await run()
    if (!error) return data
    const message = shortError(error)
    if (attempt >= 5 || !/52\d|50\d|timeout|timed out|fetch failed|ECONN|upstream/i.test(message)) throw new Error(`${label}: ${message}`)
    const wait = 10_000 * (attempt + 1)
    console.warn(`  ${label}: ${message} · retrying in ${wait / 1000}s`)
    await new Promise((r) => setTimeout(r, wait))
  }
}

/** Random rows without a table scan: probe the primary key at random points and take a few rows after each. */
async function randomRows<T extends { id: string }>(limit: number, fetchAfter: (id: string, n: number) => PromiseLike<T[]>): Promise<T[]> {
  const out = new Map<string, T>()
  for (let attempts = 0; out.size < limit && attempts < limit * 3; attempts += 1) {
    for (const row of await fetchAfter(randomUUID(), 4)) if (out.size < limit) out.set(row.id, row)
  }
  return [...out.values()]
}

async function companies() {
  const everything = flag('all') || args.includes('--tier')
  const limit = num('limit', everything ? 5000 : 40)
  const base = () => {
    let q = db.from('companies').select('id, name, domain, region, active_job_count, industry, discovered_from').eq('status', 'active')
    const tier = args.indexOf('--tier')
    if (tier >= 0) q = q.in('facts_confidence', args[tier + 1].split(','))
    else if (!flag('redo')) q = q.is('facts_at', null)
    return q
  }
  type Row = { id: string; name: string; domain: string; region: string; active_job_count: number; industry: string | null; discovered_from: string }
  const domainsArg = args.indexOf('--domains')
  let rows: Row[]
  if (domainsArg >= 0) {
    rows = (await withRetry('load companies', () => db.from('companies').select('id, name, domain, region, active_job_count, industry, discovered_from').in('domain', args[domainsArg + 1].split(',')))) ?? []
  } else if (everything) {
    // Pages of 1,000 (the API's cap), the companies with the most open roles first.
    rows = []
    for (let from = 0; rows.length < limit; from += 1000) {
      const page = (await withRetry('load companies', () => base().order('active_job_count', { ascending: false }).order('id').range(from, from + 999))) ?? []
      rows.push(...page)
      if (page.length < 1000) break
    }
    rows = rows.slice(0, limit)
  } else {
    rows = await randomRows<Row>(limit, async (id, n) => {
      const { data, error } = await base().gt('id', id).order('id').limit(n)
      if (error) throw error
      return data ?? []
    })
  }
  console.log(`${rows.length} companies · ${fastModelId()} · ${flag('write') ? 'WRITING' : 'dry run'}\n`)

  const results: { row: Row; facts: CompanyFacts }[] = []
  const usage = { input: 0, output: 0 }
  let failed = 0
  await mapLimit(rows, num('concurrency', 6), async (row) => {
    try {
      const jobs = await withRetry('load titles', () => db.from('jobs').select('title').eq('company_id', row.id).eq('status', 'active').limit(20))
      const evidence = await fetchEvidence(row.domain)
      const { facts, usage: u } = await extractCompanyFacts(
        { name: row.name, domain: row.domain, region: row.region, activeJobs: row.active_job_count, titles: (jobs ?? []).map((j) => j.title), about: evidence.text, discoveredFrom: row.discovered_from },
        { org: evidence.org },
      )
      usage.input += u.input
      usage.output += u.output
      results.push({ row, facts })
      if (results.length % 100 === 0) console.log(`  ${results.length}/${rows.length} · failed ${failed} · $${usd(usage).toFixed(2)}`)
      if (flag('write')) {
        await withRetry('save', () => db
          .from('companies')
          .update({
            company_type: facts.company_type,
            size_band: facts.size_band,
            founded_year: facts.founded_year,
            ownership: facts.ownership,
            business_model: facts.business_model,
            hq_country: facts.hq_country,
            hq_city: facts.hq_city,
            facts_confidence: facts.facts_confidence,
            facts_source: 'model',
            facts_at: new Date().toISOString(),
            ...(row.industry ? {} : { industry: facts.industry }),
          })
          .eq('id', row.id)
          .select('id'))
      }
    } catch (err) {
      failed += 1
      console.warn(`  ${row.domain}: ${shortError(err)}`)
    }
  })

  for (const { row, facts } of results.slice(0, 60)) {
    console.log(
      `${clip(row.name, 26)} ${clip(row.domain, 24)} ${clip(facts.industry, 24)} ${clip(facts.company_type, 10)} ${clip(facts.size_band, 10)} ${clip(facts.founded_year?.toString(), 5)} ${clip(facts.ownership, 8)} ${clip(facts.hq_country, 3)} ${clip(facts.hq_city, 16)} ${facts.facts_confidence}`,
    )
  }
  const f = results.map((r) => r.facts)
  console.log(`\nok ${f.length} · failed ${failed}`)
  console.log(`confidence: ${tally(f, (x) => x.facts_confidence)}`)
  console.log(`type: ${tally(f, (x) => x.company_type)}`)
  console.log(`size: ${tally(f, (x) => x.size_band)}`)
  console.log(`known: type ${pct(f.filter((x) => x.company_type).length, f.length)} · size ${pct(f.filter((x) => x.size_band).length, f.length)} · founded ${pct(f.filter((x) => x.founded_year).length, f.length)} · HQ country ${pct(f.filter((x) => x.hq_country).length, f.length)}`)
  console.log(`tokens in ${usage.input} out ${usage.output} · $${usd(usage).toFixed(4)} now · ${f.length ? `~$${((usd(usage) / f.length) * 2100).toFixed(2)} for all 2,100 companies (3 samples each)` : ''}`)
}

async function jobs() {
  const limit = num('limit', 60)
  type Row = {
    id: string
    title: string
    description: string | null
    location_raw: string | null
    department: string | null
    role_family: string | null
    seniority: string | null
    companies: { name: string } | null
  }
  // Sample through companies (a small table) and each one's index on (company_id, status): random primary-key probes
  // into `jobs` are slow while that table is busy being updated.
  const picked = await randomRows<{ id: string }>(limit * 2, async (id, n) => {
    return (await withRetry('sample companies', () => db.from('companies').select('id').eq('status', 'active').gt('active_job_count', 0).gt('id', id).order('id').limit(n))) ?? []
  })
  const sampled: Row[] = []
  await mapLimit(picked, 4, async (c) => {
    const data = await withRetry('sample jobs', () =>
      db.from('jobs').select('id, title, description, location_raw, department, role_family, seniority, companies(name)').eq('company_id', c.id).eq('status', 'active').not('description', 'is', null).limit(1),
    )
    sampled.push(...((data ?? []) as unknown as Row[]))
  })
  const rows = sampled
    .filter((r) => (r.description ?? '').length >= 300)
    .slice(0, limit)
  console.log(`${rows.length} jobs (descriptions of 300+ characters) · ${fastModelId()} · ${flag('write') ? 'WRITING' : 'dry run'}\n`)

  const results: { row: Row; facts: JobFacts; raw: RawJobFacts }[] = []
  const usage = { input: 0, output: 0 }
  let failed = 0
  await mapLimit(rows, 6, async (row) => {
    try {
      const input = { title: row.title, company: row.companies?.name ?? 'Unknown', location: row.location_raw, department: row.department, description: row.description ?? '' }
      const { facts, raw, usage: u } = await extractJobFacts(input)
      usage.input += u.input
      usage.output += u.output
      results.push({ row, facts, raw })
      if (flag('write')) {
        await withRetry('save', () =>
          db.from('job_facts').upsert({ job_id: row.id, ...facts, description_hash: descriptionHash(input), model: fastModelId(), extracted_at: new Date().toISOString() }, { onConflict: 'job_id' }).select('job_id'),
        )
      }
    } catch (err) {
      failed += 1
      console.warn(`  ${row.title.slice(0, 40)}: ${shortError(err)}`)
    }
  })

  for (const { row, facts } of results.slice(0, 60)) {
    const fam = row.role_family === facts.role_family ? facts.role_family : `${row.role_family ?? '-'}→${facts.role_family}`
    const lvl = row.seniority === facts.seniority ? (facts.seniority ?? '-') : `${row.seniority ?? '-'}→${facts.seniority ?? '-'}`
    const yrs = facts.years_min === null ? '-' : `${facts.years_min}${facts.years_max ? `-${facts.years_max}` : '+'}y`
    console.log(`${clip(row.title, 38)} ${clip(row.companies?.name, 18)} ${clip(fam, 30)} ${clip(lvl, 18)} ${clip(yrs, 6)} visa:${clip(facts.visa_sponsorship, 7)} ${clip(facts.languages.join(','), 10)} ${facts.confidence}`)
  }

  const r = results
  const n = r.length
  const famAgree = r.filter((x) => x.row.role_family === x.facts.role_family).length
  const wasOther = r.filter((x) => x.row.role_family === 'other')
  const noLevel = r.filter((x) => !x.row.seniority)
  const rejectedVisa = r.filter((x) => x.raw.visaSponsorship !== 'unknown' && x.facts.visa_sponsorship === 'unknown').length
  console.log(`\nok ${n} · failed ${failed}`)
  console.log(`role family: rules agree on ${pct(famAgree, n)} · rules said "other" for ${wasOther.length}, model placed ${pct(wasOther.filter((x) => x.facts.role_family !== 'other').length, wasOther.length)} of those`)
  console.log(`seniority: rules left ${noLevel.length} unset, model filled ${pct(noLevel.filter((x) => x.facts.seniority).length, noLevel.length)} of those · where both set they agree on ${pct(r.filter((x) => x.row.seniority && x.row.seniority === x.facts.seniority).length, r.filter((x) => x.row.seniority && x.facts.seniority).length)}`)
  console.log(`years required stated: ${pct(r.filter((x) => x.facts.years_min !== null).length, n)} · education stated: ${pct(r.filter((x) => x.facts.education).length, n)} · manages people stated: ${pct(r.filter((x) => x.facts.manages_people !== null).length, n)}`)
  console.log(`visa: ${tally(r, (x) => x.facts.visa_sponsorship)} · quote rejected ${rejectedVisa} · clearance: ${tally(r, (x) => x.facts.clearance)}`)
  console.log(`languages named: ${pct(r.filter((x) => x.facts.languages.length).length, n)} · travel: ${tally(r, (x) => x.facts.travel)} · confidence: ${tally(r, (x) => x.facts.confidence)}`)
  console.log(`required skills per job: ${(r.reduce((s, x) => s + x.facts.required_skills.length, 0) / (n || 1)).toFixed(1)} · jobs with none: ${pct(r.filter((x) => !x.facts.required_skills.length).length, n)}`)
  console.log(`tokens in ${usage.input} out ${usage.output} (${n ? Math.round(usage.input / n) : 0} in / ${n ? Math.round(usage.output / n) : 0} out per job) · $${usd(usage).toFixed(4)} now`)
  if (n) console.log(`projected for 40,000 jobs: $${((usd(usage) / n) * 40000).toFixed(0)} standard · $${((usd(usage, true) / n) * 40000).toFixed(0)} Batch API`)
}

if (command === 'companies') await companies()
else if (command === 'jobs') await jobs()
else {
  console.log('usage: npm run facts -- companies [--limit N] [--all] [--redo] [--write] | jobs [--limit N] [--write]')
  process.exit(1)
}
