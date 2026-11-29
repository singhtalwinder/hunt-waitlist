/**
 * One-off operations against the linked database, without waiting for a schedule.
 *   npm run ops -- enrich              enrich (and embed, if AI is configured) every pending job
 *   npm run ops -- match <email>       re-run matching for one user
 */
import { embedPending, enrichPending } from '../src/lib/engine/enrich'
import { matchCandidate } from '../src/lib/match/match'
import { createServiceClient } from '../src/lib/supabase/service'

const db = createServiceClient()
const [command, arg] = process.argv.slice(2)

if (command === 'enrich') {
  for (;;) {
    const stats = await enrichPending(db, 1000)
    const embedded = await embedPending(db, 1000)
    console.log(`enriched ${stats.enriched} · described ${stats.described} · failed ${stats.failed} · embedded ${embedded}`)
    if (stats.enriched + stats.failed === 0) break
  }
} else if (command === 'match' && arg) {
  const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 })
  const user = users.users.find((u) => u.email?.toLowerCase() === arg.toLowerCase())
  if (!user) throw new Error(`No user ${arg}`)
  const { data: c } = await db.from('candidates').select('id').eq('user_id', user.id).single()
  if (!c) throw new Error(`${arg} has no candidate profile`)
  console.log(await matchCandidate(db, c.id, { reason: 'manual' }))
} else {
  console.log('usage: npm run ops -- enrich | match <email>')
  process.exit(1)
}
