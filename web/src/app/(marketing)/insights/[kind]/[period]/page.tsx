import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ReportView } from '@/components/insights/report-view'
import { serializeJsonLd } from '@/lib/blog/seo'
import { isInsightKind, parsePeriodKey } from '@/lib/insights/periods'
import { getPublishedReport } from '@/lib/insights/public'
import { cardImagePath, insightPath, PUBLIC_KINDS, reportJsonLd, reportMeta } from '@/lib/insights/seo'

// Published reports are frozen, so a page only changes when an admin unpublishes or republishes it (which revalidates it).
export const revalidate = 3600

type Params = Promise<{ kind: string; period: string }>

async function load(params: Params) {
  const { kind, period } = await params
  if (!isInsightKind(kind) || !PUBLIC_KINDS.includes(kind) || !parsePeriodKey(kind, period)) return null
  return getPublishedReport(kind, period)
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const row = await load(params)
  if (!row) return {}
  const { title, description } = reportMeta(row)
  const path = insightPath(row.kind, row.period_key)
  const cover = row.payload.cards[0]
  const images = cover ? [{ url: cardImagePath(row.kind, row.period_key, cover.id, 'og'), width: 1200, height: 630, alt: title }] : undefined
  return {
    title: `${title} | Hunt`,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, siteName: 'Hunt', type: 'article', publishedTime: row.published_at ?? undefined, images },
    twitter: { card: 'summary_large_image', title, description, images: images?.map((i) => i.url) },
  }
}

export default async function InsightReportPage({ params }: { params: Params }) {
  const row = await load(params)
  if (!row) notFound()
  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(reportJsonLd(row)) }} />
      <div className="mx-auto max-w-3xl px-6 pb-20 pt-10 md:pt-14">
        <nav aria-label="Breadcrumb" className="mb-8 text-sm text-gray-500">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <Link href="/" className="hover:text-primary">
                hunt<span className="text-primary">.</span>
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link href="/insights" className="hover:text-primary">
                Insights
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li className="text-gray-700" aria-current="page">
              {row.payload.label}
            </li>
          </ol>
        </nav>
        <ReportView row={row} />
      </div>
    </main>
  )
}
