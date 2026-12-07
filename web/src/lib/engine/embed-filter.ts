import { selectAll } from '@/lib/db/paginate'
import { prepareCandidate, type CandidateContext } from '@/lib/match/context'
import { avoidedIndustries, scopeRegionsFor } from '@/lib/match/score'
import type { ServiceClient } from '@/lib/supabase/service'
import { wantedCountries } from './demand'
import { mapLimit } from './http'

/**
 * Which jobs are worth embedding: those at least one onboarded candidate could be shown.
 *
 * A vector is only ever read by `shortlist_jobs`, which first applies a candidate's hard filters (where they want to work,
 * level, kind of work, employment type, industries they avoid). A job that fails them for every candidate costs money to
 * embed and is never searched. So each candidate becomes one `EmbedFilter` carrying the same limits, and
 * `jobs_needing_embedding` embeds a job only if some filter lets it through. Every limit lets through what the shortlist
 * does (a job with no level, an unclassified family), so nothing someone could see is left out. A filter that is `null`
 * for a limit means that candidate has none.
 *
 * Someone who changes their preferences is caught up the same way new jobs are: the next run finds the older jobs that
 * now pass, newest first.
 */
export interface EmbedFilter {
  /** Where they want to work (their home country if they picked none). */
  countries: string[]
  /** Remote scopes that reach those countries. */
  scopes: string[]
  regions: string[] | null
  workplaces: string[] | null
  seniorities: string[] | null
  families: string[] | null
  employment_types: string[] | null
  exclude_industries: string[] | null
}

const orNull = (list: readonly string[] | null | undefined): string[] | null => (list && list.length ? [...list] : null)

/** One candidate's filter, from the same context matching uses, so the two cannot drift apart. */
export function embedFilterFor(row: { preferences: unknown }, ctx: Pick<CandidateContext, 'prefs' | 'families' | 'seniorities'>): EmbedFilter {
  const countries = wantedCountries(row.preferences)
  return {
    countries,
    scopes: scopeRegionsFor(countries),
    regions: orNull(ctx.prefs.regions),
    workplaces: orNull(ctx.prefs.workplaces),
    seniorities: orNull(ctx.seniorities),
    families: orNull(ctx.families),
    employment_types: orNull(ctx.prefs.employmentTypes),
    exclude_industries: orNull(avoidedIndustries(ctx.prefs.avoid)),
  }
}

export interface FilterableJob {
  countries: readonly string[] | null
  regions: readonly string[] | null
  workplace: string | null
  remote_scope: string | null
  seniority: string | null
  role_family: string | null
  employment_type: string | null
  /** The employer's industry. */
  industry?: string | null
}

/**
 * Whether one filter lets a job through. The SQL in `jobs_needing_embedding` is what runs in production; this is the same
 * rule in TypeScript, so it can be tested and used to measure what the filter saves.
 */
export function jobPassesEmbedFilter(job: FilterableJob, f: EmbedFilter): boolean {
  const workplace = job.workplace ?? 'unknown'
  const remoteReach = workplace === 'remote' && (!job.remote_scope || job.remote_scope === 'global' || f.scopes.includes(job.remote_scope))
  if (!((job.countries ?? []).some((c) => f.countries.includes(c)) || remoteReach)) return false
  if (f.regions && !((job.regions ?? []).some((r) => f.regions!.includes(r)) || job.remote_scope === 'global')) return false
  if (f.workplaces && !(f.workplaces.includes(workplace) || workplace === 'unknown')) return false
  if (f.seniorities && job.seniority && !f.seniorities.includes(job.seniority)) return false
  if (f.families && job.role_family && job.role_family !== 'other' && !f.families.includes(job.role_family)) return false
  if (f.employment_types && job.employment_type) {
    const type = job.employment_type
    if (!f.employment_types.includes(type) && !(type === 'temporary' && f.employment_types.includes('contract'))) return false
  }
  if (f.exclude_industries && job.industry && f.exclude_industries.includes(job.industry)) return false
  return true
}

export const jobPassesAnyEmbedFilter = (job: FilterableJob, filters: readonly EmbedFilter[]) => filters.some((f) => jobPassesEmbedFilter(job, f))

/**
 * A filter per onboarded candidate, identical ones merged. Null when the candidates cannot be read, so the caller embeds
 * nothing rather than everything. A candidate who cannot be prepared (no profile yet) cannot be matched either, so has none.
 */
export async function loadEmbedFilters(db: ServiceClient): Promise<EmbedFilter[] | null> {
  try {
    const rows = await selectAll<{ parsed_profile: unknown; preferences: unknown }>((from, to) =>
      db.from('candidates').select('parsed_profile, preferences').not('onboarding_completed_at', 'is', null).order('id').range(from, to),
    )
    // `label: false`: only titles the model already read, so this never spends anything.
    const settled = await mapLimit(rows, 4, async (row) => {
      const ctx = await prepareCandidate(db, row, { label: false })
      return ctx ? embedFilterFor(row, ctx) : null
    })
    const unique = new Map<string, EmbedFilter>()
    for (const result of settled) {
      if (result.status !== 'fulfilled' || !result.value) continue
      unique.set(JSON.stringify(result.value), result.value)
    }
    return [...unique.values()]
  } catch {
    return null
  }
}
