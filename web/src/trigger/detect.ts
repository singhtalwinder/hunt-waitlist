import { logger, schemaTask, tasks } from '@trigger.dev/sdk'
import { z } from 'zod'
import { aiConfigured } from '@/lib/ai/models'
import { closeBrowser } from '@/lib/engine/browser'
import { detectSource as detect, saveDetection, saveDiscoveredPages } from '@/lib/engine/detect'
import { needsBrowser, type Recipe } from '@/lib/engine/types'
import { createServiceClient } from '@/lib/supabase/service'
import { browserLimit } from './limits'
import type { browserScrape, scrapeCompanyTask } from './scrape'

/** Works out (or re-works out) how to scrape a company, then scrapes it if the recipe changed. */
export const detectSource = schemaTask({
  id: 'detect-source',
  schema: z.object({
    companyId: z.string().uuid(),
    reason: z.enum(['missing', 'broken', 'manual', 'discovery']),
  }),
  machine: 'medium-1x',
  concurrency: browserLimit,
  maxDuration: 600,
  run: async ({ companyId, reason }) => {
    const db = createServiceClient()
    const { data: company, error } = await db
      .from('companies')
      .select('id, name, domain, website, careers_url, status, discovery_hint')
      .eq('id', companyId)
      .single()
    if (error) throw error

    try {
      const report = await detect(
        { name: company.name, domain: company.domain, website: company.website, careersUrl: company.careers_url, hint: company.discovery_hint as Recipe | null },
        { allowBrowser: true, allowLlm: aiConfigured(), allowSlugProbe: true },
      )
      logger.info('Detection finished', { companyId, reason, found: !!report.detection, attempts: report.attempts })

      if (!report.detection) {
        await saveDiscoveredPages(db, companyId, report.discoveredPages)
        await db
          .from('companies')
          .update({
            review_reason: `No scrape source found (${reason}): ${report.attempts.slice(-3).join('; ')}`.slice(0, 500),
            ...(reason === 'missing' ? { health: 'broken' } : {}),
          })
          .eq('id', companyId)
        return { found: false, attempts: report.attempts }
      }

      const { changed } = await saveDetection(db, companyId, report.detection, report.discoveredPages)
      if (changed && company.status === 'active') {
        const payload = { companyId }
        const options = { idempotencyKey: `post-detect:${companyId}:${Math.floor(Date.now() / 60_000)}` }
        if (needsBrowser(report.detection.recipe.method)) {
          await tasks.trigger<typeof browserScrape>('browser-scrape', payload, options)
        } else {
          await tasks.trigger<typeof scrapeCompanyTask>('scrape-company', payload, options)
        }
      }
      return {
        found: true,
        changed,
        method: report.detection.recipe.method,
        confidence: report.detection.confidence,
        jobsFound: report.detection.jobsFound,
        attempts: report.attempts,
      }
    } finally {
      await closeBrowser()
    }
  },
})
