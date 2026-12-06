/* eslint-disable @next/next/no-img-element -- server-rendered PNG cards */
import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { serializeJsonLd } from '@/lib/blog/seo'
import { siteUrl } from '@/lib/env'
import { int } from '@/lib/insights/format'
import { listPublishedSummaries, type ReportSummary } from '@/lib/insights/public'
import { cardImagePath, insightPath, INSIGHTS_NAME, INSIGHTS_TAGLINE, KIND_PLURAL, PUBLIC_KINDS } from '@/lib/insights/seo'
import type { InsightKind } from '@/lib/insights/periods'

export const revalidate = 3600

const TITLE = 'Hiring insights: what Hunt sees in US hiring | Hunt'
const DESCRIPTION = INSIGHTS_TAGLINE

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/insights', types: { 'application/rss+xml': [{ url: '/insights/feed.xml', title: INSIGHTS_NAME }] } },
  openGraph: { title: TITLE, description: DESCRIPTION, url: '/insights', siteName: 'Hunt', type: 'website', images: [{ url: '/og-image.png?v=2', width: 1220, height: 695, alt: INSIGHTS_NAME }] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/og-image.png?v=2'] },
}

function ReportLink({ r }: { r: ReportSummary }) {
  return (
    <Link
      href={insightPath(r.kind, r.key)}
      className="group flex flex-col rounded-2xl border border-gray-200 bg-white p-6 transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-lg hover:shadow-orange-100"
    >
      <h3 className="font-hunt mb-2 text-lg font-bold leading-snug text-black">{r.title}</h3>
      <p className="mb-4 line-clamp-3 flex-1 leading-relaxed text-gray-600">{r.tldr}</p>
      <p className="text-sm text-gray-500">{int(r.roles)} new roles</p>
    </Link>
  )
}

export default async function InsightsIndex() {
  const all = await listPublishedSummaries().catch(() => [] as ReportSummary[])
  const latest = all.find((r) => r.kind === 'weekly') ?? all[0]
  const byKind = (k: InsightKind) => all.filter((r) => r.kind === k && r !== latest)
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: INSIGHTS_NAME,
    description: DESCRIPTION,
    url: `${siteUrl()}/insights`,
    hasPart: all.map((r) => ({ '@type': 'Article', headline: r.title, url: `${siteUrl()}${insightPath(r.kind, r.key)}` })),
  }

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <section className="bg-gradient-to-b from-orange-50/40 to-white px-6 pb-12 pt-16 md:px-12 md:pt-20">
        <div className="mx-auto max-w-4xl text-center">
          <p className="mb-4 inline-block rounded-full bg-primary px-4 py-1.5 text-sm font-medium text-white">Hunt Insights</p>
          <h1 className="font-hunt mb-5 text-4xl font-bold leading-tight text-black md:text-5xl">What Hunt sees in US hiring</h1>
          <p className="mx-auto max-w-2xl text-lg leading-relaxed text-gray-600">{INSIGHTS_TAGLINE}</p>
          <p className="mt-4 text-sm text-gray-500">
            <Link href="/insights/methodology" className="font-medium text-primary hover:underline">
              How we count
            </Link>{' '}
            ·{' '}
            <Link href="/insights/feed.xml" className="font-medium text-primary hover:underline">
              RSS
            </Link>
          </p>
        </div>
      </section>

      <section className="px-6 pb-20 md:px-12">
        <div className="mx-auto max-w-5xl">
          {!latest && <p className="py-16 text-center text-gray-500">The first report is on its way. Check back soon.</p>}

          {latest && (
            <Link
              href={insightPath(latest.kind, latest.key)}
              className="group mb-12 grid gap-8 rounded-2xl border border-gray-200 bg-white p-6 transition-all hover:border-primary hover:shadow-lg hover:shadow-orange-100 md:grid-cols-2 md:p-8"
            >
              <img
                src={cardImagePath(latest.kind, latest.key, 'cover')}
                width={1600}
                height={900}
                alt={`${latest.title}: key figures`}
                className="w-full rounded-xl border border-gray-100"
              />
              <div className="flex flex-col justify-center">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">Latest</p>
                <h2 className="font-hunt mb-3 text-2xl font-bold leading-tight text-black md:text-3xl">{latest.title}</h2>
                <p className="mb-5 leading-relaxed text-gray-600">{latest.tldr}</p>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                  Read the report <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </div>
            </Link>
          )}

          {PUBLIC_KINDS.slice().reverse().map((k) => {
            const items = byKind(k)
            if (!items.length) return null
            return (
              <div key={k} className="mb-12">
                <h2 className="font-hunt mb-5 text-2xl font-bold text-black">{KIND_PLURAL[k]}</h2>
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  {items.map((r) => (
                    <ReportLink key={`${r.kind}/${r.key}`} r={r} />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </section>
    </main>
  )
}
