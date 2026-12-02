import { createHmac, timingSafeEqual } from 'node:crypto'
import { escapeHtml } from '@/lib/email/layout'
import { siteUrl } from '@/lib/env'

function secret(): string {
  const s = process.env.UNSUBSCRIBE_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!s) throw new Error('UNSUBSCRIBE_SECRET or SUPABASE_SERVICE_ROLE_KEY must be set')
  return s
}

const sign = (payload: string) => createHmac('sha256', secret()).update(payload).digest('base64url')

function verify(payload: string, token: string | null): boolean {
  if (!token) return false
  const expected = Buffer.from(sign(payload))
  const given = Buffer.from(token)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

const openPayload = (candidateId: string, kind: string) => `email-open:${candidateId}:${kind}`
const clickPayload = (candidateId: string, kind: string, href: string) => `email-click:${candidateId}:${kind}:${href}`

export function emailOpenUrl(candidateId: string, kind: string): string {
  return `${siteUrl()}/api/email/open?c=${encodeURIComponent(candidateId)}&k=${encodeURIComponent(kind)}&t=${sign(openPayload(candidateId, kind))}`
}

export function emailClickUrl(candidateId: string, kind: string, href: string): string {
  return `${siteUrl()}/api/email/click?c=${encodeURIComponent(candidateId)}&k=${encodeURIComponent(kind)}&u=${encodeURIComponent(href)}&t=${sign(clickPayload(candidateId, kind, href))}`
}

export function verifyEmailOpen(candidateId: string | null, kind: string | null, token: string | null): boolean {
  return !!candidateId && !!kind && verify(openPayload(candidateId, kind), token)
}

export function verifyEmailClick(candidateId: string | null, kind: string | null, href: string | null, token: string | null): boolean {
  return !!candidateId && !!kind && !!href && verify(clickPayload(candidateId, kind, href), token)
}

function skipHref(href: string): boolean {
  const u = href.replace(/&amp;/g, '&')
  if (/^(mailto:|cid:|tel:|#)/i.test(u)) return true
  if (/\/api\/unsubscribe(?:\?|$)/.test(u)) return true
  if (/\/api\/email\/(?:open|click)(?:\?|$)/.test(u)) return true
  return !/^https?:/i.test(u) && !u.startsWith('/')
}

/** Pixel for opens, and every http(s) link (except unsubscribe) rewritten through the click endpoint. */
export function withEmailTracking(html: string, candidateId: string, kind: string): string {
  const wrapped = html.replace(/\bhref=(["'])(.*?)\1/gi, (full, q: string, href: string) => {
    if (skipHref(href)) return full
    const dest = href.replace(/&amp;/g, '&')
    return `href=${q}${escapeHtml(emailClickUrl(candidateId, kind, dest))}${q}`
  })
  const pixel = `<img src="${escapeHtml(emailOpenUrl(candidateId, kind))}" width="1" height="1" alt="" style="display:block;height:1px;width:1px;border:0">`
  return wrapped.includes('</body>') ? wrapped.replace('</body>', `${pixel}</body>`) : wrapped + pixel
}

/** 1×1 transparent GIF. */
export const TRACKING_PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
