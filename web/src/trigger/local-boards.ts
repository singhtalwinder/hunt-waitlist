import { logger, schedules } from '@trigger.dev/sdk'
import { addCandidates } from '@/lib/engine/discover'
import { collectWantedlyBoards, toCandidateInput, wantedlyCandidates } from '@/lib/engine/discovery/local-boards'
import { createServiceClient } from '@/lib/supabase/service'

const SLUGS_PER_RUN = 150

/**
 * Finds Japanese employers from Wantedly's public company pages (the sitemaps list companies with open jobs, and each
 * company page carries the company's own website). Only companies that give a website of their own are added, as
 * ordinary candidates carrying the Wantedly board as a hint; evaluation proves it before they go live. Each run reads a
 * random slice of the sitemap, so over days the whole list is covered without keeping a cursor. Wanted, Naukri,
 * JobStreet and JobsDB block plain HTTP and are not covered.
 */
export const discoverWantedly = schedules.task({
  id: 'discover-wantedly',
  cron: '0 9 * * *',
  maxDuration: 900,
  run: async () => {
    const cursor = { shard: Math.floor(Math.random() * 12), offset: Math.floor(Math.random() * 40) * SLUGS_PER_RUN }
    let { boards } = await collectWantedlyBoards({ cursor, limit: SLUGS_PER_RUN })
    // A random start past the end of the list finds nothing; start from the top instead.
    if (!boards.size) ({ boards } = await collectWantedlyBoards({ limit: SLUGS_PER_RUN }))
    const slugs = [...boards.values()].flatMap((r) => (r.atsSlug ? [r.atsSlug] : []))
    const found = await wantedlyCandidates(slugs, { log: (m) => logger.info(m) })
    const rows = found.map((c) => toCandidateInput({ ...c }, 'wantedly')).filter((r): r is NonNullable<typeof r> => !!r)
    const added = await addCandidates(createServiceClient(), rows)
    const stats = { slugs: slugs.length, withJobs: found.length, withDomain: rows.length, added }
    logger.info('Wantedly discovery finished', stats)
    return stats
  },
})
