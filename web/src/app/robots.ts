import type { MetadataRoute } from 'next'
import { siteUrl } from '@/lib/env'

// Public marketing pages are open to search and AI crawlers; the app, admin and auth areas are not.
const PRIVATE = ['/app/', '/admin/', '/api/', '/auth/', '/login', '/signup', '/forgot-password', '/reset-password']

const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'Applebot-Extended',
]

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: PRIVATE },
      { userAgent: AI_CRAWLERS, allow: '/', disallow: PRIVATE },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
  }
}
