import { BreakdownTable } from '@/components/admin/breakdown'
import { Stat } from '@/components/admin/ui'
import { tally } from '@/lib/analytics/breakdown'
import { loadTrackedEvents } from '@/lib/analytics/load'
import { parseRange, rangeSince } from '@/lib/analytics/range'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

export default async function TrackingDevicesPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  const range = parseRange((await searchParams).range)
  const events = await loadTrackedEvents(createServiceClient(), rangeSince(range))
  const sessions = events.filter((e) => e.name === 'session_started')
  const rows = sessions.length ? sessions : events
  const devices = tally(rows, 'device')
  const oses = tally(rows, 'os')
  const browsers = tally(rows, 'browser')
  const screens = tally(rows, 'screen')
  const people = new Set(rows.map((e) => e.user_id).filter(Boolean)).size
  const phones = devices.find((d) => d.label === 'phone')
  const desktops = devices.find((d) => d.label === 'desktop')

  return (
    <>
      <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Sessions" value={sessions.length || rows.length} hint={people ? `${people} people` : 'Client visits with a device'} />
        <Stat label="Phones" value={phones?.users ?? 0} hint={phones ? `${phones.n} sessions` : undefined} />
        <Stat label="Desktops" value={desktops?.users ?? 0} hint={desktops ? `${desktops.n} sessions` : undefined} />
        <Stat label="Browsers" value={browsers.filter((b) => b.label !== 'Unknown').length} />
      </div>
      <div className="grid gap-8 lg:grid-cols-3">
        <BreakdownTable title="Device" rows={devices} />
        <BreakdownTable title="Operating system" rows={oses} />
        <BreakdownTable title="Browser" rows={browsers} />
        <BreakdownTable title="Screen" rows={screens} empty="Screen size is recorded on client visits." />
      </div>
    </>
  )
}
