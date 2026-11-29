import { siteUrl } from '@/lib/env'
import { authorJsonLd, authorUrl } from './author'
import type { Post } from './post'

export const BLOG_NAME = 'The Hunt Blog'
export const BLOG_TAGLINE = 'Plain-English guides on ATS myths, what recruiters want, and finding jobs you actually fit.'

export const postPath = (slug: string) => `/blog/${slug}`
export const postUrl = (slug: string) => `${siteUrl()}${postPath(slug)}`
export const ogImagePath = (slug: string) => `/og/blog/${slug}`

/** Signup link with attribution so we can see which posts bring in users. */
export function ctaHref(campaign: string, placement: string, source = 'blog'): string {
  const params = new URLSearchParams({
    utm_source: source,
    utm_medium: placement,
    utm_campaign: campaign,
  })
  return `/signup?${params.toString()}`
}

const publisher = () => ({
  '@type': 'Organization',
  '@id': `${siteUrl()}/#organization`,
  name: 'Hunt',
  url: siteUrl(),
  logo: { '@type': 'ImageObject', url: `${siteUrl()}/paper.png` },
})

export function blogIndexJsonLd(posts: Post[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    '@id': `${siteUrl()}/blog#blog`,
    name: BLOG_NAME,
    description: BLOG_TAGLINE,
    url: `${siteUrl()}/blog`,
    publisher: publisher(),
    blogPost: posts.map((p) => ({
      '@type': 'BlogPosting',
      headline: p.title,
      url: postUrl(p.slug),
      datePublished: p.date,
    })),
  }
}

export function postJsonLd(post: Post) {
  const url = postUrl(post.slug)
  const graph: Record<string, unknown>[] = [
    authorJsonLd(),
    {
      '@type': 'BlogPosting',
      '@id': `${url}#article`,
      headline: post.title,
      description: post.description,
      abstract: post.tldr,
      url,
      mainEntityOfPage: { '@type': 'WebPage', '@id': url },
      image: [
        `${siteUrl()}${ogImagePath(post.slug)}`,
        ...post.blocks.flatMap((b) => (b.type === 'image' ? [`${siteUrl()}${b.src}`] : [])),
      ],
      datePublished: post.date,
      dateModified: post.updated,
      author: { '@id': `${authorUrl()}#person` },
      publisher: publisher(),
      articleSection: post.category,
      keywords: post.keywords.length ? post.keywords.join(', ') : post.tags.join(', '),
      wordCount: post.wordCount,
      inLanguage: 'en',
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Hunt', item: siteUrl() },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: `${siteUrl()}/blog` },
        { '@type': 'ListItem', position: 3, name: post.title, item: url },
      ],
    },
  ]

  if (post.faq.length) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: post.faq.map((f) => ({
        '@type': 'Question',
        name: f.question,
        acceptedAnswer: { '@type': 'Answer', text: f.answer },
      })),
    })
  }

  return { '@context': 'https://schema.org', '@graph': graph }
}

/** JSON-LD safe for inlining in a <script> tag. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

export function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}
