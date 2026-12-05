/**
 * Lets the cached marketing pages show the right signed-in/out buttons on the very first paint.
 *
 * The homepage is static, so the server can't know who is looking. Instead of rendering "Get started"
 * and swapping it once the browser has asked Supabase, an inline script in <head> checks for the
 * Supabase session cookie and sets `data-auth="in"` on <html> before anything is painted. CSS then
 * picks which variant shows (`.signed-in-only` / `.signed-out-only` in globals.css).
 *
 * Only a hint: a stale or revoked cookie is corrected by `confirmAuthHint` once the real check returns.
 * The pattern skips the `-code-verifier` cookie, which exists for signed-out people mid-Google-login.
 */
export const AUTH_HINT_SCRIPT = `try{if(/(?:^|;\\s*)sb-[^=;]+-auth-token(?:\\.\\d+)?=/.test(document.cookie))document.documentElement.dataset.auth='in'}catch(e){}`

/** Sync the hint with the verified answer from Supabase. */
export function confirmAuthHint(signedIn: boolean) {
  if (signedIn) document.documentElement.dataset.auth = 'in'
  else delete document.documentElement.dataset.auth
}
