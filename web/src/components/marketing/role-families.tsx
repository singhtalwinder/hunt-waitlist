import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { ROLE_FAMILY_LABELS } from '@/lib/candidate/profile'
import { ROLE_FAMILIES, type RoleFamily } from '@/lib/engine/classify'
import { rolePageHref } from '@/lib/roles/content'
import { ROLE_FAMILY_ICONS } from './role-family-icons'

export { ROLE_FAMILY_ICONS }

type NamedFamily = Exclude<RoleFamily, 'other'>

const FAMILIES = ROLE_FAMILIES.filter((f): f is NamedFamily => f !== 'other')

/** Homepage catalog of every role family Hunt matches, with a signup CTA. */
export function RoleFamilies() {
  return (
    <section aria-labelledby="role-types-heading" className="border-t border-orange-100 bg-orange-50/50 px-6 py-14 md:px-12 md:py-16">
      <div className="mx-auto max-w-5xl">
        <div className="mb-8 text-center">
          <h2 id="role-types-heading" className="font-hunt text-2xl font-bold text-black md:text-3xl">
            Open roles by type
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-gray-600">
            From software engineering to healthcare, trades and retail. Hunt matches you across all of them.
          </p>
        </div>

        <ul className="grid grid-cols-2 items-stretch gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
          {FAMILIES.map((id) => {
            const Icon = ROLE_FAMILY_ICONS[id]
            const href = rolePageHref(id)
            if (!href) return null
            return (
              <li key={id}>
                <Link
                  href={href}
                  className="flex h-24 items-center gap-3 rounded-2xl border border-orange-100 bg-white px-3.5 py-3 transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lg hover:shadow-orange-100"
                >
                  <span className="shrink-0">
                    <Icon size={28} color="#111111" secondaryColor="#FF4500" secondaryOpacity={0.55} />
                  </span>
                  <span className="text-sm font-medium leading-snug text-gray-900">{ROLE_FAMILY_LABELS[id]}</span>
                </Link>
              </li>
            )
          })}
        </ul>

        <div className="mt-8 text-center">
          <Link
            href="/signup"
            className="inline-flex items-center gap-2 rounded-full bg-primary px-8 py-3.5 font-semibold text-white shadow-lg shadow-orange-500/25 transition-colors hover:bg-orange-600"
          >
            Find your matches <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </section>
  )
}
