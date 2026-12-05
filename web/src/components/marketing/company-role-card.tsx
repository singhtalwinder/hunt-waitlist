import type { CompanyRole } from '@/lib/companies/profile'
import { CompanyLogo } from './company-logo'
import { RelativeTime } from './relative-time'

/**
 * One open role at a company. Deliberately not a link: the apply route is Hunt's match flow, and the page
 * around it carries the call to action. Pay shows as plain text, only when the posting states it.
 */
export function CompanyRoleCard({
  role,
  company,
  logo,
  showTeam = false,
}: {
  role: CompanyRole
  company: string
  logo: string
  showTeam?: boolean
}) {
  return (
    <li className="flex items-start gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3.5 shadow-sm">
      <CompanyLogo name={company} src={logo} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="line-clamp-2 font-medium leading-snug text-gray-900">{role.title}</p>
          <span className="shrink-0 whitespace-nowrap pt-0.5 text-xs text-gray-400" title={role.atKind === 'posted' ? 'Posted' : 'Found by Hunt'}>
            <RelativeTime iso={role.at} />
          </span>
        </div>
        <p className="mt-1 truncate text-sm text-gray-500">
          {[showTeam ? role.team : null, role.where, role.pay].filter(Boolean).join(' · ')}
        </p>
      </div>
    </li>
  )
}
