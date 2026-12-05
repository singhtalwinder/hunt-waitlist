import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, BellRing, Check, ExternalLink } from 'lucide-react'
import { serializeJsonLd, ctaHref } from '@/lib/blog/seo'
import { getCompanyProfile, type CompanyProfile } from '@/lib/companies/profile'
import { siteUrl } from '@/lib/env'
import { slugFor, roundedCount } from '@/lib/locations'
import { getLocationCounts, indexableLocations } from '@/lib/locations/counts'
import { formatCount, formatUsd } from '@/lib/roles/stats'
import { CompanyLogo } from '@/components/marketing/company-logo'
import { CompanyRoleCard } from '@/components/marketing/company-role-card'
import { RelativeTime } from '@/components/marketing/relative-time'
import { BarList, ColumnChart } from '@/components/marketing/role-charts'
import { StatCard } from '@/components/marketing/stat-card'

// Live numbers refresh every six hours, like the role and location pages. Pages are built on first visit.
export const revalidate = 21600

export function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const p = await getCompanyProfile(slug)
  if (!p) return {}
  const title = `Jobs at ${p.name}: ${roundedCount(p.openRoles)} open roles | Hunt`
  const topTeams = p.teams.slice(0, 3).map((t) => t.label.toLowerCase())
  const description = `Browse ${roundedCount(p.openRoles)} open roles at ${p.name}, including ${topTeams.join(', ')}. See where ${p.name} is hiring, the levels it hires at, and get matched to the ones you fit.`
  const url = `/companies/${p.slug}`
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      siteName: 'Hunt',
      type: 'website',
      images: [{ url: '/og-image.png?v=2', width: 1220, height: 695, alt: `Jobs at ${p.name}` }],
    },
    twitter: { card: 'summary_large_image', title, description, images: ['/og-image.png?v=2'] },
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`

function summarize(p: CompanyProfile): string {
  const parts = [`${p.name} has ${plural(p.openRoles, 'open role')} across ${plural(p.teams.length, 'team')} in ${plural(p.countries, 'country', 'countries')}.`]
  if (p.postedThisWeek > 0) parts.push(`${formatCount(p.postedThisWeek)} ${p.postedThisWeek === 1 ? 'was' : 'were'} posted in the last 7 days.`)
  const top = p.teams[0]
  if (top && p.teams.length > 1) parts.push(`The biggest team is ${top.label.toLowerCase()} (${top.percent}% of roles).`)
  return parts.join(' ')
}

function faqs(p: CompanyProfile): { question: string; answer: string }[] {
  const out: { question: string; answer: string }[] = []
  const top = p.teams
    .slice(0, 3)
    .map((t) => `${t.label.toLowerCase()} (${formatCount(t.count)})`)
    .join(', ')
  out.push({
    question: `How many jobs does ${p.name} have open?`,
    answer: `${p.name} has ${plural(p.openRoles, 'open role')} right now${p.postedThisWeek ? `, ${formatCount(p.postedThisWeek)} of them posted in the last 7 days` : ''}. The biggest teams are ${top}.`,
  })
  if (p.remotePercent !== null) {
    out.push({
      question: `Does ${p.name} hire remotely?`,
      answer: `${p.remotePercent}% of the ${p.name} roles that state a workplace are remote (${formatCount(p.remoteCount)} roles). The rest are tied to an office or a hybrid arrangement, so check the location on each role.`,
    })
  }
  if (p.pay) {
    out.push({
      question: `How much does ${p.name} pay?`,
      answer: `${formatCount(p.pay.sample)} of ${p.name}'s ${formatCount(p.openRoles)} open roles list pay. The typical posted range among them is ${formatUsd(p.pay.min)} to ${formatUsd(p.pay.max)} (USD, median of the posted minimums and maximums). These are ranges the employer published, not offers, and pay varies a lot by team, level and location.`,
    })
  }
  if (p.levels) {
    const early = p.levels.items.filter((l) => l.label === 'Intern' || l.label === 'Junior').reduce((n, l) => n + l.count, 0)
    if (early > 0) {
      out.push({
        question: `Does ${p.name} hire interns and early-career people?`,
        answer: `Yes. ${plural(early, 'role')} at intern or junior level ${early === 1 ? 'is' : 'are'} open now, out of the ${formatCount(p.levels.stated)} roles that state a level.`,
      })
    }
  }
  out.push({
    question: `How does Hunt find ${p.name} jobs?`,
    answer: `Hunt reads ${p.name}'s own careers page and applicant tracking system, so roles can show up here before they reach job boards. Upload your resume and Hunt hides the roles you do not fit and alerts you when a new match is listed.`,
  })
  return out
}

export default async function CompanyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const p = await getCompanyProfile(slug)
  if (!p) notFound()

  // Places with their own page get a link. A database hiccup just means no links.
  const linkable = await getLocationCounts()
    .then((c) => new Set(indexableLocations(c).map((l) => l.location.slug)))
    .catch(() => new Set<string>())
  const placeHref = (slug: string | undefined) => (slug && linkable.has(slug) ? `/jobs/in/${slug}` : null)

  const url = `${siteUrl()}/companies/${p.slug}`
  const questions = faqs(p)
  const shownRoles = p.fresh.length + p.more.length
  const restCount = Math.max(0, p.openRoles - shownRoles)
  const facts = [...p.facts, p.hq ? `HQ ${p.hq}` : null].filter(Boolean) as string[]

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#page`,
        url,
        name: `Jobs at ${p.name}`,
        isPartOf: { '@id': `${siteUrl()}/#website` },
        about: { '@id': `${url}#company` },
        inLanguage: 'en',
      },
      {
        '@type': 'Organization',
        '@id': `${url}#company`,
        name: p.name,
        url: p.website,
        logo: p.logo,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Hunt', item: siteUrl() },
          { '@type': 'ListItem', position: 2, name: 'Jobs by role', item: `${siteUrl()}/jobs` },
          { '@type': 'ListItem', position: 3, name: p.name, item: url },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: questions.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
      },
    ],
  }

  const hasBands = !!(p.levels || p.pay)

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />

      {/* Hero */}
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
                  Jobs
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li className="text-gray-700" aria-current="page">
                {p.name}
              </li>
            </ol>
          </nav>

          <div className="mb-6 flex items-center gap-4">
            <CompanyLogo name={p.name} src={p.logo} size={64} />
            <div className="min-w-0">
              <p className="font-hunt text-2xl font-bold leading-tight text-black">{p.name}</p>
              {facts.length > 0 && <p className="mt-1 text-sm text-gray-500">{facts.join(' · ')}</p>}
            </div>
          </div>

          <h1 className="font-hunt mb-5 max-w-3xl text-balance text-4xl font-bold leading-tight text-black md:text-5xl">
            Jobs at {p.name} you&apos;ll actually fit
          </h1>
          <p className="mb-7 max-w-3xl text-pretty text-lg leading-8 text-gray-600">{summarize(p)}</p>
          <div className="flex flex-col items-start gap-3">
            <Link
              href={ctaHref(p.slug, 'hero', 'company')}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-8 py-3.5 font-semibold text-white shadow-lg shadow-orange-500/25 transition-colors hover:bg-orange-600"
            >
              Match me to {p.name} jobs <ArrowRight className="h-4 w-4" />
            </Link>
            <p className="flex items-center gap-1.5 text-sm text-gray-500">
              <BellRing className="h-4 w-4 shrink-0" /> Free to try. We aim to alert you as soon as {p.name} lists a match.
            </p>
          </div>
        </div>
      </section>

      {/* Numbers */}
      <section aria-labelledby="company-live" className="border-y border-gray-100 bg-gray-50 px-6 py-12 md:px-12">
        <div className="mx-auto max-w-5xl">
          <div className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-60" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-500" />
            </span>
            <h2 id="company-live" className="font-hunt text-2xl font-bold text-black">
              {p.name} hiring right now
            </h2>
            <p className="text-sm text-gray-500">
              Newest listing <RelativeTime iso={p.newestAt} />
            </p>
          </div>

          <dl className="mb-10 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { label: 'Open roles', value: formatCount(p.openRoles), hint: 'active listings' },
              { label: 'Posted this week', value: formatCount(p.postedThisWeek), hint: 'in the last 7 days' },
              { label: 'Teams hiring', value: formatCount(p.teams.length), hint: 'role types' },
              { label: 'Countries', value: formatCount(p.countries), hint: p.remotePercent === null ? 'with open roles' : `${p.remotePercent}% of roles are remote` },
            ].map((c) => (
              <div key={c.label} className="flex min-w-0 flex-col gap-1 rounded-2xl border border-gray-200 bg-white px-4 py-5 sm:px-5">
                <dt className="text-sm text-gray-500">{c.label}</dt>
                <dd className="font-hunt text-2xl font-bold leading-tight text-black sm:text-3xl">{c.value}</dd>
                <dd className="text-xs text-gray-400">{c.hint}</dd>
              </div>
            ))}
          </dl>

          {/* Just posted */}
          <section aria-labelledby="just-posted" className="mb-10">
            <h3 id="just-posted" className="font-hunt mb-1 text-xl font-bold text-black">
              Just posted at {p.name}
            </h3>
            <p className="mb-4 text-sm text-gray-500">The newest listings, straight from {p.name}&apos;s careers page.</p>
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {p.fresh.map((r, i) => (
                <CompanyRoleCard key={`${r.title}-${r.where}-${i}`} role={r} company={p.name} logo={p.logo} showTeam />
              ))}
            </ul>
          </section>

          {/* Levels and pay */}
          {hasBands && (
            <div className={`mb-10 grid grid-cols-1 gap-6 ${p.levels && p.pay ? 'md:grid-cols-2' : ''}`}>
              {p.levels && (
                <StatCard title="What level they hire at" subtitle={`Share of the ${formatCount(p.levels.stated)} roles that state a level (of ${formatCount(p.openRoles)})`}>
                  <ColumnChart items={p.levels.items} />
                </StatCard>
              )}
              {p.pay && (
                <StatCard title="What they pay" subtitle={`Typical posted base range, USD. Median of ${formatCount(p.pay.sample)} roles that list pay (of ${formatCount(p.openRoles)})`}>
                  <div className="flex flex-1 flex-col justify-center">
                    <p className="font-hunt text-4xl font-bold text-black md:text-5xl">
                      {formatUsd(p.pay.min)}
                      <span className="mx-1 text-gray-400">&ndash;</span>
                      {formatUsd(p.pay.max)}
                    </p>
                    <p className="mt-3 text-sm leading-6 text-gray-500">
                      Ranges are what {p.name} published on each listing, not offers. Pay varies by team, level and location.
                    </p>
                  </div>
                </StatCard>
              )}
            </div>
          )}

          {/* Teams and places */}
          <div className="mb-10 grid grid-cols-1 gap-6 md:grid-cols-2 md:auto-rows-fr">
            <StatCard title="Open roles by team" subtitle="Share of all open roles">
              <BarList items={p.teams.slice(0, 8).map((t) => ({ label: t.label, percent: t.percent, count: t.count }))} />
            </StatCard>
            <StatCard title="Where they hire" subtitle="Open roles by country">
              <ul className="flex flex-1 flex-col justify-between gap-1">
                {[
                  ...(p.remoteCount > 0 ? [{ code: 'remote', name: 'Remote', count: p.remoteCount, href: placeHref(slugFor('remote', '')) }] : []),
                  ...p.places.slice(0, 7).map((c) => ({ ...c, href: placeHref(slugFor('country', c.code)) })),
                ].map((c) => {
                  const row = (
                    <>
                      <span className="flex-1 truncate font-medium text-gray-900">{c.name}</span>
                      <span className="text-sm tabular-nums text-gray-500">{formatCount(c.count)} open</span>
                    </>
                  )
                  return (
                    <li key={c.code}>
                      {c.href ? (
                        <Link href={c.href} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-orange-50">
                          {row}
                        </Link>
                      ) : (
                        <div className="-mx-2 flex items-center gap-3 px-2 py-1.5">{row}</div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </StatCard>
          </div>

          {/* A sample from every team */}
          {p.more.length > 0 && (
            <section aria-labelledby="across-teams">
              <h3 id="across-teams" className="font-hunt mb-1 text-xl font-bold text-black">
                Across the teams
              </h3>
              <p className="mb-4 text-sm text-gray-500">One recent role from each of the other teams hiring at {p.name}.</p>
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {p.more.map((r, i) => (
                  <CompanyRoleCard key={`${r.title}-${r.where}-${i}`} role={r} company={p.name} logo={p.logo} showTeam />
                ))}
              </ul>
              {restCount > 0 && (
                <div className="mt-6 text-center">
                  <Link href={ctaHref(p.slug, 'more-roles', 'company')} className="inline-flex items-center gap-2 font-semibold text-primary hover:underline">
                    + {formatCount(restCount)} more {p.name} roles. See which ones fit you <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              )}
            </section>
          )}

          <p className="mt-8 text-xs text-gray-400">
            Company names and logos belong to their owners. Hunt is not affiliated with or endorsed by {p.name}. Listings come from{' '}
            <a href={p.website ?? `https://${p.domain}`} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-gray-600">
              {p.domain} <ExternalLink className="h-3 w-3" />
            </a>
            .
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-6 py-16 md:px-12">
        {/* Call to action */}
        <section className="mb-14 rounded-2xl bg-black p-8 text-white md:p-10">
          <h2 className="font-hunt mb-3 text-2xl font-bold md:text-3xl">Not every {p.name} role fits you. Hunt hides the rest.</h2>
          <ul className="mb-6 space-y-3 text-gray-200">
            <li className="flex gap-3">
              <Check className="mt-1 h-4 w-4 shrink-0 text-green-400" strokeWidth={3} />
              <span>We read {p.name}&apos;s careers page directly, so you see roles before or without a job board listing.</span>
            </li>
            <li className="flex gap-3">
              <Check className="mt-1 h-4 w-4 shrink-0 text-green-400" strokeWidth={3} />
              <span>We read your resume for level, domain and skills, and match on fit rather than keywords.</span>
            </li>
            <li className="flex gap-3">
              <Check className="mt-1 h-4 w-4 shrink-0 text-green-400" strokeWidth={3} />
              <span>We aim to alert you as soon as {p.name} lists a new match.</span>
            </li>
          </ul>
          <Link
            href={ctaHref(p.slug, 'mid', 'company')}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-8 py-3.5 font-semibold text-white shadow-lg shadow-orange-500/25 transition-colors hover:bg-orange-600"
          >
            Find {p.name} jobs I fit <ArrowRight className="h-4 w-4" />
          </Link>
        </section>

        {/* FAQ */}
        <section aria-labelledby="faq" className="mb-14">
          <h2 id="faq" className="font-hunt mb-6 text-2xl font-bold text-black md:text-3xl">
            Frequently asked questions
          </h2>
          <div className="space-y-6">
            {questions.map((f) => (
              <div key={f.question}>
                <h3 className="font-hunt mb-2 text-lg font-bold text-black">{f.question}</h3>
                <p className="text-lg leading-8 text-gray-700">{f.answer}</p>
              </div>
            ))}
          </div>
        </section>

        {p.others.length > 0 && (
          <section aria-labelledby="others" className="mb-14">
            <h2 id="others" className="font-hunt mb-4 text-xl font-bold text-black">
              Other companies hiring now
            </h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {p.others.map((c) => (
                <li key={c.slug}>
                  <Link
                    href={`/companies/${c.slug}`}
                    className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-3 transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lg hover:shadow-orange-100"
                  >
                    <CompanyLogo name={c.name} src={c.logo} size={32} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-gray-900">{c.name}</span>
                      <span className="block text-xs text-gray-500">{formatCount(c.openRoles)} open</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {p.teams.some((t) => t.href) && (
          <section aria-labelledby="by-team">
            <h2 id="by-team" className="font-hunt mb-4 text-xl font-bold text-black">
              Browse these jobs at every company
            </h2>
            <ul className="flex flex-wrap gap-2">
              {p.teams
                .filter((t) => t.href)
                .map((t) => (
                  <li key={t.label}>
                    <Link
                      href={t.href!}
                      className="inline-block rounded-full border border-gray-200 px-4 py-2 text-sm text-gray-700 transition-colors hover:border-primary hover:text-primary"
                    >
                      {t.label}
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
