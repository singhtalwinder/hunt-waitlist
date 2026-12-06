import { logger, schedules } from '@trigger.dev/sdk'
import { refreshCompanyCountries, refreshCompanyDemand } from '@/lib/engine/discovery/countries'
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

/**
 * Every 3 hours: which employers candidates could be shown, so the wanted ones are scraped every few hours and the rest
 * every few days. A country someone just picked has its employers made due at once.
 */
export const refreshDemand = schedules.task({
  id: 'refresh-company-demand',
  cron: '50 */3 * * *',
  maxDuration: 600,
  run: async () => {
    const stats = await refreshCompanyDemand(createServiceClient())
    logger.info('Company demand refreshed', { ...stats })
    return stats
  },
})
