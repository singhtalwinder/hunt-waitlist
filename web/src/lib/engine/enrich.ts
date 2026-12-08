import { chunk, selectIn } from '@/lib/db/paginate'
import type { CompanySource, Update } from '@/lib/db/types'
import { citiesFromLocation } from '@/lib/locations/cities'
import { jobPlaces } from '@/lib/match/place'
import { jobPlacesEnabled } from '@/lib/match/places-flag'
import type { ServiceClient } from '@/lib/supabase/service'
import { extractSalary, extractSkills } from './classify'
import { embeddingText, embeddingTextHash } from './embedding-text'
import { profileFromTitle, storedFamily } from './title-profile'
import { describeJob, DETAIL_DESCRIPTION_METHODS, listingOmitsDescription } from './extract'
import { mapLimit } from './http'
import { companyCountry, companyMarketRegion, isPlaceholderLocation, parseLocation } from './location'
import { normalizeEmploymentType } from './normalize'
import { recipeFromSource } from './scrape'
import { htmlToText } from './text'
import type { Workplace } from './types'

const DESCRIBE_PER_RUN = 400
const DESCRIBE_CONCURRENCY = 6
const JOB_ENRICH_COLUMNS =
  'id, company_id, url, external_id, title, description, location_raw, countries, workplace, employment_type, salary_min, salary_max, salary_currency, enriched_at, embedding_hash'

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
  enriched_at?: string | null
  /** Hash of the text the stored vector was built from; null when there is no vector or it predates the hash. */
  embedding_hash?: string | null
  skills?: string[]
}

type DescribeAttempt = 'unattempted' | 'failed' | 'ok'

function uniqueById<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>()
  return rows.filter((row) => {
    if (seen.has(row.id)) return false
    seen.add(row.id)
    return true
  })
}

/**
 * Split the per-run describe budget between new jobs (so they aren't marked enriched without a JD)
 * and already-enriched jobs that never got one (backfill). Leftover slots go to whichever side still has work.
 */
export function pickJobsToDescribe<T extends { id: string; description: string | null }>(unenriched: T[], backfill: T[], limit: number): T[] {
  const seen = new Set<string>()
  const take = (list: T[], n: number) => {
    const out: T[] = []
    for (const job of list) {
      if (out.length >= n) break
      if (job.description || seen.has(job.id)) continue
      seen.add(job.id)
      out.push(job)
    }
    return out
  }
  const fromNew = take(unenriched, Math.ceil(limit / 2))
  const fromOld = take(backfill, limit - fromNew.length)
  return [...fromNew, ...fromOld, ...take(unenriched, limit - fromNew.length - fromOld.length)]
}

/** Listing APIs that omit the JD must be fetched (or confirmed empty) before we stamp `enriched_at`. */
export function shouldEnrichJob(job: { description: string | null }, method: string | null | undefined, attempt: DescribeAttempt): boolean {
  if (job.description) return true
  if (!listingOmitsDescription(method)) return true
  return attempt === 'ok'
}

export type CompanyPlace = { region?: string | null; country?: string | null; hq_country?: string | null }

/** Pure: everything we can derive from a job's own fields. */
export function deriveFields(job: JobForEnrich, company: CompanyPlace | string | null = null): Update<'jobs'> {
  const place: CompanyPlace = typeof company === 'string' || company == null ? { region: company } : company
  const homeCountry = job.workplace === 'remote' ? null : companyCountry(place)
  const countryCodes = [
    ...job.countries,
    ...(isPlaceholderLocation(job.location_raw) && homeCountry && !job.countries.length ? [homeCountry] : []),
  ]
  const loc = parseLocation(job.location_raw, { countryCodes, workplace: job.workplace as Workplace })
  let regions = loc.regions
  let inRegion = loc.inRegion
  // No location at all: assume the company's home market rather than dropping the job.
  if (inRegion === null) {
    const home = companyMarketRegion(place)
    regions = home ? [home] : []
    inRegion = !!home
  }
  const salary = job.salary_min || job.salary_max ? null : extractSalary(job.description)
  const title = profileFromTitle(job.title)
  return {
    countries: loc.countries,
    regions,
    workplace: loc.workplace,
    remote_scope: loc.remoteScope,
    in_region: inRegion,
    seniority: title.seniority,
    // Only what the rules are sure of. An unsure title stays 'other' and is labelled by the model (`title_profiles`).
    role_family: storedFamily(title),
    skills: extractSkills(job.title, job.description),
    employment_type: job.employment_type ?? normalizeEmploymentType(job.description?.match(/\b(full[- ]time|part[- ]time|contract|internship|temporary)\b/i)?.[0]),
    ...(salary ? { salary_min: salary.min, salary_max: salary.max, salary_currency: salary.currency } : {}),
    enriched_at: new Date().toISOString(),
    enrich_error: null,
  }
}

export interface EnrichStats {
  enriched: number
  described: number
  embedded: number
  failed: number
  skipped: number
}

type SourceRow = Pick<CompanySource, 'company_id' | 'method' | 'ats_slug' | 'url' | 'config'>

interface DescribeResult {
  described: number
  attempted: Set<string>
  failed: Set<string>
  sourceByCompany: Map<string, SourceRow>
}

/** Fills in descriptions that listing APIs leave out (SmartRecruiters, Workday, scraped pages). */
async function fillDescriptions(db: ServiceClient, jobs: JobForEnrich[], describeIds: Set<string>): Promise<DescribeResult> {
  const missing = jobs.filter((j) => describeIds.has(j.id) && !j.description)
  const companyIds = [...new Set(jobs.map((j) => j.company_id))]
  const sources = await selectIn<SourceRow>(companyIds, (part) =>
    db.from('company_sources').select('company_id, method, ats_slug, url, config').in('company_id', part),
  )
  const sourceByCompany = new Map(sources.map((s) => [s.company_id, s]))
  const result: DescribeResult = { described: 0, attempted: new Set(), failed: new Set(), sourceByCompany }
  if (!missing.length) return result

  await mapLimit(missing, DESCRIBE_CONCURRENCY, async (job) => {
    const source = sourceByCompany.get(job.company_id)
    if (!source) return
    result.attempted.add(job.id)
    let detail: Awaited<ReturnType<typeof describeJob>> = null
    try {
      detail = await describeJob(recipeFromSource(source), { url: job.url, external_id: job.external_id })
    } catch {
      result.failed.add(job.id)
      return
    }
    // A scraped list often has no location; the job page's own data does.
    if (detail?.location && !job.location_raw) job.location_raw = detail.location.slice(0, 500)
    const description = detail?.description ? htmlToText(detail.description) ?? detail.description : null
    if (!description) return
    job.description = description.slice(0, 50_000)
    if (detail?.countryCode && !job.countries.includes(detail.countryCode)) job.countries = [...job.countries, detail.countryCode]
    if (detail?.workplace && detail.workplace !== 'unknown' && job.workplace === 'unknown') job.workplace = detail.workplace
    if (detail?.employmentType && !job.employment_type) job.employment_type = normalizeEmploymentType(detail.employmentType)
    result.described += 1
  })
  return result
}

async function loadUndescribed(db: ServiceClient, limit: number): Promise<JobForEnrich[]> {
  // Join through the company rather than `.in(company_id, thousands of uuids)`: that filter
  // lives in the query string and Warp closes the connection ("Request headers too large").
  const { data, error } = await db
    .from('jobs')
    .select(`${JOB_ENRICH_COLUMNS}, companies!inner(company_sources!inner(method))`)
    .eq('status', 'active')
    .is('description', null)
    .in('companies.company_sources.method', [...DETAIL_DESCRIPTION_METHODS])
    .order('first_seen_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return ((data ?? []) as Array<JobForEnrich & { companies?: unknown }>).map((row) => {
    delete row.companies
    return row
  })
}

/** Replaces the cities a job is listed under (see `job_cities`). Not on `jobs` itself: that table's vector index makes row updates slow. */
export async function saveCities(db: ServiceClient, jobId: string, cities: string[]): Promise<void> {
  const { error: deleteError } = await db.from('job_cities').delete().eq('job_id', jobId)
  if (deleteError) throw deleteError
  if (!cities.length) return
  const { error } = await db.from('job_cities').insert(cities.map((city) => ({ job_id: jobId, city })))
  if (error) throw error
}

/**
 * Replaces the places (states, regions) a job names (see `job_places`), read by the shortlist for on-site and hybrid jobs.
 * A side table for the same reason as `job_cities`. Off until JOB_PLACES=1.
 */
export async function saveJobPlaces(db: ServiceClient, jobId: string, places: string[]): Promise<void> {
  if (!jobPlacesEnabled()) return
  const { error: deleteError } = await db.from('job_places').delete().eq('job_id', jobId)
  if (deleteError) throw deleteError
  if (!places.length) return
  const { error } = await db.from('job_places').insert(places.map((place) => ({ job_id: jobId, place })))
  if (error) throw error
}

/**
 * Enriches the oldest unenriched jobs: descriptions, location/region, seniority, skills, salary. With `ids` it enriches
 * exactly those jobs (the ones still unenriched) instead, which is how an admin pushes jobs to the front of the queue.
 */
export async function enrichPending(
  db: ServiceClient,
  limit = 1000,
  options: {
    ids?: readonly string[]
    /** Epoch ms after which no new job is started; the ones in flight finish and the rest wait for the next run. */
    deadline?: number
  } = {},
): Promise<EnrichStats> {
  const stats: EnrichStats = { enriched: 0, described: 0, embedded: 0, failed: 0, skipped: 0 }
  let unenriched: JobForEnrich[]
  if (options.ids) {
    unenriched = await selectIn<JobForEnrich>(options.ids, (part) =>
      db.from('jobs').select(JOB_ENRICH_COLUMNS).in('id', part).is('enriched_at', null).neq('status', 'closed'),
    )
  } else {
    const { data, error } = await db
      .from('jobs')
      .select(JOB_ENRICH_COLUMNS)
      .is('enriched_at', null)
      .neq('status', 'closed')
      .order('first_seen_at', { ascending: true })
      .limit(limit)
    if (error) throw error
    unenriched = (data ?? []) as JobForEnrich[]
  }
  const backfill = options.ids ? [] : await loadUndescribed(db, DESCRIBE_PER_RUN)
  const toDescribe = pickJobsToDescribe(unenriched, backfill, DESCRIBE_PER_RUN)
  const jobs = uniqueById([...toDescribe, ...unenriched])
  if (!jobs.length) return stats

  const describe = await fillDescriptions(db, jobs, new Set(toDescribe.map((j) => j.id)))
  stats.described = describe.described

  const companyIds = [...new Set(jobs.map((j) => j.company_id))]
  const companies = await selectIn<{ id: string; name: string; region: string | null; country: string | null; hq_country: string | null }>(
    companyIds,
    (part) => db.from('companies').select('id, name, region, country, hq_country').in('id', part),
  )
  const placeByCompany = new Map(companies.map((c) => [c.id, { region: c.region, country: c.country, hq_country: c.hq_country }]))
  const nameByCompany = new Map(companies.map((c) => [c.id, c.name]))
  const touched: string[] = []

  await mapLimit(jobs, 10, async (job) => {
    if (options.deadline && Date.now() > options.deadline) return
    const method = describe.sourceByCompany.get(job.company_id)?.method
    const attempt: DescribeAttempt = describe.failed.has(job.id) ? 'failed' : describe.attempted.has(job.id) ? 'ok' : 'unattempted'
    const gotDescription = describe.attempted.has(job.id) && !!job.description
    // Already-enriched backfill rows only need a write when we actually fetched the listing.
    if (job.enriched_at && !gotDescription) return
    if (!shouldEnrichJob(job, method, attempt)) {
      stats.skipped += 1
      return
    }
    try {
      const fields = deriveFields(job, placeByCompany.get(job.company_id) ?? null)
      // A re-enriched posting keeps its vector when the text the vector comes from is the same (a changed salary or
      // department does not change it); otherwise the vector is stale and is cleared so the posting is embedded again.
      const text = embeddingText(
        { title: job.title, description: job.description, location_raw: job.location_raw, skills: fields.skills, seniority: fields.seniority, role_family: fields.role_family },
        nameByCompany.get(job.company_id) ?? '',
      )
      const sameText = !!job.embedding_hash && job.embedding_hash === embeddingTextHash(text)
      const { error: updateError } = await db
        .from('jobs')
        .update({
          ...fields,
          description: job.description,
          location_raw: job.location_raw,
          countries: fields.countries,
          ...(sameText ? {} : { embedding: null, embedding_hash: null }),
        })
        .eq('id', job.id)
      if (updateError) throw updateError
      await saveCities(db, job.id, citiesFromLocation(job.location_raw, fields.countries ?? []))
      await saveJobPlaces(db, job.id, jobPlaces(job.location_raw, fields.countries ?? []))
      touched.push(job.id)
      stats.enriched += 1
    } catch (err) {
      stats.failed += 1
      await db.from('jobs').update({ enrich_error: String((err as Error).message ?? err).slice(0, 500), enriched_at: new Date().toISOString() }).eq('id', job.id)
    }
  })
  // A posting still waiting in an embedding batch was sent with its old text. Dropping the claim makes the batch's vector
  // for it be thrown away, and the posting is sent again with the new text if it needs a vector.
  for (const part of chunk(touched, 100)) await db.from('job_embedding_claims').delete().in('job_id', part)
  return stats
}
