import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { serializeJsonLd } from '@/lib/blog/seo'
import { loadRoleTrend, type RoleTrend } from '@/lib/insights/evergreen'
import { int, pct, usd } from '@/lib/insights/format'
import { REPORT_COUNTRY } from '@/lib/insights/scope'
import { INSIGHTS_NAME } from '@/lib/insights/seo'
import { createServiceClient } from '@/lib/supabase/service'
import { siteUrl } from '@/lib/env'

// Trends move slowly; one snapshot lands per day.
export const revalidate = 86_400

type Params = Promise<{ slug: string }>

const load = (slug: string) => loadRoleTrend(createServiceClient(), slug)

const dateLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function summary(t: RoleTrend): string {
  const name = t.guide.name
  const parts = [`${int(t.latest.openRoles)} ${name} roles were listed in the US at ${int(t.latest.companies)} employers on ${dateLabel(t.latest.day)}.`]
  if (t.openRolesChange) parts.push(`That is ${t.openRolesChange.ratio >= 1 ? 'up' : 'down'} ${pct(Math.abs(t.openRolesChange.ratio - 1))} from four weeks earlier.`)
  if (t.latest.pay != null) parts.push(`The median stated pay is ${usd(t.latest.pay)} (${int(t.latest.payN)} roles state it).`)
  return parts.join(' ')
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const trend = await load((await params).slug)
  if (!trend) return {}
  const title = `${trend.guide.name} jobs in the US: openings and pay over time | Hunt`
  const description = summary(trend)
  const path = `/insights/roles/${trend.slug}`
  return { title, description, alternates: { canonical: path }, openGraph: { title, description, url: path, siteName: 'Hunt', type: 'article' } }
}

function Line({ points, format }: { points: { x: string; y: number | null }[]; format: (n: number) => string }) {
  const valid = points.filter((p): p is { x: string; y: number } => p.y != null)
  if (valid.length < 2) return null
  const w = 640
  const h = 160
  const pad = 8
  const min = Math.min(...valid.map((p) => p.y))
  const max = Math.max(...valid.map((p) => p.y))
  const span = max - min || 1
  const step = (w - pad * 2) / (points.length - 1)
  const coords = points.flatMap((p, i) => (p.y == null ? [] : [[pad + i * step, h - pad - ((p.y - min) / span) * (h - pad * 2)] as const]))
  return (
    <figure>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`From ${format(valid[0].y)} to ${format(valid[valid.length - 1].y)}`} className="w-full">
        <polyline fill="none" stroke="#ff4500" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" points={coords.map((c) => c.join(',')).join(' ')} />
      </svg>
      <figcaption className="mt-1 flex justify-between text-xs text-gray-500">
        <span>{dateLabel(points[0].x)}</span>
        <span>{dateLabel(points[points.length - 1].x)}</span>
      </figcaption>
    </figure>
  )
}

export default async function RoleTrendPage({ params }: { params: Params }) {
  const trend = await load((await params).slug)
  if (!trend) notFound()
  const { guide } = trend
  const path = `/insights/roles/${trend.slug}`
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: `${guide.name} jobs in the US: openings and pay over time`,
    description: summary(trend),
    dateModified: `${trend.latest.day}T00:00:00Z`,
    mainEntityOfPage: `${siteUrl()}${path}`,
    publisher: { '@type': 'Organization', name: 'Hunt', url: siteUrl() },
    isPartOf: { '@type': 'WebSite', name: INSIGHTS_NAME, url: `${siteUrl()}/insights` },
  }
  const th = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-gray-500'
  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <div className="mx-auto max-w-3xl px-6 pb-20 pt-10 md:pt-14">
        <nav aria-label="Breadcrumb" className="mb-8 text-sm text-gray-500">
          <Link href="/insights" className="hover:text-primary">
            Insights
          </Link>{' '}
          / <span className="text-gray-700">{guide.name}</span>
        </nav>
        <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 md:text-4xl">{guide.name} jobs in the US: openings and pay over time</h1>
        <p className="mt-4 text-lg leading-relaxed text-gray-700">{summary(trend)}</p>

        <h2 className="mt-10 text-lg font-bold text-gray-900">Roles listed, by week</h2>
        <Line points={trend.weekly.map((w) => ({ x: w.day, y: w.openRoles }))} format={int} />
        {trend.weekly.some((w) => w.pay != null) && (
          <>
            <h2 className="mt-10 text-lg font-bold text-gray-900">Median stated pay, by week</h2>
            <Line points={trend.weekly.map((w) => ({ x: w.day, y: w.pay }))} format={usd} />
          </>
        )}

        <div className="mt-8 overflow-x-auto rounded-xl border border-gray-200">
          <table className="w-full min-w-[20rem] border-collapse text-sm">
            <caption className="sr-only">{guide.name} roles listed and stated pay by week</caption>
            <thead className="bg-gray-50">
              <tr>
                <th className={th}>Week of</th>
                <th className={th}>Roles listed</th>
                <th className={th}>Median stated pay</th>
              </tr>
            </thead>
            <tbody>
              {[...trend.weekly].reverse().map((w) => (
                <tr key={w.day} className="border-t border-gray-100">
                  <td className="px-3 py-2">{dateLabel(w.day)}</td>
                  <td className="px-3 py-2">{int(w.openRoles)}</td>
                  <td className="px-3 py-2">{w.pay != null ? usd(w.pay) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mt-6 text-sm text-gray-500">
          Counted from {REPORT_COUNTRY === 'US' ? 'US roles' : 'roles'} on employer career pages, from daily snapshots over {trend.days} days. Pay is the midpoint of stated
          ranges and appears only in weeks with enough stated salaries.{' '}
          <Link href="/insights/methodology" className="underline hover:text-primary">
            Read the full method
          </Link>
          .
        </p>

        <div className="mt-10 rounded-2xl bg-orange-50 p-6">
          <p className="text-lg font-bold text-gray-900">See the {guide.name} roles you actually fit</p>
          <Link href={`/jobs/${guide.slug}`} className="mt-3 inline-block font-semibold text-primary hover:underline">
            Browse {guide.name} jobs
          </Link>
        </div>
      </div>
    </main>
  )
}
