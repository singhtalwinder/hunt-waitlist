import type { MetadataRoute } from 'next'
import { authorPath } from '@/lib/blog/author'
import { getAllPosts } from '@/lib/blog/posts'
import { siteUrl } from '@/lib/env'
import { ROLE_GUIDES } from '@/lib/roles/content'

export default function sitemap(): MetadataRoute.Sitemap {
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
    { url: `${base}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${base}/terms`, changeFrequency: 'yearly', priority: 0.2 },
  ]
}
