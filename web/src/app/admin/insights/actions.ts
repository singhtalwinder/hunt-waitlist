'use server'

import { revalidatePath } from 'next/cache'
import { tasks } from '@trigger.dev/sdk'
import type { ActionResult } from '@/app/admin/actions'
import { requireAdmin } from '@/lib/auth'
import { isInsightKind, latestComplete, parsePeriodKey } from '@/lib/insights/periods'
import { getReportById, setStatus } from '@/lib/insights/store'
import { createServiceClient } from '@/lib/supabase/service'
import type { insightsGenerate } from '@/trigger/insights'

const ok = (message: string): ActionResult => ({ ok: true, message })
const fail = (message: string): ActionResult => ({ ok: false, message })
const field = (fd: FormData, name: string) => String(fd.get(name) ?? '').trim()

function refreshPublic(kind: string, key: string) {
  revalidatePath('/insights')
  revalidatePath(`/insights/${kind}/${key}`)
  revalidatePath('/insights/feed.xml')
  revalidatePath('/sitemap.xml')
  revalidatePath('/llms.txt')
  revalidatePath('/admin/insights')
  revalidatePath(`/admin/insights/${kind}/${key}`)
}

export async function publishReport(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  const db = createServiceClient()
  const row = await getReportById(db, field(fd, 'id'))
  if (!row) return fail('Report not found')
  if (row.kind === 'daily') return fail('Daily posts have no page to publish')
  await setStatus(db, row.id, 'published')
  refreshPublic(row.kind, row.period_key)
  return ok('Published. The page, RSS feed and sitemap now include it.')
}

export async function unpublishReport(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  const db = createServiceClient()
  const row = await getReportById(db, field(fd, 'id'))
  if (!row) return fail('Report not found')
  await setStatus(db, row.id, 'draft')
  refreshPublic(row.kind, row.period_key)
  return ok('Unpublished. The page now returns 404.')
}

/** Build a report for a period: the latest complete one when the key is blank. Runs in Trigger, since it takes a minute or two. */
export async function generateInsight(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireAdmin()
  if (!process.env.TRIGGER_SECRET_KEY) return fail('TRIGGER_SECRET_KEY is not set on this deployment')
  const kind = field(fd, 'kind')
  if (!isInsightKind(kind)) return fail('Pick a report type')
  const key = field(fd, 'key') || latestComplete(kind, new Date()).key
  if (!parsePeriodKey(kind, key)) return fail(`"${key}" is not a valid ${kind} period`)
  const overwrite = field(fd, 'overwrite') === 'true'
  const notify = field(fd, 'notify') !== 'false'
  const stamp = Math.floor(Date.now() / 60_000)
  const handle = await tasks.trigger<typeof insightsGenerate>(
    'insights-generate',
    { kind, key, overwrite, notify },
    { idempotencyKey: `insights-generate:${kind}:${key}:${overwrite}:${stamp}`, tags: [`insights:${kind}:${key}`] },
  )
  return ok(`Queued ${kind} ${key} (${handle.id}). Refresh in a minute or two.`)
}
