import { logger, schedules } from '@trigger.dev/sdk'
import { refreshCompanyCountries } from '@/lib/engine/discovery/countries'
import { createServiceClient } from '@/lib/supabase/service'

/**
 * Keeps each company's country current (from where its roles are, else from its domain) so the market-health page
 * and the evaluation queue's demand boost have something to count by. Daily, ahead of the morning discovery runs.
 */
export const refreshCountries = schedules.task({
  id: 'refresh-company-countries',
  cron: '30 4 * * *',
  maxDuration: 600,
  run: async () => {
    const stats = await refreshCompanyCountries(createServiceClient())
    logger.info('Company countries refreshed', { ...stats })
    return stats
  },
})
