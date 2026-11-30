import Link from 'next/link'
import { ArrowRight, BellRing, Check } from 'lucide-react'
import { ctaHref, serializeJsonLd } from '@/lib/blog/seo'
import { siteUrl } from '@/lib/env'
import { MIN_ROLE_IN_LOCATION, indexableLocations, roleCount } from '@/lib/locations/counts'
import { faqsFor, headingFor, nounFor, summarizeLocation } from '@/lib/locations/copy'
import type { LocationPageData } from '@/lib/locations/page-data'
import { ROLE_GUIDES } from '@/lib/roles/content'
import { formatCount } from '@/lib/roles/stats'
import { LiveStats } from './live-stats'

const chip =
  'inline-block rounded-full border border-gray-200 px-4 py-2 text-sm text-gray-700 transition-colors hover:border-primary hover:text-primary'

/**
 * One page for "{role} jobs in {place}" and, with no role, "tech jobs in {place}". Everything on it comes from
 * the live numbers, so two places never read the same.
 */
export function LocationPage({ data, description }: { data: LocationPageData; description: string }) {
  const { guide, location: loc, stats, counts } = data
  const heading = headingFor(guide, loc)
  const noun = nounFor(guide, loc)
  const path = guide ? `/jobs/${guide.slug}/${loc.slug}` : `/jobs/in/${loc.slug}`
  const url = `${siteUrl()}${path}`
  const faqs = faqsFor(guide, loc, stats)
  const campaign = `${guide?.slug ?? 'all'}-${loc.slug}`

  const otherRoles = ROLE_GUIDES.filter((g) => g.slug !== guide?.slug)
    .map((g) => ({ guide: g, count: roleCount(counts, g.family, loc.slug) }))
    .filter((r) => r.count >= MIN_ROLE_IN_LOCATION)
    .sort((a, b) => b.count - a.count)
  const otherPlaces = guide
    ? indexableLocationsFor(data, guide.family)
    : indexableLocations(counts)
        .filter((l) => l.location.slug !== loc.slug)
        .slice(0, 24)
        .map((l) => ({ slug: l.location.slug, name: l.location.name, count: l.count }))

  const crumbs = [
    { name: 'Hunt', href: '/' },
    { name: guide ? 'Jobs by role' : 'Jobs', href: '/jobs' },
    ...(guide ? [{ name: guide.name, href: `/jobs/${guide.slug}` }] : []),
    { name: loc.name, href: path },
  ]

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${url}#page`,
        url,
        name: heading,
        description,
        isPartOf: { '@id': `${siteUrl()}/#website` },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${siteUrl()}${c.href === '/' ? '' : c.href}` })),
      },
      {
        '@type': 'FAQPage',
        mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
      },
    ],
  }

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />

      <section className="bg-gradient-to-b from-orange-50/40 to-white px-6 pb-14 pt-12 md:px-12 md:pt-16">
        <div className="mx-auto max-w-5xl">
          <nav aria-label="Breadcrumb" className="mb-6 text-sm text-gray-500">
            <ol className="flex flex-wrap items-center gap-2">
              {crumbs.map((c, i) => (
                <li key={c.href} className="flex items-center gap-2">
                  {i > 0 && <span aria-hidden="true">/</span>}
                  {i === crumbs.length - 1 ? (
                    <span className="text-gray-700" aria-current="page">
                      {c.name}
                    </span>
                  ) : (
                    <Link href={c.href} className="hover:text-primary">
                      {c.href === '/' ? (
                        <>
                          hunt<span className="text-primary">.</span>
                        </>
                      ) : (
                        c.name
                      )}
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          </nav>
          <h1 className="font-hunt mb-5 max-w-3xl text-balance text-4xl font-bold leading-tight text-black md:text-5xl">{heading}</h1>
          <p className="mb-7 max-w-3xl text-pretty text-lg leading-8 text-gray-600">
            {formatCount(stats.openRoles)} open {noun}, pulled straight from company career pages. Hunt reads your resume and matches you on level, skills and domain, not on a job title, so you see the ones you
            actually fit.
          </p>
          <div className="flex flex-col items-start gap-3">
            <Link
              href={ctaHref(campaign, 'hero', 'locations')}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-8 py-3.5 font-semibold text-white shadow-lg shadow-orange-500/25 transition-colors hover:bg-orange-600"
            >
              Match me to {noun} <ArrowRight className="h-4 w-4" />
            </Link>
            <p className="flex items-center gap-1.5 text-sm text-gray-500">
              <BellRing className="h-4 w-4 shrink-0" /> Free to try. We aim to alert you as soon as a new match is listed.
            </p>
          </div>
        </div>
      </section>

      <LiveStats
        heading={`${heading} right now`}
        summary={summarizeLocation(guide, loc, stats)}
        stats={stats}
        hiring={guide ? guide.name.toLowerCase() : 'tech talent'}
        skillsFor={guide ? guide.name.toLowerCase() : 'tech'}
        showMap={loc.kind === 'remote'}
      />

      <div className="mx-auto max-w-5xl px-6 py-16 md:px-12">
        <section className="mb-14 rounded-2xl bg-black p-8 text-white md:p-10">
          <h2 className="font-hunt mb-3 text-2xl font-bold md:text-3xl">How Hunt finds {noun}</h2>
          <ul className="mb-6 space-y-3 text-gray-200">
            {[
              'We monitor company career pages and applicant tracking systems directly, so you see many roles before or without a LinkedIn listing.',
              'We read your resume for level, domain and skills, and match on fit rather than keywords.',
              'We hide what you do not fit, and aim to alert you as soon as a new match is listed.',
            ].map((t) => (
              <li key={t} className="flex gap-3">
                <Check className="mt-1 h-4 w-4 shrink-0 text-green-400" strokeWidth={3} />
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <Link
            href={ctaHref(campaign, 'mid', 'locations')}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-8 py-3.5 font-semibold text-white shadow-lg shadow-orange-500/25 transition-colors hover:bg-orange-600"
          >
            Find jobs I actually fit <ArrowRight className="h-4 w-4" />
          </Link>
        </section>

        <section aria-labelledby="faq" className="mb-14">
          <h2 id="faq" className="font-hunt mb-6 text-2xl font-bold text-black md:text-3xl">
            Frequently asked questions
          </h2>
          <div className="space-y-6">
            {faqs.map((f) => (
              <div key={f.question}>
                <h3 className="font-hunt mb-2 text-lg font-bold text-black">{f.question}</h3>
                <p className="text-lg leading-8 text-gray-700">{f.answer}</p>
              </div>
            ))}
          </div>
        </section>

        {guide && (
          <section aria-labelledby="guide-link" className="mb-14">
            <h2 id="guide-link" className="font-hunt mb-3 text-xl font-bold text-black">
              Before you apply
            </h2>
            <p className="text-lg leading-8 text-gray-700">
              Read what hiring teams look for in {guide.name.toLowerCase()} candidates, and which titles that sound alike are really different jobs, in our{' '}
              <Link href={`/jobs/${guide.slug}`} className="font-medium text-primary underline underline-offset-2">
                {guide.name.toLowerCase()} guide
              </Link>
              . Or see{' '}
              <Link href={`/jobs/in/${loc.slug}`} className="font-medium text-primary underline underline-offset-2">
                every tech role {loc.kind === 'remote' ? 'that is remote' : loc.phrase}
              </Link>
              .
            </p>
          </section>
        )}

        {otherRoles.length > 0 && (
          <section aria-labelledby="more-roles" className="mb-14">
            <h2 id="more-roles" className="font-hunt mb-4 text-xl font-bold text-black">
              {loc.kind === 'remote' ? 'More remote roles' : `More roles ${loc.phrase}`}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {otherRoles.map(({ guide: g, count }) => (
                <li key={g.slug}>
                  <Link href={`/jobs/${g.slug}/${loc.slug}`} className={chip}>
                    {g.name} <span className="text-gray-400">{formatCount(count)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {otherPlaces.length > 0 && (
          <section aria-labelledby="more-places">
            <h2 id="more-places" className="font-hunt mb-4 text-xl font-bold text-black">
              {guide ? `${guide.name} jobs in other places` : 'Tech jobs in other places'}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {otherPlaces.map((p) => (
                <li key={p.slug}>
                  <Link href={guide ? `/jobs/${guide.slug}/${p.slug}` : `/jobs/in/${p.slug}`} className={chip}>
                    {p.name} <span className="text-gray-400">{formatCount(p.count)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  )
}

/** Other places with enough open roles in this family for their own page, biggest first. */
function indexableLocationsFor(data: LocationPageData, family: string) {
  const byLocation = data.counts.byFamily.get(family)
  if (!byLocation) return []
  return indexableLocations(data.counts)
    .filter((l) => l.location.slug !== data.location.slug)
    .map((l) => ({ slug: l.location.slug, name: l.location.name, count: byLocation.get(l.location.slug) ?? 0 }))
    .filter((l) => l.count >= MIN_ROLE_IN_LOCATION)
    .sort((a, b) => b.count - a.count)
    .slice(0, 18)
}
