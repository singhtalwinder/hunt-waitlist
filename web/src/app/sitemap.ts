import type { MetadataRoute } from 'next'
import { authorPath } from '@/lib/blog/author'
import { getAllPosts } from '@/lib/blog/posts'
import { siteUrl } from '@/lib/env'
import { getLocationCounts, indexableLocations, indexableRoleLocations } from '@/lib/locations/counts'
import { ROLE_GUIDES } from '@/lib/roles/content'

// Location pages come and go with the number of open roles, so the sitemap follows the same live counts.
export const revalidate = 21600

/** Location pages that currently have enough open roles to exist. Empty if the database is unreachable. */
async function locationEntries(base: string): Promise<MetadataRoute.Sitemap> {
  try {
    const counts = await getLocationCounts()
    return [
      ...indexableLocations(counts).map((l) => ({ url: `${base}/jobs/in/${l.location.slug}`, changeFrequency: 'daily' as const, priority: 0.6 })),
      ...indexableRoleLocations(counts).map((r) => ({ url: `${base}/jobs/${r.role}/${r.location}`, changeFrequency: 'daily' as const, priority: 0.5 })),
    ]
  } catch {
    return []
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl()
  const posts = getAllPosts()
  const latest = posts.reduce((max, p) => (p.updated > max ? p.updated : max), '2000-01-01')

  return [
    { url: base, changeFrequency: 'monthly', priority: 1 },
    { url: `${base}/blog`, lastModified: latest, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${base}/jobs`, changeFrequency: 'daily', priority: 0.8 },
    ...ROLE_GUIDES.map((g) => ({
      url: `${base}/jobs/${g.slug}`,
      changeFrequency: 'daily' as const,
      priority: 0.7,
    })),
    { url: `${base}${authorPath}`, lastModified: latest, changeFrequency: 'monthly', priority: 0.4 },
    ...posts.map((p) => ({
      url: `${base}/blog/${p.slug}`,
      lastModified: p.updated,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
    ...(await locationEntries(base)),
    { url: `${base}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${base}/terms`, changeFrequency: 'yearly', priority: 0.2 },
  ]
}
