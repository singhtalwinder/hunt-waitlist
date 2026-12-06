import { siteUrl } from '@/lib/env'
import { kindTitle } from './compose'
import type { InsightKind } from './periods'
import type { ReportRow } from './report-types'

export const INSIGHTS_NAME = 'Hunt Hiring Insights'
export const INSIGHTS_TAGLINE =
  'What Hunt sees in US hiring and what it suggests: new roles, pay, remote work, skills and who is hiring, counted from the career pages of the employers Hunt tracks.'

export const PUBLIC_KINDS: InsightKind[] = ['weekly', 'monthly', 'quarterly', 'yearly']

export const KIND_PLURAL: Record<InsightKind, string> = {
  daily: 'Daily posts',
  weekly: 'Weekly reports',
  monthly: 'Monthly reports',
  quarterly: 'Quarterly reports',
  yearly: 'Yearly reports',
}

export const insightPath = (kind: InsightKind, key: string) => `/insights/${kind}/${key}`
export const insightUrl = (kind: InsightKind, key: string) => `${siteUrl()}${insightPath(kind, key)}`
/** Card image for a report; `?v=og` is the 1200 x 630 link-preview size. */
export const cardImagePath = (kind: InsightKind, key: string, card: string, variant: 'x' | 'og' = 'x') =>
  `/og/insights/${kind}/${key}/${card}${variant === 'og' ? '?v=og' : ''}`

/** The page title and meta description for a report. */
export function reportMeta(row: ReportRow): { title: string; description: string } {
  const p = row.payload
  const title = `${kindTitle(row.kind, p.coverage.country)}: ${p.label}`
  const description = p.tldr.length > 160 ? `${p.tldr.slice(0, 157).trimEnd()}…` : p.tldr
  return { title, description }
}

const publisher = () => ({
  '@type': 'Organization',
  '@id': `${siteUrl()}/#organization`,
  name: 'Hunt',
  url: siteUrl(),
  logo: { '@type': 'ImageObject', url: `${siteUrl()}/paper.png` },
})

const COUNTRY_NAME: Record<string, string> = { US: 'United States' }

/** Article for every report, plus a Dataset when the report ships downloadable tables. */
export function reportJsonLd(row: ReportRow) {
  const p = row.payload
  const url = insightUrl(row.kind, row.period_key)
  const { title, description } = reportMeta(row)
  const covered = p.coverage.country ? (COUNTRY_NAME[p.coverage.country] ?? p.coverage.country) : null
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'Article',
      '@id': `${url}#article`,
      headline: title,
      description,
      abstract: p.tldr,
      url,
      mainEntityOfPage: { '@type': 'WebPage', '@id': url },
      image: p.cards.slice(0, 1).map((c) => `${siteUrl()}${cardImagePath(row.kind, row.period_key, c.id, 'og')}`),
      datePublished: row.published_at ?? p.generatedAt,
      dateModified: row.updated_at,
      author: { '@id': `${siteUrl()}/#organization` },
      publisher: publisher(),
      articleSection: 'Hiring data',
      inLanguage: 'en',
      about: 'Job postings',
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Hunt', item: siteUrl() },
        { '@type': 'ListItem', position: 2, name: 'Insights', item: `${siteUrl()}/insights` },
        { '@type': 'ListItem', position: 3, name: title, item: url },
      ],
    },
  ]
  if (p.dataset?.length) {
    graph.push({
      '@type': 'Dataset',
      '@id': `${url}#dataset`,
      name: `${title}: data`,
      description: `Counts of new job postings by role family, industry, seniority, skill, job title and employer, with stated pay, for ${p.label}${covered ? ` (${covered})` : ''}.`,
      url,
      creator: publisher(),
      isAccessibleForFree: true,
      temporalCoverage: `${p.from.slice(0, 10)}/${new Date(new Date(p.to).getTime() - 864e5).toISOString().slice(0, 10)}`,
      ...(covered ? { spatialCoverage: covered } : {}),
      distribution: [
        { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${url}/dataset?format=json` },
        ...p.dataset.map((t) => ({ '@type': 'DataDownload', encodingFormat: 'text/csv', name: t.name, contentUrl: `${url}/dataset?format=csv&table=${t.name}` })),
      ],
    })
  }
  return { '@context': 'https://schema.org', '@graph': graph }
}

export function ctaHref(kind: InsightKind, placement: string): string {
  return `/signup?${new URLSearchParams({ utm_source: 'insights', utm_medium: placement, utm_campaign: kind }).toString()}`
}
