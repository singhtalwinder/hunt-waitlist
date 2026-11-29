import { siteUrl } from '@/lib/env'

export const AUTHOR = {
  name: 'Talwinder Singh',
  slug: 'talwinder-singh',
  handle: '@talwinderbuilds',
  xUrl: 'https://x.com/talwinderbuilds',
  role: 'Founder of Hunt',
  bio: 'Talwinder builds Hunt, which matches tech job seekers to jobs they actually fit, straight from company career pages. He writes about how hiring really works and how to get hired faster.',
}

export const authorPath = `/blog/author/${AUTHOR.slug}`
export const authorUrl = () => `${siteUrl()}${authorPath}`

export function authorJsonLd() {
  return {
    '@type': 'Person',
    '@id': `${authorUrl()}#person`,
    name: AUTHOR.name,
    url: authorUrl(),
    jobTitle: AUTHOR.role,
    sameAs: [AUTHOR.xUrl],
    worksFor: { '@id': `${siteUrl()}/#organization` },
  }
}
