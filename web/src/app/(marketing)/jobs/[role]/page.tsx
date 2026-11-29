import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, BellRing, Check, X } from 'lucide-react'
import { getAllPosts } from '@/lib/blog/posts'
import { ctaHref, postPath, serializeJsonLd } from '@/lib/blog/seo'
import { ROLE_GUIDES, getRoleGuide } from '@/lib/roles/content'
import { formatCount, formatUsd, getRoleStats, summarize, type Share } from '@/lib/roles/stats'
import { CompanyLogo } from '@/components/marketing/company-logo'
import { RelativeTime } from '@/components/marketing/relative-time'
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
        <div className="mx-auto max-w-4xl">
          <nav aria-label="Breadcrumb" className="mb-6 text-sm text-gray-500">
            <ol className="flex flex-wrap items-center gap-2">
              <li>
                <Link href="/" className="hover:text-primary">
                  Hunt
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
          <h1 className="font-hunt mb-5 text-4xl font-bold leading-tight text-black md:text-5xl">
            {guide.name} jobs you&apos;ll actually fit
          </h1>
          <p className="mb-7 max-w-3xl text-lg leading-8 text-gray-600">{guide.intro}</p>
          <div className="flex flex-wrap items-center gap-4">
            <Link
              href={ctaHref(guide.slug, 'hero', 'roles')}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-8 py-3.5 font-semibold text-white shadow-lg shadow-orange-500/25 transition-colors hover:bg-orange-600"
            >
              Match me to {guide.name.toLowerCase()} jobs <ArrowRight className="h-4 w-4" />
            </Link>
            <p className="flex items-center gap-1.5 text-sm text-gray-500">
              <BellRing className="h-4 w-4" /> Free to try. We aim to alert you as soon as a new match is listed.
            </p>
          </div>
        </div>
      </section>

      {stats && (
        <section aria-labelledby="live-heading" className="border-y border-gray-100 bg-gray-50 px-6 py-12 md:px-12">
          <div className="mx-auto max-w-4xl">
            <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="relative flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-60" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-500" />
              </span>
              <h2 id="live-heading" className="font-hunt text-2xl font-bold text-black">
                {guide.name} jobs right now
              </h2>
              <p className="text-sm text-gray-500">
                Newest found <RelativeTime iso={stats.newestAt} />
              </p>
            </div>
            <p className="mb-6 max-w-3xl text-lg leading-8 text-gray-700">{summarize(guide, stats)}</p>

            <dl className="mb-8 grid grid-cols-2 gap-4 md:grid-cols-4">
              {[
                { label: 'Open roles', value: formatCount(stats.openRoles) },
                { label: 'Companies hiring', value: formatCount(stats.companies) },
                { label: 'Posted in the last 7 days', value: formatCount(stats.newThisWeek) },
                stats.salary
                  ? { label: `Typical posted pay (USD, ${stats.salary.sample} roles)`, value: `${formatUsd(stats.salary.min)}-${formatUsd(stats.salary.max)}` }
                  : { label: 'Remote (where stated)', value: stats.remotePercent === null ? 'n/a' : `${stats.remotePercent}%` },
              ].map((c) => (
                <div key={c.label} className="rounded-2xl border border-gray-200 bg-white p-5">
                  <dd className="font-hunt text-2xl font-bold text-black md:text-3xl">{c.value}</dd>
                  <dt className="mt-1 text-sm text-gray-500">{c.label}</dt>
                </div>
              ))}
            </dl>

            <div className="grid gap-8 md:grid-cols-2">
              {stats.topCompanies.length > 0 && (
                <div>
                  <h3 className="mb-3 font-semibold text-gray-900">Who is hiring most</h3>
                  <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
                    {stats.topCompanies.slice(0, 6).map((c) => (
                      <li key={c.domain} className="flex items-center gap-3 px-4 py-2.5">
                        <CompanyLogo name={c.name} src={c.logo} />
                        <span className="flex-1 truncate font-medium text-gray-900">{c.name}</span>
                        <span className="text-sm tabular-nums text-gray-500">{formatCount(c.openRoles)} open</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-6">
                {stats.topCountries.length > 0 && <ShareBars title="Where the jobs are" shares={stats.topCountries} />}
                {stats.seniority && <ShareBars title="Levels (roles that state one)" shares={stats.seniority} />}
              </div>

              {stats.topSkills.length > 0 && (
                <div>
                  <h3 className="mb-3 font-semibold text-gray-900">Most requested skills</h3>
                  <ul className="flex flex-wrap gap-2">
                    {stats.topSkills.map((sk) => (
                      <li key={sk.name} className="rounded-full border border-gray-200 bg-white px-3.5 py-1.5 text-sm text-gray-700">
                        {sk.name} <span className="text-gray-400">{sk.percent}%</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-gray-500">Share of open {guide.name.toLowerCase()} roles that mention each skill.</p>
                </div>
              )}

              {stats.recent.length > 0 && (
                <div>
                  <h3 className="mb-3 font-semibold text-gray-900">Recently listed</h3>
                  <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
                    {stats.recent.map((r) => (
                      <li key={`${r.domain}-${r.title}`} className="flex items-center gap-3 px-4 py-2.5">
                        <CompanyLogo name={r.company} src={r.logo} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-gray-900">{r.title}</p>
                          <p className="truncate text-sm text-gray-500">
                            {r.company}
                            {r.where ? ` · ${r.where}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-gray-400">
                          {r.atKind === 'posted' ? 'Posted ' : 'Found '}
                          <RelativeTime iso={r.at} />
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-gray-500">
                    A sample. <Link href={ctaHref(guide.slug, 'live', 'roles')} className="text-primary underline">Upload your resume</Link> to see which ones fit you.
                  </p>
                </div>
              )}
            </div>
            <p className="mt-6 text-xs text-gray-400">
              Company names and logos belong to their owners. Hunt is not affiliated with them. Pay figures are medians of posted USD ranges.
            </p>
          </div>
        </section>
      )}

      <div className="mx-auto max-w-4xl px-6 py-16 md:px-12">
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
          <div className="grid gap-4 md:grid-cols-3">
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

        <section aria-labelledby="fit" className="mb-14 grid gap-8 md:grid-cols-2">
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
            <div className="grid gap-4 md:grid-cols-3">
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

function ShareBars({ title, shares }: { title: string; shares: Share[] }) {
  const max = Math.max(1, ...shares.map((x) => x.percent))
  return (
    <div>
      <h3 className="mb-3 font-semibold text-gray-900">{title}</h3>
      <ul className="space-y-1.5">
        {shares.map((x) => (
          <li key={x.label} className="relative flex items-center justify-between overflow-hidden rounded-lg px-3 py-1.5 text-sm">
            <span aria-hidden="true" className="absolute inset-y-0 left-0 rounded-lg bg-orange-100/80" style={{ width: `${Math.max(4, Math.round((x.percent / max) * 100))}%` }} />
            <span className="relative font-medium text-gray-800">{x.label}</span>
            <span className="relative tabular-nums text-gray-600">{x.percent}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
