import 'server-only'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'
import { selectAll } from '@/lib/db/paginate'
import { createServiceClient } from '@/lib/supabase/service'
import { ROLE_GUIDES } from '@/lib/roles/content'
import { LOCATIONS, slugFor, type Location } from './index'

/**
 * A page only exists when it has real data behind it. Thin, near-identical pages are what get programmatic
 * pages demoted, so below these counts the URL is a 404 and stays out of the sitemap.
 */
export const MIN_ROLE_IN_LOCATION = 20
export const MIN_LOCATION = 25

export interface LocationCounts {
  /** Open roles per role family per location slug. */
  byFamily: Map<string, Map<string, number>>
  /** Open roles per location slug, all roles. */
  total: Map<string, number>
}

interface CountRow {
  role_family: string
  kind: string
  value: string
  n: number
}

/**
 * The raw counts, shared across renders and server instances for an hour. Without this every page would run
 * the query itself, so a crawler visiting a few hundred location pages would hammer the database. A failed
 * run is not cached, and throws, so a page being revalidated keeps its last good version instead of
 * turning into a cached 404.
 */
const fetchCountRows = unstable_cache(
  async (): Promise<CountRow[]> => {
    const db = createServiceClient()
    const rows = await selectAll<CountRow>((from, to) => db.rpc('job_location_counts').range(from, to), 20_000)
    // An empty cache is a miss, not "no jobs". Caching it would 404 every location page for an hour.
    if (!rows.length) throw new Error('job location counts empty')
    return rows
  },
  ['job-location-counts'],
  { revalidate: 3600 },
)

/** Counts for every role family in every location. */
export const getLocationCounts = cache(async (): Promise<LocationCounts> => {
  const rows = await fetchCountRows()

  const byFamily = new Map<string, Map<string, number>>()
  const total = new Map<string, number>()
  for (const r of rows) {
    const slug = slugFor(r.kind, r.value)
    if (!slug) continue
    const family = byFamily.get(r.role_family) ?? new Map<string, number>()
    family.set(slug, (family.get(slug) ?? 0) + Number(r.n))
    byFamily.set(r.role_family, family)
    total.set(slug, (total.get(slug) ?? 0) + Number(r.n))
  }
  return { byFamily, total }
})

export const roleCount = (counts: LocationCounts, family: string, slug: string) => counts.byFamily.get(family)?.get(slug) ?? 0

/** Locations big enough for their own page, biggest first. */
export function indexableLocations(counts: LocationCounts): { location: Location; count: number }[] {
  return LOCATIONS.map((location) => ({ location, count: counts.total.get(location.slug) ?? 0 }))
    .filter((l) => l.count >= MIN_LOCATION)
    .sort((a, b) => b.count - a.count)
}

/** Every role-in-location page that has enough data, biggest first. */
export function indexableRoleLocations(counts: LocationCounts): { role: string; location: string; count: number }[] {
  const out: { role: string; location: string; count: number }[] = []
  for (const guide of ROLE_GUIDES) {
    for (const [slug, count] of counts.byFamily.get(guide.family) ?? []) {
      if (count >= MIN_ROLE_IN_LOCATION) out.push({ role: guide.slug, location: slug, count })
    }
  }
  return out.sort((a, b) => b.count - a.count)
}
