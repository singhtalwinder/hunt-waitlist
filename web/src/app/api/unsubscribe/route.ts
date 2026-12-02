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
    `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;background:#f9fafb;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#111827">
  <div style="max-width:440px;margin:80px auto;padding:0 20px">
    <a href="${siteUrl()}" style="font-weight:800;font-size:22px;letter-spacing:-0.02em;color:#111827;text-decoration:none">hunt<span style="color:#FF4500">.</span></a>
    <h1 style="margin:28px 0 10px;font-size:22px;line-height:1.3">${title}</h1>
    <div style="color:#4b5563;line-height:1.6">${body}</div>
    <p style="margin-top:24px"><a href="${siteUrl()}/app/settings" style="color:#FF4500">Email settings →</a></p>
  </div>
</body>
</html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8' } },
  )

const unsubButton = (action: string) =>
  `<form method="post" action="${action}"><button type="submit" style="background:#FF4500;color:#fff;border:0;border-radius:999px;padding:12px 22px;font-size:15px;font-weight:600;cursor:pointer">Unsubscribe</button></form>`

/** Link click from the email. GET only confirms: link scanners prefetch URLs and must not unsubscribe anyone. */
export async function GET(req: NextRequest) {
  const c = req.nextUrl.searchParams.get('c')
  const t = req.nextUrl.searchParams.get('t')
  if (!verifyUnsubscribe(c, t)) {
    return page('Link not valid', '<p>This unsubscribe link is invalid. You can turn emails off in your settings.</p>')
  }
  const action = `${req.nextUrl.pathname}${req.nextUrl.search}`.replace(/"/g, '')
  return page('Unsubscribe from Hunt emails?', `${unsubButton(action)}<p style="margin-top:14px">You will stop getting match emails. Your matches stay in the app.</p>`)
}

/** The confirm button above, and RFC 8058 one-click unsubscribe from the List-Unsubscribe header. */
export async function POST(req: NextRequest) {
  return (await unsubscribe(req))
    ? page("You're unsubscribed", "<p>You won't get match emails from us any more, neither the weekly list nor new-match alerts. Your matches are still in the app whenever you want them.</p>")
    : new NextResponse('Invalid link', { status: 400 })
}
