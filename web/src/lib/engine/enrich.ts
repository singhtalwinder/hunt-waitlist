import { aiConfigured, embedTexts, toPgVector } from '@/lib/ai/models'
import { chunk } from '@/lib/db/paginate'
import type { Update } from '@/lib/db/types'
import { citiesFromLocation } from '@/lib/locations/cities'
import type { ServiceClient } from '@/lib/supabase/service'
import { extractSalary, extractSkills, roleFamilyFromTitle, seniorityFromTitle } from './classify'
import { describeJob } from './extract'
import { mapLimit } from './http'
import { parseLocation, type MarketRegion } from './location'
import { normalizeEmploymentType } from './normalize'
import { recipeFromSource } from './scrape'
import { htmlToText } from './text'
import type { Workplace } from './types'

const DESCRIBE_PER_RUN = 150
const EMBED_BATCH = 100

interface JobForEnrich {
  id: string
  company_id: string
  url: string
  external_id: string | null
  title: string
  description: string | null
  location_raw: string | null
  countries: string[]
  workplace: string
  employment_type: string | null
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
}

/** Pure: everything we can derive from a job's own fields. */
export function deriveFields(job: JobForEnrich, companyRegion: string | null): Update<'jobs'> {
  const loc = parseLocation(job.location_raw, { countryCodes: job.countries, workplace: job.workplace as Workplace })
  let regions = loc.regions
  let inRegion = loc.inRegion
  // No location at all: assume the company's home market rather than dropping the job.
  if (inRegion === null) {
    const home = companyRegion && ['us', 'uk', 'eu', 'other'].includes(companyRegion) ? (companyRegion as MarketRegion) : null
    regions = home ? [home] : []
    inRegion = !!home
  }
  const salary = job.salary_min || job.salary_max ? null : extractSalary(job.description)
  return {
    countries: loc.countries,
    regions,
    workplace: loc.workplace,
    remote_scope: loc.remoteScope,
    in_region: inRegion,
    seniority: seniorityFromTitle(job.title),
    role_family: roleFamilyFromTitle(job.title),
    skills: extractSkills(job.title, job.description),
    employment_type: job.employment_type ?? normalizeEmploymentType(job.description?.match(/\b(full[- ]time|part[- ]time|contract|internship|temporary)\b/i)?.[0]),
    ...(salary ? { salary_min: salary.min, salary_max: salary.max, salary_currency: salary.currency } : {}),
    enriched_at: new Date().toISOString(),
    enrich_error: null,
  }
}

export function embeddingText(job: { title: string; description: string | null; location_raw: string | null; skills?: string[]; seniority?: string | null; role_family?: string | null }, companyName: string): string {
  return [
    `${job.title} at ${companyName}`,
    job.seniority && `Seniority: ${job.seniority}`,
    job.role_family && `Field: ${job.role_family.replace('_', ' ')}`,
    job.location_raw && `Location: ${job.location_raw}`,
    job.skills?.length && `Skills: ${job.skills.join(', ')}`,
    (job.description ?? '').slice(0, 3000),
  ]
    .filter(Boolean)
    .join('\n')
}

export interface EnrichStats {
  enriched: number
  described: number
  embedded: number
  failed: number
}

/** Fills in descriptions that listing APIs leave out (SmartRecruiters, Workday, scraped pages). */
async function fillDescriptions(db: ServiceClient, jobs: JobForEnrich[]): Promise<number> {
  const missing = jobs.filter((j) => !j.description).slice(0, DESCRIBE_PER_RUN)
  if (!missing.length) return 0
  const companyIds = [...new Set(missing.map((j) => j.company_id))]
  const { data: sources } = await db.from('company_sources').select('company_id, method, ats_slug, url, config').in('company_id', companyIds)
  const sourceByCompany = new Map((sources ?? []).map((s) => [s.company_id, s]))

  let described = 0
  await mapLimit(missing, 4, async (job) => {
    const source = sourceByCompany.get(job.company_id)
    if (!source) return
    const detail = await describeJob(recipeFromSource(source), { url: job.url, external_id: job.external_id }).catch(() => null)
    // A scraped list often has no location; the job page's own data does.
    if (detail?.location && !job.location_raw) job.location_raw = detail.location.slice(0, 500)
    const description = detail?.description ? htmlToText(detail.description) ?? detail.description : null
    if (!description) return
    job.description = description.slice(0, 50_000)
    if (detail?.countryCode && !job.countries.includes(detail.countryCode)) job.countries = [...job.countries, detail.countryCode]
    if (detail?.workplace && detail.workplace !== 'unknown' && job.workplace === 'unknown') job.workplace = detail.workplace
    if (detail?.employmentType && !job.employment_type) job.employment_type = normalizeEmploymentType(detail.employmentType)
    described += 1
  })
  return described
}

/** Replaces the cities a job is listed under (see `job_cities`). Not on `jobs` itself: that table's vector index makes row updates slow. */
export async function saveCities(db: ServiceClient, jobId: string, cities: string[]): Promise<void> {
  const { error: deleteError } = await db.from('job_cities').delete().eq('job_id', jobId)
  if (deleteError) throw deleteError
  if (!cities.length) return
  const { error } = await db.from('job_cities').insert(cities.map((city) => ({ job_id: jobId, city })))
  if (error) throw error
}

/** Enriches the oldest unenriched jobs: descriptions, location/region, seniority, skills, salary. */
export async function enrichPending(db: ServiceClient, limit = 1000): Promise<EnrichStats> {
  const stats: EnrichStats = { enriched: 0, described: 0, embedded: 0, failed: 0 }
  const { data, error } = await db
    .from('jobs')
    .select('id, company_id, url, external_id, title, description, location_raw, countries, workplace, employment_type, salary_min, salary_max, salary_currency')
    .is('enriched_at', null)
    .neq('status', 'closed')
    .order('first_seen_at', { ascending: true })
    .limit(limit)
  if (error) throw error
  const jobs = (data ?? []) as JobForEnrich[]
  if (!jobs.length) return stats

  stats.described = await fillDescriptions(db, jobs)

  const companyIds = [...new Set(jobs.map((j) => j.company_id))]
  const { data: companies } = await db.from('companies').select('id, region').in('id', companyIds)
  const regionByCompany = new Map((companies ?? []).map((c) => [c.id, c.region]))

  await mapLimit(jobs, 10, async (job) => {
    try {
      const fields = deriveFields(job, regionByCompany.get(job.company_id) ?? null)
      const { error: updateError } = await db
        .from('jobs')
        .update({
          ...fields,
          description: job.description,
          location_raw: job.location_raw,
          countries: fields.countries,
          // Clear any stale vector: the text it was built from may have changed.
          embedding: null,
        })
        .eq('id', job.id)
      if (updateError) throw updateError
      await saveCities(db, job.id, citiesFromLocation(job.location_raw, fields.countries ?? []))
      stats.enriched += 1
    } catch (err) {
      stats.failed += 1
      await db.from('jobs').update({ enrich_error: String((err as Error).message ?? err).slice(0, 500), enriched_at: new Date().toISOString() }).eq('id', job.id)
    }
  })
  return stats
}

type JobToEmbed = { id: string; title: string; description: string | null; location_raw: string | null; skills: string[]; seniority: string | null; role_family: string | null; companies: unknown }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Embeds one batch. Transient failures (rate limits, timeouts) retry with backoff; a batch that keeps
 * failing is split so a single bad row can't block the others, and a row that still fails is skipped.
 */
async function embedBatch(db: ServiceClient, batch: JobToEmbed[], onError?: (message: string) => void): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const vectors = await embedTexts(batch.map((j) => embeddingText(j, (j.companies as { name: string } | null)?.name ?? '')))
      let embedded = 0
      await mapLimit(batch, 10, async (job, i) => {
        const { error } = await db.from('jobs').update({ embedding: toPgVector(vectors[i]) }).eq('id', job.id)
        if (!error) embedded += 1
      })
      return embedded
    } catch (err) {
      if (attempt < 2) await sleep(2000 * 3 ** attempt)
      else onError?.(`embed batch of ${batch.length} failed: ${String((err as Error).message ?? err).slice(0, 200)}`)
    }
  }
  if (batch.length === 1) return 0
  const mid = Math.ceil(batch.length / 2)
  return (await embedBatch(db, batch.slice(0, mid), onError)) + (await embedBatch(db, batch.slice(mid), onError))
}

/** Embeds enriched, matchable jobs that don't have a vector yet. Never throws on a provider failure. */
export async function embedPending(db: ServiceClient, limit = 1000, options: { concurrency?: number; onError?: (message: string) => void } = {}): Promise<number> {
  if (!aiConfigured()) return 0
  const { data, error } = await db
    .from('jobs')
    .select('id, title, description, location_raw, skills, seniority, role_family, companies(name)')
    .eq('status', 'active')
    .eq('in_region', true)
    .not('enriched_at', 'is', null)
    .is('embedding', null)
    .order('first_seen_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  const results = await mapLimit(chunk((data ?? []) as JobToEmbed[], EMBED_BATCH), options.concurrency ?? 3, (batch) => embedBatch(db, batch, options.onError))
  return results.reduce((sum, r) => sum + (r.status === 'fulfilled' ? r.value : 0), 0)
}
