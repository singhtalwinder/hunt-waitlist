import { logger, schedules } from '@trigger.dev/sdk'
import { addCandidates, evaluateCandidate, scanOutboundLinks } from '@/lib/engine/discover'
import { mapLimit } from '@/lib/engine/http'
import { rootDomain } from '@/lib/engine/text'
import { createServiceClient } from '@/lib/supabase/service'

const SCAN_PER_RUN = 150
const EVALUATE_PER_RUN = 100

/** Follows links between companies to find new ones, then evaluates the candidate queue. */
export const discoverCompanies = schedules.task({
  id: 'discover-companies',
  cron: '0 4 * * *',
  machine: 'small-1x',
  maxDuration: 1800,
  run: async () => {
    const db = createServiceClient()

    const { data: toScan, error } = await db
      .from('companies')
      .select('id, domain, website')
      .eq('status', 'active')
      .order('links_scanned_at', { ascending: true, nullsFirst: true })
      .limit(SCAN_PER_RUN)
    if (error) throw error

    const found = new Map<string, string>()
    await mapLimit(toScan ?? [], 6, async (company) => {
      for (const domain of await scanOutboundLinks(db, company)) if (!found.has(domain)) found.set(domain, company.id)
    })
    const added = await addCandidates(
      db,
      [...found.entries()].map(([domain, via]) => ({ domain, via, from: 'outbound_link' as const })),
    )

    const evaluated = await evaluateQueue(db)
    logger.info('Discovery finished', { scanned: toScan?.length ?? 0, newDomains: found.size, added, ...evaluated })
    return { scanned: toScan?.length ?? 0, added, ...evaluated }
  },
})

async function evaluateQueue(db: ReturnType<typeof createServiceClient>) {
  const { data: queue, error } = await db
    .from('companies')
    .select('id')
    .eq('status', 'candidate')
    .is('evaluated_at', null)
    .limit(EVALUATE_PER_RUN)
  if (error) throw error
  const counts = { active: 0, candidate: 0, rejected: 0, failed: 0 }
  const results = await mapLimit(queue ?? [], 6, (c) => evaluateCandidate(db, c.id))
  for (const r of results) {
    if (r.status === 'fulfilled') counts[r.value.status] += 1
    else counts.failed += 1
  }
  return counts
}

type YcCompany = { name: string; website: string; status: string; isHiring: boolean; regions: string[] }

/** Picks up newly listed YC companies hiring in our markets. */
export const discoverYc = schedules.task({
  id: 'discover-yc',
  cron: '0 5 1 * *',
  machine: 'small-1x',
  maxDuration: 900,
  run: async () => {
    const res = await fetch('https://yc-oss.github.io/api/companies/hiring.json')
    if (!res.ok) throw new Error(`YC directory returned ${res.status}`)
    const companies = (await res.json()) as YcCompany[]
    const rows = companies.flatMap((c) => {
      const domain = c.website ? rootDomain(c.website) : null
      const regions = (c.regions ?? []).join('|')
      const region = /United Kingdom/.test(regions) ? 'uk' : /Europe/.test(regions) ? 'eu' : /United States/.test(regions) ? 'us' : null
      if (c.status !== 'Active' || !domain || !region) return []
      return [{ domain, name: c.name, website: c.website, region: region as 'us' | 'uk' | 'eu', from: 'yc' as const }]
    })
    const added = await addCandidates(createServiceClient(), rows)
    return { listed: companies.length, inMarket: rows.length, added }
  },
})
