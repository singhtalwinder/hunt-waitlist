import { NextResponse, type NextRequest } from 'next/server'
import { track } from '@/lib/analytics/track'
import { verifyEmailClick } from '@/lib/digest/email-track'
import { siteUrl } from '@/lib/env'
import { createServiceClient } from '@/lib/supabase/service'

function safeDest(raw: string | null): string | null {
  if (!raw) return null
  try {
    const url = raw.startsWith('/') ? new URL(raw, siteUrl()) : new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.toString()
  } catch {
    return null
  }
}

/** Click wrapper. Invalid tokens go home rather than following an unsigned destination. */
export async function GET(req: NextRequest) {
  const c = req.nextUrl.searchParams.get('c')
  const k = req.nextUrl.searchParams.get('k')
  const u = req.nextUrl.searchParams.get('u')
  const dest = safeDest(u)
  if (!dest || !verifyEmailClick(c, k, u, req.nextUrl.searchParams.get('t'))) {
    return NextResponse.redirect(siteUrl(), 302)
  }
  const db = createServiceClient()
  const { data } = await db.from('candidates').select('user_id').eq('id', c!).maybeSingle()
  if (data?.user_id) await track(db, { name: 'email_clicked', userId: data.user_id, properties: { kind: k, url: dest } })
  return NextResponse.redirect(dest, 302)
}
