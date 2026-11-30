import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const PROTECTED_PREFIXES = ['/app', '/admin']
const AUTH_PAGES = ['/login', '/signup']

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    },
  )

  const path = request.nextUrl.pathname
  const isProtected = PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))

  // Must run on every matched request: it refreshes an expiring session cookie.
  //
  // getUser() is a network round trip to Supabase Auth, and every page and server action repeats it
  // (requireUser). Paying for it here too doubled the auth latency of every click in /app and /admin.
  // So the proxy only reads the session from the cookie (no network unless a refresh is due) and
  // leaves the authoritative check to the page. This redirect is just a shortcut for signed-out
  // visitors, never the gate, so an unverified cookie is fine here. Only `session` is read, never
  // `session.user`, which is the part that must not be trusted.
  //
  // The login/signup bounce below does need a verified user: trusting a revoked cookie there would
  // send people to /app, which would send them straight back to /login, forever.
  let user: { id: string } | null = null
  if (AUTH_PAGES.includes(path)) {
    user = (await supabase.auth.getUser()).data.user
  } else {
    const { data } = await supabase.auth.getSession()
    user = data.session ? { id: 'unverified' } : null
  }

  if (!user && isProtected) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = `?next=${encodeURIComponent(path)}`
    return NextResponse.redirect(url)
  }

  if (user && AUTH_PAGES.includes(path)) {
    const url = request.nextUrl.clone()
    url.pathname = '/app'
    url.search = ''
    return NextResponse.redirect(url)
  }

  return response
}

export const config = {
  matcher: ['/app/:path*', '/admin/:path*', '/login', '/signup', '/auth/:path*'],
}
