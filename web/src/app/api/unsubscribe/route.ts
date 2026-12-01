import { NextResponse, type NextRequest } from 'next/server'
import { verifyUnsubscribe } from '@/lib/digest/unsubscribe'
import { siteUrl } from '@/lib/env'
import { createServiceClient } from '@/lib/supabase/service'

async function unsubscribe(req: NextRequest): Promise<boolean> {
  const c = req.nextUrl.searchParams.get('c')
  if (!verifyUnsubscribe(c, req.nextUrl.searchParams.get('t'))) return false
  const { error } = await createServiceClient().from('candidates').update({ email_frequency: 'off', notify_when_matches: false }).eq('id', c!)
  return !error
}

const page = (title: string, body: string) =>
  new NextResponse(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:480px;margin:80px auto;padding:0 20px;color:#111;line-height:1.6"><h1 style="font-size:22px">${title}</h1><p style="color:#555">${body}</p><p><a href="${siteUrl()}/app/settings" style="color:#FF4500">Email settings →</a></p></body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8' } },
  )

/** Link click from the email footer. GET only confirms: link scanners prefetch URLs and must not unsubscribe anyone. */
export async function GET(req: NextRequest) {
  if (!verifyUnsubscribe(req.nextUrl.searchParams.get('c'), req.nextUrl.searchParams.get('t'))) {
    return page('Link not valid', 'This unsubscribe link is invalid. You can turn the email off in your settings.')
  }
  const action = `${req.nextUrl.pathname}${req.nextUrl.search}`.replace(/"/g, '')
  return page(
    'Unsubscribe from match emails?',
    `<form method="post" action="${action}"><button style="background:#FF4500;color:#fff;border:0;border-radius:999px;padding:10px 18px;font-size:15px;cursor:pointer">Unsubscribe</button></form>`,
  )
}

/** The confirm button above, and RFC 8058 one-click unsubscribe from the List-Unsubscribe header. */
export async function POST(req: NextRequest) {
  return (await unsubscribe(req))
    ? page("You're unsubscribed", "You won't get match emails from us any more, neither the weekly list nor new-match alerts. Your matches are still in the app whenever you want them.")
    : new NextResponse('Invalid link', { status: 400 })
}
