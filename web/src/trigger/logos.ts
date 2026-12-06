import { logger, schedules } from '@trigger.dev/sdk'
import { backfillLogos, upgradeLogos } from '@/lib/engine/logo'
import { createServiceClient } from '@/lib/supabase/service'

/** Stores a logo for companies that have open roles but no logo yet (new companies, earlier failures). */
export const backfillCompanyLogos = schedules.task({
  id: 'backfill-company-logos',
  cron: '40 4 * * *',
  maxDuration: 3600,
  run: async () => {
    const stats = await backfillLogos(createServiceClient(), { limit: 3000 })
    logger.info('Logo backfill finished', { ...stats })
    return stats
  },
})

/** Replaces stored favicons that are too small when the site, Wikidata or the App Store has a sharper mark. */
export const upgradeCompanyLogos = schedules.task({
  id: 'upgrade-company-logos',
  cron: '10 5 * * *',
  maxDuration: 900,
  run: async () => {
    const stats = await upgradeLogos(createServiceClient())
    logger.info('Logo upgrade finished', { ...stats })
    return stats
  },
})
