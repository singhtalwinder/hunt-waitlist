import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { ctaHref, serializeJsonLd } from '@/lib/blog/seo'
import { ROLE_GUIDES } from '@/lib/roles/content'
import { getLocationCounts, indexableLocations } from '@/lib/locations/counts'
import { formatCount, getRoleCounts } from '@/lib/roles/stats'
import { siteUrl } from '@/lib/env'

export const revalidate = 21600

const TITLE = 'Tech jobs by role: find the ones you fit | Hunt'
const DESCRIPTION =
  'Browse tech jobs by role, from engineering and product to sales and operations. See what hiring teams look for and get matched on real fit.'

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/jobs' },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: '/jobs',
    siteName: 'Hunt',
    type: 'website',
    images: [{ url: '/og-image.png?v=2', width: 1220, height: 695, alt: 'Hunt jobs by role' }],
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/og-image.png?v=2'] },
}

export default async function JobsHub() {
  const counts = await getRoleCounts()
  const places = await getLocationCounts()
    .then((c) => indexableLocations(c).slice(0, 36))
    .catch(() => [])

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Tech jobs by role',
    url: `${siteUrl()}/jobs`,
    description: DESCRIPTION,
    hasPart: ROLE_GUIDES.map((g) => ({ '@type': 'WebPage', name: g.seoTitle, url: `${siteUrl()}/jobs/${g.slug}` })),
  }

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <section className="bg-gradient-to-b from-orange-50/40 to-white px-6 pb-12 pt-16 md:px-12 md:pt-20">
        <div className="mx-auto max-w-4xl text-center">
          <h1 className="font-hunt mb-5 text-4xl font-bold leading-tight text-black md:text-5xl">Tech jobs by role</h1>
          <p className="mx-auto max-w-2xl text-lg leading-relaxed text-gray-600">
            Pick your role to see what hiring teams look for, where the jobs are, and how Hunt matches you to the ones you actually fit.
          </p>
        </div>
      </section>

      <section className="px-6 pb-20 md:px-12">
        <div className="reveal mx-auto grid max-w-5xl gap-5 md:grid-cols-2">
          {ROLE_GUIDES.map((g) => (
            <Link
              key={g.slug}
              href={`/jobs/${g.slug}`}
              className="group rounded-2xl border border-gray-200 bg-white p-6 transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-lg hover:shadow-orange-100"
            >
              <h2 className="font-hunt mb-2 text-xl font-bold text-black">{g.name} jobs</h2>
              <p className="mb-4 leading-7 text-gray-600">{g.sameTitle.intro}</p>
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-500">{counts ? `${formatCount(counts[g.slug] ?? 0)} open roles` : 'Updated daily'}</span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                  Explore <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {places.length > 0 && (
        <section aria-labelledby="by-place" className="px-6 pb-20 md:px-12">
          <div className="mx-auto max-w-5xl">
            <h2 id="by-place" className="font-hunt mb-5 text-2xl font-bold text-black">
              Tech jobs by place
            </h2>
            <ul className="flex flex-wrap gap-2">
              {places.map(({ location, count }) => (
                <li key={location.slug}>
                  <Link
                    href={`/jobs/in/${location.slug}`}
                    className="inline-block rounded-full border border-gray-200 px-4 py-2 text-sm text-gray-700 transition-colors hover:border-primary hover:text-primary"
                  >
                    {location.name} <span className="text-gray-400">{formatCount(count)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section className="bg-black px-6 py-16 text-white md:px-12">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className="font-hunt mb-4 text-3xl font-bold md:text-4xl">Don&apos;t see your role? Upload your resume.</h2>
          <p className="mb-8 text-lg text-gray-400">Hunt matches on your experience, so it can find roles that fit even when the title is unusual.</p>
          <Link
            href={ctaHref('hub', 'footer', 'roles')}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-8 py-4 font-semibold text-white shadow-lg shadow-orange-500/25 transition-colors hover:bg-orange-600"
          >
            Find jobs I actually fit <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </main>
  )
}
