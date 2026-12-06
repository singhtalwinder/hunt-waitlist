/**
 * Puts large employers with their own careers sites (Apple, Google, Amazon, NVIDIA, Microsoft, ...) on their real job
 * source. See `src/lib/engine/discovery/enterprise.ts` for the list and why each one needs it.
 *
 *   npx tsx --env-file=.env.local scripts/enterprise.mts                  dry run: show what would change
 *   npx tsx --env-file=.env.local scripts/enterprise.mts --write          create/update the companies and their sources
 *   npx tsx --env-file=.env.local scripts/enterprise.mts --write --scrape also read each company's jobs now
 *   npx tsx --env-file=.env.local scripts/enterprise.mts --only apple.com,amazon.com
 *
 * Safe to re-run: a company already on the right source is left alone.
 */
import { ENTERPRISE_EMPLOYERS } from '../src/lib/engine/discovery/enterprise'
import { scrapeCompany } from '../src/lib/engine/scrape'
import { createServiceClient } from '../src/lib/supabase/service'

const args = process.argv.slice(2)
const write = args.includes('--write')
const scrape = args.includes('--scrape')
const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : null

const db = createServiceClient()
const now = new Date().toISOString()

console.log(write ? 'WRITING\n' : 'Dry run (add --write to apply)\n')

for (const e of ENTERPRISE_EMPLOYERS) {
  if (only && !only.has(e.domain)) continue
  const { data: company, error } = await db.from('companies').select('id, name, status, industry, logo_url, last_scraped_at').eq('domain', e.domain).maybeSingle()
  if (error) throw error
  const { data: source } = company ? await db.from('company_sources').select('method, ats_slug, config').eq('company_id', company.id).maybeSingle() : { data: null }

  const same =
    !!source &&
    source.method === e.recipe.method &&
    source.ats_slug === (e.recipe.atsSlug ?? null) &&
    JSON.stringify(source.config ?? {}) === JSON.stringify(e.recipe.config ?? {})
  const before = source ? `${source.method}${source.ats_slug ? `:${source.ats_slug}` : ''}` : 'none'
  console.log(`${e.name.padEnd(18)} ${e.domain.padEnd(16)} ${company ? `${company.status}, source ${before}` : 'not tracked'} -> ${e.recipe.method}:${e.recipe.atsSlug}${same && company?.status === 'active' ? ' (already set)' : ''}`)
  // Already on the right source and live: nothing to write. With --scrape, one that was never read still gets its first read.
  const settled = same && company?.status === 'active'
  const needsFirstRead = scrape && !!company && !company.last_scraped_at
  if (!write || (settled && !needsFirstRead)) continue

  let id = company?.id
  if (!id) {
    const { data, error: insertError } = await db
      .from('companies')
      .insert({
        domain: e.domain,
        name: e.name,
        website: `https://${e.domain}`,
        careers_url: e.careersUrl,
        region: e.region,
        country: e.country,
        country_source: 'source',
        discovered_from: 'manual',
        status: 'candidate',
      })
      .select('id')
      .single()
    if (insertError) throw insertError
    id = data.id
  }

  if (!settled) {
    const { error: sourceError } = await db.from('company_sources').upsert(
      {
        company_id: id,
        method: e.recipe.method,
        ats_slug: e.recipe.atsSlug ?? null,
        url: e.recipe.url ?? null,
        config: (e.recipe.config ?? {}) as never,
        confidence: 1,
        detected_at: now,
        failures: 0,
      },
      { onConflict: 'company_id' },
    )
    if (sourceError) throw sourceError

    const { error: updateError } = await db
      .from('companies')
      .update({
        name: e.name,
        careers_url: e.careersUrl,
        region: e.region,
        country: e.country,
        country_source: 'source',
        is_tech: true,
        ...(company?.industry ? {} : { industry: e.industry }),
        status: 'active',
        health: 'healthy',
        consecutive_failures: 0,
        review_reason: 'Curated careers source (see discovery/enterprise.ts)',
        evaluated_at: now,
        next_scrape_at: now,
      })
      .eq('id', id)
    if (updateError) throw updateError
  }

  if (scrape) {
    const started = Date.now()
    const outcome = await scrapeCompany(db, id, { dryRun: false, batchId: `enterprise:${now}` })
    console.log(`  scraped in ${Math.round((Date.now() - started) / 1000)}s: ${outcome.status} · ${outcome.jobsFound} found · ${outcome.jobsNew} new${outcome.errorClass ? ` · ${outcome.errorClass}: ${outcome.error}` : ''}`)
  }
}
process.exit(0)
