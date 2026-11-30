import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, BellRing, Check, X } from 'lucide-react'
import { getAllPosts } from '@/lib/blog/posts'
import { ctaHref, postPath, serializeJsonLd } from '@/lib/blog/seo'
import { ROLE_GUIDES, getRoleGuide } from '@/lib/roles/content'
import { getRoleStats, summarize } from '@/lib/roles/stats'
import { LiveStats } from '@/components/marketing/live-stats'
import { getLocationCounts, roleCount, MIN_ROLE_IN_LOCATION } from '@/lib/locations/counts'
import { LOCATIONS } from '@/lib/locations'
import { siteUrl } from '@/lib/env'

// Live numbers refresh every six hours.
export const revalidate = 21600
export const dynamicParams = false

export function generateStaticParams() {
  return ROLE_GUIDES.map((g) => ({ role: g.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ role: string }> }): Promise<Metadata> {
  const { role } = await params
  const guide = getRoleGuide(role)
  if (!guide) return {}
  const title = `${guide.seoTitle} | Hunt`
  return {
    title,
    description: guide.description,
    alternates: { canonical: `/jobs/${guide.slug}` },
    openGraph: {
      title: guide.seoTitle,
      description: guide.description,
      url: `/jobs/${guide.slug}`,
      siteName: 'Hunt',
      type: 'website',
      images: [{ url: '/og-image.png?v=2', width: 1220, height: 695, alt: guide.seoTitle }],
    },
    twitter: { card: 'summary_large_image', title: guide.seoTitle, description: guide.description, images: ['/og-image.png?v=2'] },
  }
}

export default async function RolePage({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params
  const guide = getRoleGuide(role)
  if (!guide) notFound()

  const stats = await getRoleStats(guide)
  // Places with enough open roles for their own page. A database hiccup just hides the section.
  const topLocations = await getLocationCounts()
    .then((counts) =>
      LOCATIONS.map((location) => ({ location, count: roleCount(counts, guide.family, location.slug) }))
        .filter((l) => l.count >= MIN_ROLE_IN_LOCATION)
        .sort((a, b) => b.count - a.count)
        .slice(0, 18),
    )
    .catch(() => [])
  const posts = getAllPosts()
  const related = guide.relatedPosts.map((s) => posts.find((p) => p.slug === s)).filter((p) => p !== undefined)
  const others = ROLE_GUIDES.filter((g) => g.slug !== guide.slug)
  const url = `${siteUrl()}/jobs/${guide.slug}`

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#page`,
        url,
        name: guide.seoTitle,
        description: guide.description,
        isPartOf: { '@id': `${siteUrl()}/#website` },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Hunt', item: siteUrl() },
          { '@type': 'ListItem', position: 2, name: 'Jobs by role', item: `${siteUrl()}/jobs` },
          { '@type': 'ListItem', position: 3, name: guide.name, item: url },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: guide.faqs.map((f) => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: { '@type': 'Answer', text: f.answer },
        })),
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
              <li>
                <Link href="/" className="hover:text-primary">
                  hunt<span className="text-primary">.</span>
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li>
                <Link href="/jobs" className="hover:text-primary">
                  Jobs by role
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li className="text-gray-700" aria-current="page">
                {guide.name}
              </li>
            </ol>
          </nav>
          <h1 className="font-hunt mb-5 max-w-3xl text-balance text-4xl font-bold leading-tight text-black md:text-5xl">
            {guide.name} jobs you&apos;ll actually fit
          </h1>
          <p className="mb-7 max-w-3xl text-pretty text-lg leading-8 text-gray-600">{guide.intro}</p>
          <div className="flex flex-col items-start gap-3">
            <Link
              href={ctaHref(guide.slug, 'hero', 'roles')}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-8 py-3.5 font-semibold text-white shadow-lg shadow-orange-500/25 transition-colors hover:bg-orange-600"
            >
              Match me to {guide.name.toLowerCase()} jobs <ArrowRight className="h-4 w-4" />
            </Link>
            <p className="flex items-center gap-1.5 text-sm text-gray-500">
              <BellRing className="h-4 w-4 shrink-0" /> Free to try. We aim to alert you as soon as a new match is listed.
            </p>
          </div>
        </div>
      </section>

      {stats && (
        <LiveStats
          heading={`${guide.name} jobs right now`}
          summary={summarize(guide, stats)}
          stats={stats}
          hiring={guide.name.toLowerCase()}
          skillsFor={guide.name.toLowerCase()}
        />
      )}

      <div className="mx-auto max-w-5xl px-6 py-16 md:px-12">
        <section aria-labelledby="look-for" className="mb-14">
          <h2 id="look-for" className="font-hunt mb-5 text-2xl font-bold text-black md:text-3xl">
            What hiring teams look for in {guide.name.toLowerCase()} candidates
          </h2>
          <ul className="space-y-3 text-lg leading-8 text-gray-700">
            {guide.lookFor.map((item) => (
              <li key={item} className="flex gap-3">
                <Check className="mt-2 h-5 w-5 shrink-0 text-green-600" strokeWidth={3} />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="same-title" className="mb-14">
          <h2 id="same-title" className="font-hunt mb-3 text-2xl font-bold text-black md:text-3xl">
            {guide.sameTitle.heading}
          </h2>
          <p className="mb-6 text-lg leading-8 text-gray-700">{guide.sameTitle.intro}</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {guide.sameTitle.items.map((item) => (
              <div key={item.label} className="rounded-2xl border border-orange-200 bg-orange-50/60 p-5">
                <h3 className="font-hunt mb-2 text-lg font-bold text-black">{item.label}</h3>
                <p className="leading-7 text-gray-700">{item.text}</p>
              </div>
            ))}
          </div>
          <p className="mt-5 text-gray-600">
            This is why keyword matching fails. Read{' '}
            <Link href="/blog/why-linkedin-cant-find-you-jobs" className="font-medium text-primary underline underline-offset-2">
              why LinkedIn can&apos;t find you the right jobs
            </Link>
            .
          </p>
        </section>

        <section aria-labelledby="fit" className="mb-14 grid grid-cols-1 gap-8 md:grid-cols-2">
          <div>
            <h2 id="fit" className="font-hunt mb-4 text-2xl font-bold text-black">
              You&apos;re likely a fit if
            </h2>
            <ul className="space-y-3 leading-7 text-gray-700">
              {guide.fitSignals.map((s) => (
                <li key={s} className="flex gap-3">
                  <Check className="mt-1.5 h-4 w-4 shrink-0 text-green-600" strokeWidth={3} />
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="font-hunt mb-4 text-2xl font-bold text-black">Common mismatches to avoid</h2>
            <ul className="space-y-3 leading-7 text-gray-700">
              {guide.mismatches.map((s) => (
                <li key={s} className="flex gap-3">
                  <X className="mt-1.5 h-4 w-4 shrink-0 text-red-500" strokeWidth={3} />
                  <span>{s}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mb-14 rounded-2xl bg-black p-8 text-white md:p-10">
          <h2 className="font-hunt mb-3 text-2xl font-bold md:text-3xl">How Hunt finds {guide.name.toLowerCase()} jobs</h2>
          <ul className="mb-6 space-y-3 text-gray-200">
            <li className="flex gap-3">
              <Check className="mt-1 h-4 w-4 shrink-0 text-green-400" strokeWidth={3} />
              <span>We monitor company career pages and applicant tracking systems directly, so you see many roles before or without a LinkedIn listing.</span>
            </li>
            <li className="flex gap-3">
              <Check className="mt-1 h-4 w-4 shrink-0 text-green-400" strokeWidth={3} />
              <span>We read your resume for level, domain and skills, and match on fit rather than keywords.</span>
            </li>
            <li className="flex gap-3">
              <Check className="mt-1 h-4 w-4 shrink-0 text-green-400" strokeWidth={3} />
              <span>We hide what you do not fit, and aim to alert you as soon as a new match is listed.</span>
            </li>
          </ul>
          <Link
            href={ctaHref(guide.slug, 'mid', 'roles')}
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
            {guide.faqs.map((f) => (
              <div key={f.question}>
                <h3 className="font-hunt mb-2 text-lg font-bold text-black">{f.question}</h3>
                <p className="text-lg leading-8 text-gray-700">{f.answer}</p>
              </div>
            ))}
          </div>
        </section>

        {related.length > 0 && (
          <section aria-labelledby="guides" className="mb-14">
            <h2 id="guides" className="font-hunt mb-5 text-2xl font-bold text-black">
              Guides for your search
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {related.map((p) => (
                <Link
                  key={p.slug}
                  href={postPath(p.slug)}
                  className="rounded-2xl border border-gray-200 p-5 transition-all hover:border-primary hover:shadow-lg hover:shadow-orange-100"
                >
                  <p className="font-hunt mb-2 font-bold leading-snug text-black">{p.title}</p>
                  <p className="text-sm leading-6 text-gray-600">{p.description}</p>
                </Link>
              ))}
            </div>
          </section>
        )}

        {topLocations.length > 0 && (
          <section aria-labelledby="by-location" className="mb-14">
            <h2 id="by-location" className="font-hunt mb-4 text-xl font-bold text-black">
              {guide.name} jobs by location
            </h2>
            <ul className="flex flex-wrap gap-2">
              {topLocations.map(({ location, count }) => (
                <li key={location.slug}>
                  <Link
                    href={`/jobs/${guide.slug}/${location.slug}`}
                    className="inline-block rounded-full border border-gray-200 px-4 py-2 text-sm text-gray-700 transition-colors hover:border-primary hover:text-primary"
                  >
                    {location.name} <span className="text-gray-400">{count.toLocaleString('en-US')}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="other-roles">
          <h2 id="other-roles" className="font-hunt mb-4 text-xl font-bold text-black">
            Other roles
          </h2>
          <ul className="flex flex-wrap gap-2">
            {others.map((g) => (
              <li key={g.slug}>
                <Link
                  href={`/jobs/${g.slug}`}
                  className="inline-block rounded-full border border-gray-200 px-4 py-2 text-sm text-gray-700 transition-colors hover:border-primary hover:text-primary"
                >
                  {g.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  )
}

