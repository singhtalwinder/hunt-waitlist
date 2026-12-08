import 'server-only'
import type { Metadata } from 'next'
import { cache } from 'react'
import { getRoleGuide, type RoleGuide } from '@/lib/roles/content'
import { computeStats, statsFromCount, type RoleStats } from '@/lib/roles/stats'
import {
  MIN_LOCATION,
  MIN_ROLE_IN_LOCATION,
  getLocationCounts,
  roleCount,
  type LocationCounts,
} from './counts'
import { getLocation, roundedCount, type Location } from './index'
import { headingFor, nounFor } from './copy'

export interface LocationPageData {
  guide: RoleGuide | null
  location: Location
  stats: RoleStats
  counts: LocationCounts
}

/**
 * Everything a location page needs, or null when the page shouldn't exist: unknown role or place, or too
 * few open roles to be worth a page of its own. Throws when the database is unreachable, so an
 * already-published page keeps being served from cache instead of being replaced by a 404.
 */
export const getLocationPageData = cache(async (roleSlug: string | null, locationSlug: string): Promise<LocationPageData | null> => {
  const location = getLocation(locationSlug)
  if (!location) return null
  const guide = roleSlug ? (getRoleGuide(roleSlug) ?? null) : null
  if (roleSlug && !guide) return null

  const counts = await getLocationCounts()
  const available = guide ? roleCount(counts, guide.family, location.slug) : (counts.total.get(location.slug) ?? 0)
  if (available < (guide ? MIN_ROLE_IN_LOCATION : MIN_LOCATION)) return null

  let stats: RoleStats | null = null
  try {
    stats = await computeStats(guide?.family ?? null, location)
  } catch (e) {
    console.error('computeStats failed', e)
  }
  return { guide, location, stats: stats ?? statsFromCount(available), counts }
})

/** Title and description carry rounded counts ("160+"), which stay true between crawls. */
function seoFor(d: LocationPageData) {
  const { guide, location: loc, stats } = d
  const heading = headingFor(guide, loc)
  const noun = nounFor(guide, loc)
  const title = `${heading} (${roundedCount(stats.openRoles)} open) | Hunt`
  const description = `Browse ${roundedCount(stats.openRoles)} open ${noun} at ${roundedCount(stats.companies)} companies, found on company career pages and updated daily. See who's hiring${
    stats.salary ? ', typical pay' : ''
  } and get matched on real fit.`
  const path = guide ? `/jobs/${guide.slug}/${loc.slug}` : `/jobs/in/${loc.slug}`
  return { heading, title, description, path }
}

export const locationDescription = (d: LocationPageData) => seoFor(d).description

export function locationMetadata(d: LocationPageData): Metadata {
  const { heading, title, description, path } = seoFor(d)
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      url: path,
      siteName: 'Hunt',
      type: 'website',
      images: [{ url: '/og-image.png?v=2', width: 1220, height: 695, alt: heading }],
    },
    twitter: { card: 'summary_large_image', title, description, images: ['/og-image.png?v=2'] },
  }
}
