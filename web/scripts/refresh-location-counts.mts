/**
 * Rebuilds `job_location_count_cache` one place at a time so the query stays inside the statement timeout.
 *
 *   npm run ops -- ...  (or)  npx tsx --env-file=.env.local scripts/refresh-location-counts.mts
 */
import { CITIES } from '../src/lib/locations/cities'
import { LOCATIONS } from '../src/lib/locations/index'
import { createServiceClient } from '../src/lib/supabase/service'

const db = createServiceClient()

async function call(name: string, args: object | undefined, label: string) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const { error } = args
      ? await db.rpc(name as never, args as never)
      : await db.rpc(name as never)
    if (!error) return
    console.warn(`  ${label} failed (${attempt}): ${error.message}`)
    if (attempt === 4) throw error
    await new Promise((r) => setTimeout(r, 1500 * attempt))
  }
}

const cities = CITIES.map((c) => c.slug)
const countries = [...new Set(LOCATIONS.flatMap((l) => (l.kind === 'country' && l.country ? [l.country] : [])))]
const first = ['new-york', 'san-francisco', 'london', 'berlin', 'remote', 'united-states']
const cityOrder = [...cities].sort((a, b) => Number(first.includes(b)) - Number(first.includes(a)))

let done = 0
for (const city of cityOrder) {
  await call('refresh_city_location_count', { p_city: city }, city)
  done++
  if (done % 20 === 0) console.log(`  ${done}/${cityOrder.length} cities`)
}
console.log(`${cityOrder.length} cities`)

for (const code of countries) {
  await call('refresh_country_location_count', { p_country: code }, code)
}
console.log(`${countries.length} countries`)

await call('refresh_remote_location_count', undefined, 'remote')
console.log('remote done')
