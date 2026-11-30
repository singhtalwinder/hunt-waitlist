import { CompanyLogo } from '@/components/marketing/company-logo'
import { RelativeTime } from '@/components/marketing/relative-time'
import { BarList, ColumnChart, WorldMap } from '@/components/marketing/role-charts'
import { StatCard } from '@/components/marketing/stat-card'
import { formatCount, formatUsd, type RoleStats } from '@/lib/roles/stats'

const LEVEL_SHORT: Record<string, string> = { 'Mid-level': 'Mid', Principal: 'Princ.', Director: 'Dir.', Executive: 'Exec.' }

/** The live "jobs right now" block shared by the role pages and the location pages. */
export function LiveStats({
  heading,
  summary,
  stats,
  hiring,
  skillsFor,
  showMap = true,
}: {
  heading: string
  summary: string
  stats: RoleStats
  /** Completes "Well-known employers hiring ...". */
  hiring: string
  /** Completes "Share of open ... roles that mention each". */
  skillsFor: string
  /** The world map is pointless on a page that is already about one city or country. */
  showMap?: boolean
}) {
  return (
    <section aria-labelledby="live-heading" className="border-y border-gray-100 bg-gray-50 px-6 py-12 md:px-12">
      <div className="mx-auto max-w-5xl">
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-500" />
          </span>
          <h2 id="live-heading" className="font-hunt text-2xl font-bold text-black">
            {heading}
          </h2>
          <p className="text-sm text-gray-500">
            Newest found <RelativeTime iso={stats.newestAt} />
          </p>
        </div>
        <p className="mb-7 max-w-3xl text-pretty text-lg leading-8 text-gray-700">{summary}</p>

        <dl className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            { label: 'Open roles', value: formatCount(stats.openRoles), hint: 'active listings' },
            { label: 'Companies hiring', value: formatCount(stats.companies), hint: 'with open roles' },
            { label: 'Posted this week', value: formatCount(stats.newThisWeek), hint: 'in the last 7 days' },
            stats.salary
              ? { label: 'Typical posted pay', value: `${formatUsd(stats.salary.min)}\u2013${formatUsd(stats.salary.max)}`, hint: `USD, median of ${stats.salary.sample} roles` }
              : { label: 'Remote', value: stats.remotePercent === null ? 'n/a' : `${stats.remotePercent}%`, hint: 'of roles that state it' },
          ].map((c) => (
            <div key={c.label} className="flex min-w-0 flex-col gap-1 rounded-2xl border border-gray-200 bg-white px-4 py-5 sm:px-5">
              <dt className="text-sm text-gray-500">{c.label}</dt>
              <dd className="font-hunt text-2xl font-bold leading-tight text-black sm:whitespace-nowrap sm:text-3xl">{c.value}</dd>
              <dd className="text-xs text-gray-400">{c.hint}</dd>
            </div>
          ))}
        </dl>

        <div className="mb-6 grid grid-cols-1 gap-6 md:grid-cols-2 md:auto-rows-fr">
          {stats.topCompanies.length > 0 && (
            <StatCard title="Most popular companies" subtitle={`Well-known employers hiring ${hiring}`}>
              <ul className="flex flex-1 flex-col justify-between gap-2">
                {stats.topCompanies.map((c) => (
                  <li key={c.domain} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-0.5 transition-colors hover:bg-orange-50">
                    <CompanyLogo name={c.name} src={c.logo} size={36} />
                    <span className="flex-1 truncate font-medium text-gray-900">{c.name}</span>
                    <span className="text-sm tabular-nums text-gray-500">{formatCount(c.openRoles)} open</span>
                  </li>
                ))}
              </ul>
            </StatCard>
          )}
          {showMap && stats.topCountries.length > 0 && (
            <StatCard title="Where the jobs are" subtitle="Share of open roles by country">
              <WorldMap percents={stats.countryPercents} counts={stats.countryCounts} top={stats.topCountries} />
            </StatCard>
          )}
          {stats.seniority && (
            <StatCard title="Levels" subtitle="Share of roles that state a level">
              <ColumnChart items={stats.seniority.map((l) => ({ ...l, short: LEVEL_SHORT[l.label] }))} />
            </StatCard>
          )}
          {stats.topSkills.length > 0 && (
            <StatCard title="Most requested skills" subtitle={`Share of open ${skillsFor} roles that mention each`}>
              <BarList items={stats.topSkills.map((sk) => ({ label: sk.name, percent: sk.percent, count: sk.count }))} />
            </StatCard>
          )}
        </div>

        {stats.recent.length > 0 && (
          <section aria-labelledby="recent-heading" className="rounded-2xl border border-gray-200 bg-white p-6">
            <h3 id="recent-heading" className="font-hunt mb-4 text-lg font-bold text-black">
              Recently listed
            </h3>
            <ul className="divide-y divide-gray-100">
              {stats.recent.map((r) => (
                <li key={`${r.domain}-${r.title}`} className="flex items-center gap-4 py-3">
                  <CompanyLogo name={r.company} src={r.logo} size={40} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-gray-900">{r.title}</p>
                    <p className="truncate text-sm text-gray-500">
                      {r.company}
                      {r.where ? ` \u00b7 ${r.where}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm text-gray-400">
                    {r.atKind === 'posted' ? 'Posted ' : 'Found '}
                    <RelativeTime iso={r.at} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="mt-6 text-xs text-gray-400">
          Company names and logos belong to their owners. Hunt is not affiliated with them. Pay figures are medians of posted USD ranges.
        </p>
      </div>
    </section>
  )
}
