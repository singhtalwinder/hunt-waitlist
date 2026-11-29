import { createHmac, timingSafeEqual } from 'node:crypto'
import { siteUrl } from '@/lib/env'

function secret(): string {
  const s = process.env.UNSUBSCRIBE_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!s) throw new Error('UNSUBSCRIBE_SECRET or SUPABASE_SERVICE_ROLE_KEY must be set')
  return s
}

const sign = (candidateId: string) => createHmac('sha256', secret()).update(`unsubscribe:${candidateId}`).digest('base64url')

/** Signed so an unsubscribe link works without logging in but can't be forged for someone else. */
export function unsubscribeUrl(candidateId: string): string {
  return `${siteUrl()}/api/unsubscribe?c=${candidateId}&t=${sign(candidateId)}`
}

export function verifyUnsubscribe(candidateId: string | null, token: string | null): boolean {
  if (!candidateId || !token) return false
  const expected = Buffer.from(sign(candidateId))
  const given = Buffer.from(token)
  return expected.length === given.length && timingSafeEqual(expected, given)
}
