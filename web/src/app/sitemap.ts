import type { MetadataRoute } from 'next'
import { getAllPosts } from '@/lib/blog/posts'
import { siteUrl } from '@/lib/env'

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl()
  const posts = getAllPosts()
  const latest = posts.reduce((max, p) => (p.updated > max ? p.updated : max), '2000-01-01')

  return [
    { url: base, changeFrequency: 'monthly', priority: 1 },
    { url: `${base}/blog`, lastModified: latest, changeFrequency: 'weekly', priority: 0.8 },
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
