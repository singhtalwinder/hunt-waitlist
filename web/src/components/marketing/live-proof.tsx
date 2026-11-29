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
    <>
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
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="font-hunt text-lg font-bold text-gray-900 md:text-xl">Latest roles</h3>
            <p className="text-sm text-gray-500">Freshly posted, straight from company career pages</p>
          </div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
            {[overview.recent.slice(0, 10), overview.recent.slice(10, 20)].map(
              (column, i) =>
                column.length > 0 && (
                  <ul key={i} className="min-w-0 divide-y divide-gray-100 self-start rounded-2xl border border-gray-200 bg-white">
                    {column.map((r) => (
                      <li key={`${r.domain}-${r.title}`} className="flex items-center gap-3 px-4 py-3">
                        <CompanyLogo name={r.company} src={r.logo} size={36} />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 font-medium leading-snug text-gray-900 md:line-clamp-1">{r.title}</p>
                          <p className="truncate text-sm text-gray-500">
                            {r.company}
                            {r.where ? ` · ${r.where}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 whitespace-nowrap text-xs text-gray-400" title={r.atKind === 'posted' ? 'Posted' : 'Found by Hunt'}>
                          <RelativeTime iso={r.at} />
                        </span>
                      </li>
                    ))}
                  </ul>
                ),
            )}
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

      {overview.roleCounts.length > 0 && (
      <section aria-labelledby="role-types-heading" className="border-t border-orange-100 bg-orange-50/50 px-6 py-14 md:px-12 md:py-16">
        <div className="mx-auto max-w-5xl">
          <div className="mb-8 text-center">
            <h2 id="role-types-heading" className="font-hunt text-2xl font-bold text-black md:text-3xl">
              Open roles by type
            </h2>
            <p className="mx-auto mt-2 max-w-xl text-gray-600">Pick a category to see who is hiring and what they look for.</p>
          </div>

          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4">
            {overview.roleCounts.map((r) => (
              <li key={r.slug}>
                <Link
                  href={`/jobs/${r.slug}`}
                  className="group flex h-full flex-col justify-between rounded-2xl border border-orange-100 bg-white p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lg hover:shadow-orange-100"
                >
                  <span className="font-medium leading-snug text-gray-900 group-hover:text-primary">{r.name}</span>
                  <span className="mt-4 block">
                    <span className="font-hunt text-2xl font-bold tabular-nums text-black">{formatCount(r.count)}</span>
                    <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-orange-100">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(4, Math.round((r.count / max) * 100))}%` }} />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          <div className="mt-8 text-center">
            <Link href="/jobs" className="inline-flex items-center gap-2 font-semibold text-primary hover:underline">
              See all role guides <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>
      )}
    </>
  )
}
