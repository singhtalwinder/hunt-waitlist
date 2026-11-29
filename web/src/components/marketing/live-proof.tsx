import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import type { LiveOverview } from '@/lib/live/overview'
import { formatCount } from '@/lib/roles/stats'
import { CompanyLogo } from './company-logo'
import { CompanyMap } from './company-map'
import { RelativeTime } from './relative-time'

/** Live demo strip under the hero: real counts, newest role, companies and roles by type. */
export function LiveProof({ overview }: { overview: LiveOverview }) {
  const max = Math.max(1, ...overview.roleCounts.map((r) => r.count))

  return (
    <section aria-labelledby="live-proof-heading" className="border-t border-gray-100 bg-white py-14 md:py-16">
      <div className="mx-auto max-w-5xl px-6 md:px-12">
        <div className="mb-8 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-500" />
          </span>
          <h2 id="live-proof-heading" className="font-hunt text-xl font-bold text-black md:text-2xl">
            Live inside Hunt right now
          </h2>
          {overview.newestAt && (
            <p className="text-sm text-gray-500">
              Newest role found <RelativeTime iso={overview.newestAt} />
            </p>
          )}
        </div>

        <dl className="mb-8 grid grid-cols-3 gap-3 md:gap-4">
          {[
            { label: 'Open roles', value: formatCount(overview.totalRoles) },
            { label: 'Companies hiring', value: formatCount(overview.companies) },
            { label: 'Posted in the last 7 days', value: formatCount(overview.postedThisWeek) },
          ].map((s) => (
            <div key={s.label} className="rounded-2xl border border-gray-200 bg-gray-50 px-3 py-4 text-center md:p-5">
              <dd className="font-hunt text-2xl font-bold text-black md:text-4xl">{s.value}</dd>
              <dt className="mt-1 text-xs text-gray-500 md:text-sm">{s.label}</dt>
            </div>
          ))}
        </dl>

      </div>

      {overview.companyMap.length > 0 && (
        <div className="mx-auto my-10 max-w-[1600px] px-3 md:my-12 md:px-6">
          <div className="mb-5 px-3 text-center md:px-0">
            <h3 className="font-hunt text-lg font-bold text-black md:text-xl">Jobs pulled straight from company career pages</h3>
            <p className="mt-1 text-sm text-gray-500">From household names to small teams you have not heard of. Bigger tiles have more open roles. Hover or tap a tile to see the openings.</p>
          </div>
          <CompanyMap companies={overview.companyMap} />
        </div>
      )}

      <div className="mx-auto max-w-5xl px-6 md:px-12">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-5">
          <div className="min-w-0 md:col-span-3">
            <h3 className="mb-3 font-semibold text-gray-900">Latest roles</h3>
            <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-200 bg-white">
              {overview.recent.map((r) => (
                <li key={`${r.domain}-${r.title}`} className="flex items-center gap-3 px-4 py-3">
                  <CompanyLogo name={r.company} src={r.logo} size={36} />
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
          </div>

          <div className="min-w-0 md:col-span-2">
            <h3 className="mb-3 font-semibold text-gray-900">Open roles by type</h3>
            <ul className="space-y-1.5">
              {overview.roleCounts.map((r) => (
                <li key={r.slug}>
                  <Link
                    href={`/jobs/${r.slug}`}
                    className="group relative flex items-center justify-between overflow-hidden rounded-lg px-3 py-1.5 text-sm transition-colors hover:bg-orange-50"
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 rounded-lg bg-orange-100/70"
                      style={{ width: `${Math.max(3, Math.round((r.count / max) * 100))}%` }}
                    />
                    <span className="relative font-medium text-gray-800 group-hover:text-primary">{r.name}</span>
                    <span className="relative tabular-nums text-gray-600">{formatCount(r.count)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-col items-center gap-2 text-center">
          <a href="#waitlist-form" className="inline-flex items-center gap-2 font-semibold text-primary hover:underline">
            Get the ones that fit you <ArrowRight className="h-4 w-4" />
          </a>
          <p className="text-xs text-gray-400">
            Company names and logos belong to their owners. Hunt is not affiliated with or endorsed by them.
          </p>
        </div>
      </div>
    </section>
  )
}
