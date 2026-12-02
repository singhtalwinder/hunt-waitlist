import { BreakdownTable } from '@/components/admin/breakdown'
import { Stat } from '@/components/admin/ui'
import { tally, type TallyRow } from '@/lib/analytics/breakdown'
import { loadTrackedEvents } from '@/lib/analytics/load'
import { parseRange, rangeSince } from '@/lib/analytics/range'
import { countryLabel } from '@/lib/candidate/countries'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

function named(rows: TallyRow[], lookup: (code: string) => string | null = () => null): TallyRow[] {
  return rows.map((r) => ({ ...r, label: lookup(r.label) ?? r.label }))
}

export default async function TrackingPlacesPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  const range = parseRange((await searchParams).range)
  const events = await loadTrackedEvents(createServiceClient(), rangeSince(range))
  const sessions = events.filter((e) => e.name === 'session_started')
  const rows = sessions.length ? sessions : events
  const countries = named(tally(rows, 'country'), countryLabel)
  const cities = tally(rows, 'city')
  const regions = tally(rows, 'region')
  const timezones = tally(rows, 'timezone')
  const languages = tally(rows, 'language')
  const referrers = tally(rows, 'referrer')
  const people = new Set(rows.map((e) => e.user_id).filter(Boolean)).size
  const knownCountries = countries.filter((c) => c.label !== 'Unknown')

  return (
    <>
      <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Countries" value={knownCountries.length} hint={people ? `${people} people` : undefined} />
        <Stat label="Top country" value={knownCountries[0]?.label ?? '—'} hint={knownCountries[0] ? `${knownCountries[0].users} people` : 'From the request IP on Vercel'} />
        <Stat label="Timezones" value={timezones.filter((t) => t.label !== 'Unknown').length} />
        <Stat label="Languages" value={languages.filter((l) => l.label !== 'Unknown').length} />
      </div>
      <div className="grid gap-8 lg:grid-cols-2">
        <BreakdownTable title="Country" rows={countries} />
        <BreakdownTable title="City" rows={cities} />
        <BreakdownTable title="Region" rows={regions} />
        <BreakdownTable title="Timezone" rows={timezones} />
        <BreakdownTable title="Language" rows={languages} />
        <BreakdownTable title="Referrer" rows={referrers} />
      </div>
    </>
  )
}
