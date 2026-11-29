import { logger, schedules } from '@trigger.dev/sdk'
import { backfillLogos } from '@/lib/engine/logo'
import { createServiceClient } from '@/lib/supabase/service'

/** Stores a logo for companies that have open roles but no logo yet (new companies, earlier failures). */
export const backfillCompanyLogos = schedules.task({
  id: 'backfill-company-logos',
  cron: '40 4 * * *',
  maxDuration: 900,
  run: async () => {
    const stats = await backfillLogos(createServiceClient(), { limit: 600 })
    logger.info('Logo backfill finished', { ...stats })
    return stats
  },
})
