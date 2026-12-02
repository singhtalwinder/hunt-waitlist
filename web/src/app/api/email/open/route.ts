import { NextResponse, type NextRequest } from 'next/server'
import { track } from '@/lib/analytics/track'
import { TRACKING_PIXEL, verifyEmailOpen } from '@/lib/digest/email-track'
import { createServiceClient } from '@/lib/supabase/service'

const gif = () =>
  new NextResponse(TRACKING_PIXEL, {
    headers: {
      'content-type': 'image/gif',
      'cache-control': 'no-store, private',
      'content-length': String(TRACKING_PIXEL.length),
    },
  })

/** Open pixel. Always returns the gif so a bad token does not look like a broken image. */
export async function GET(req: NextRequest) {
  const c = req.nextUrl.searchParams.get('c')
  const k = req.nextUrl.searchParams.get('k')
  if (verifyEmailOpen(c, k, req.nextUrl.searchParams.get('t'))) {
    const db = createServiceClient()
    const { data } = await db.from('candidates').select('user_id').eq('id', c!).maybeSingle()
    if (data?.user_id) await track(db, { name: 'email_opened', userId: data.user_id, properties: { kind: k } })
  }
  return gif()
}
