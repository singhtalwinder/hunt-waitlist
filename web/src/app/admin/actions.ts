'use server'

import { refresh } from 'next/cache'
import { requireAdmin } from '@/lib/auth'
import { DOMAIN_UNVERIFIED, type Update } from '@/lib/db/types'
import { rootDomain } from '@/lib/engine/text'
import { SOURCE_METHODS } from '@/lib/engine/types'
import { createServiceClient } from '@/lib/supabase/service'
import { dispatchDetect, dispatchScrape, dispatchScrapeNow } from '@/lib/trigger/dispatch'

export type ActionResult = { ok: boolean; message: string }

const ok = (message: string): ActionResult => ({ ok: true, message })
const fail = (message: string): ActionResult => ({ ok: false, message })

function field(fd: FormData, name: string): string {
  return String(fd.get(name) ?? '').trim()
}

function triggerReady(): boolean {
  return !!process.env.TRIGGER_SECRET_KEY
}

export async function queueDueScrapes(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  void fd
  await requireAdmin()
  if (!triggerReady()) return fail('TRIGGER_SECRET_KEY is not set on this deployment')
  const handle = await dispatchScrapeNow({ markNeverScraped: true })
  return ok(`Queued a real scrape (${handle.id}). Jobs will appear on the companies list as batches finish.`)
}

export async function rerunScrape(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  if (!triggerReady()) return fail('TRIGGER_SECRET_KEY is not set on this deployment')
  const companyId = field(fd, 'companyId')
  const db = createServiceClient()
  const { data: source } = await db.from('company_sources').select('method').eq('company_id', companyId).maybeSingle()
  const handle = await dispatchScrape(companyId, source?.method ?? null, { dryRun: field(fd, 'dryRun') === 'true' })
  return ok(`Queued run ${handle.id}`)
}

export async function redetect(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  if (!triggerReady()) return fail('TRIGGER_SECRET_KEY is not set on this deployment')
  const handle = await dispatchDetect(field(fd, 'companyId'))
  return ok(`Detection queued (${handle.id})`)
}

export async function setCompanyStatus(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  const companyId = field(fd, 'companyId')
  const status = field(fd, 'status')
  const db = createServiceClient()
  const now = new Date().toISOString()
  const update =
    status === 'active'
      ? { status: 'active', health: 'healthy', consecutive_failures: 0, next_scrape_at: now }
      : status === 'paused'
        ? { status: 'paused', health: 'paused' }
        : status === 'rejected'
          ? { status: 'rejected' }
          : null
  if (!update) return fail('Unknown status')
  const { error } = await db.from('companies').update(update).eq('id', companyId)
  if (error) return fail(error.message)
  refresh()
  return ok(`Company ${status === 'active' ? 'activated' : status}`)
}

export async function updateRecipe(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  const companyId = field(fd, 'companyId')
  const method = field(fd, 'method')
  if (!(SOURCE_METHODS as readonly string[]).includes(method)) return fail('Unknown method')
  let config: Record<string, unknown> = {}
  const rawConfig = field(fd, 'config')
  if (rawConfig) {
    try {
      config = JSON.parse(rawConfig)
    } catch {
      return fail('Config must be valid JSON')
    }
  }
  const db = createServiceClient()
  const { error } = await db.from('company_sources').upsert(
    {
      company_id: companyId,
      method,
      ats_slug: field(fd, 'atsSlug') || null,
      url: field(fd, 'url') || null,
      config: config as never,
      confidence: 1,
      detected_at: new Date().toISOString(),
      failures: 0,
    },
    { onConflict: 'company_id' },
  )
  if (error) return fail(error.message)
  await db
    .from('companies')
    .update({ health: 'healthy', consecutive_failures: 0, next_scrape_at: new Date().toISOString() })
    .eq('id', companyId)
  refresh()
  return ok('Recipe saved; it will run on the next schedule tick')
}

export async function updateCompany(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  const interval = Number(field(fd, 'interval'))
  if (!Number.isInteger(interval) || interval < 1 || interval > 168) return fail('Interval must be 1–168 hours')
  const region = field(fd, 'region')
  if (!['us', 'uk', 'eu', 'other', 'unknown'].includes(region)) return fail('Unknown region')
  const domain = rootDomain(field(fd, 'domain'))
  if (!domain || !domain.includes('.')) return fail('Enter a domain like acme.com')
  const db = createServiceClient()
  const companyId = field(fd, 'companyId')
  const { data: current } = await db.from('companies').select('domain, review_reason').eq('id', companyId).single()
  const update: Update<'companies'> = { name: field(fd, 'name'), careers_url: field(fd, 'careersUrl') || null, scrape_interval_hours: interval, region }
  if (current && current.domain !== domain) {
    update.domain = domain
    update.website = `https://${domain}`
    if (current.review_reason?.startsWith(DOMAIN_UNVERIFIED)) update.review_reason = null
  }
  const { error } = await db.from('companies').update(update).eq('id', companyId)
  if (error) return fail(error.code === '23505' ? `${domain} belongs to another company` : error.message)
  refresh()
  return ok('Saved')
}

export async function reviewCandidate(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  const companyId = field(fd, 'companyId')
  const decision = field(fd, 'decision')
  const db = createServiceClient()
  if (decision === 'reject') {
    await db.from('companies').update({ status: 'rejected', review_reason: 'Rejected by admin' }).eq('id', companyId)
    refresh()
    return ok('Rejected')
  }
  const { data: source } = await db.from('company_sources').select('method').eq('company_id', companyId).maybeSingle()
  await db
    .from('companies')
    .update({ status: 'active', health: 'healthy', review_reason: 'Approved by admin', next_scrape_at: new Date().toISOString() })
    .eq('id', companyId)
  if (!source && triggerReady()) await dispatchDetect(companyId)
  refresh()
  return ok(source ? 'Approved' : 'Approved; detecting a source')
}

export async function addCompany(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  const domain = rootDomain(field(fd, 'domain'))
  if (!domain) return fail('Enter a domain like acme.com')
  const name = field(fd, 'name') || domain.split('.')[0]
  const db = createServiceClient()
  const { data, error } = await db
    .from('companies')
    .upsert({ domain, name, website: `https://${domain}`, status: 'active', discovered_from: 'manual' }, { onConflict: 'domain', ignoreDuplicates: true })
    .select('id')
  if (error) return fail(error.message)
  if (!data?.length) return fail(`${domain} is already tracked`)
  if (triggerReady()) await dispatchDetect(data[0].id)
  refresh()
  return ok(triggerReady() ? `Added ${domain}; detecting its job source` : `Added ${domain}; it will be detected on the next scheduler tick`)
}

export async function resolveQuarantine(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  const db = createServiceClient()
  const id = field(fd, 'id')
  const companyId = field(fd, 'companyId')
  const query = db.from('quarantine').update({ resolved_at: new Date().toISOString() }).is('resolved_at', null)
  const { error } = id ? await query.eq('id', id) : companyId ? await query.eq('company_id', companyId) : await query.not('id', 'is', null)
  if (error) return fail(error.message)
  refresh()
  return ok('Resolved')
}

export async function setRole(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const me = await requireAdmin()
  const userId = field(fd, 'userId')
  const role = field(fd, 'role')
  if (!['user', 'admin'].includes(role)) return fail('Unknown role')
  if (userId === me.id && role !== 'admin') return fail("You can't remove your own admin role")
  const { error } = await createServiceClient().from('profiles').update({ role }).eq('id', userId)
  if (error) return fail(error.message)
  refresh()
  return ok(`Role set to ${role}`)
}
