'use client'

import Link from 'next/link'
import { LATEST_ROLES } from '@/lib/live/latest-roles'
import type { LiveRole } from '@/lib/live/overview'
import { cn } from '@/lib/utils'
import { CompanyLogo } from './company-logo'
import { useCrispLogos } from './crisp-logos'
import { RelativeTime } from './relative-time'

/** Every row goes to account creation for now, tagged so signups from here can be told apart. */
const SIGNUP_HREF = '/signup?utm_source=home&utm_medium=latest-roles&utm_campaign=latest-roles'

/** Latest roles with a sharp logo. Blurry favicons drop the whole row, not just the mark. */
export function LatestRolesList({ roles }: { roles: LiveRole[] }) {
  const { crisp, ready } = useCrispLogos(
    roles.map((r) => r.logo),
    36,
  )
  const shown = ready ? roles.filter((r) => crisp.has(r.logo)).slice(0, LATEST_ROLES) : []
  const columns = [shown.slice(0, 10), shown.slice(10, LATEST_ROLES)]

  if (!roles.length) return null

  return (
    <div
      className={cn('grid grid-cols-1 gap-3 transition-opacity duration-300 md:grid-cols-2 md:gap-x-5', ready ? 'opacity-100' : 'opacity-0')}
    >
      {columns.map(
        (column, i) =>
          column.length > 0 && (
            <ul key={i} className="flex min-w-0 flex-col gap-3 self-start">
              {column.map((r) => {
                const body = (
                  <>
                    <CompanyLogo name={r.company} src={r.logo} size={36} fallback="hidden" />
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
                  </>
                )
                return (
                  <li key={`${r.domain}-${r.title}`}>
                    <Link
                      href={SIGNUP_HREF}
                      className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm transition-colors hover:border-primary/50 hover:bg-orange-50/40"
                    >
                      {body}
                    </Link>
                  </li>
                )
              })}
            </ul>
          ),
      )}
    </div>
  )
}
