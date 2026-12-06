import type { MetadataRoute } from 'next'
import { authorPath } from '@/lib/blog/author'
import { getAllPosts } from '@/lib/blog/posts'
import { MIN_COMPANY_ROLES, companyPageSlug } from '@/lib/companies/eligibility'
import { selectAll } from '@/lib/db/paginate'
import { siteUrl } from '@/lib/env'
import { getLocationCounts, indexableLocations, indexableRoleLocations } from '@/lib/locations/counts'
import { ROLE_GUIDES } from '@/lib/roles/content'
import { availableRoleSlugs } from '@/lib/insights/evergreen'
import { listPublishedSummaries } from '@/lib/insights/public'
import { insightPath } from '@/lib/insights/seo'
import { createServiceClient } from '@/lib/supabase/service'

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

/** One entry per company that has a page, by the same rule that decides whether the page exists. Empty if the database is unreachable. */
async function companyEntries(base: string): Promise<MetadataRoute.Sitemap> {
  try {
    const db = createServiceClient()
    const rows = await selectAll<{ name: string; domain: string; status: string; active_job_count: number }>(
      (from, to) =>
        db
          .from('companies')
          .select('name, domain, status, active_job_count')
          .eq('status', 'active')
          .gte('active_job_count', MIN_COMPANY_ROLES)
          .order('id')
          .range(from, to),
      50_000,
    )
    const slugs = new Set(rows.flatMap((c) => companyPageSlug(c) ?? []))
    return [...slugs].sort().map((slug) => ({ url: `${base}/companies/${slug}`, changeFrequency: 'daily' as const, priority: 0.5 }))
  } catch {
    return []
  }
}

/** Published insight reports, plus the index and method pages. Empty if the database is unreachable. */
async function insightEntries(base: string): Promise<MetadataRoute.Sitemap> {
  try {
    const reports = await listPublishedSummaries()
    const roles = await availableRoleSlugs(createServiceClient())
    return [
      { url: `${base}/insights`, lastModified: reports[0]?.publishedAt || undefined, changeFrequency: 'weekly' as const, priority: 0.7 },
      { url: `${base}/insights/methodology`, changeFrequency: 'yearly' as const, priority: 0.4 },
      ...roles.map((slug) => ({ url: `${base}/insights/roles/${slug}`, changeFrequency: 'weekly' as const, priority: 0.5 })),
      ...reports.map((r) => ({ url: `${base}${insightPath(r.kind, r.key)}`, lastModified: r.publishedAt || undefined, changeFrequency: 'monthly' as const, priority: 0.6 })),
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
    ...(await insightEntries(base)),
    ...(await locationEntries(base)),
    ...(await companyEntries(base)),
    { url: `${base}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${base}/terms`, changeFrequency: 'yearly', priority: 0.2 },
  ]
}
