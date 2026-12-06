import { siteUrl } from '@/lib/env'

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Minimal, table-free email shell with inline styles that render in every major client. */
export function emailLayout({ preheader, body, footer }: { preheader: string; body: string; footer?: string }): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hunt</title></head>
<body style="margin:0;padding:0;background:#f6f6f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</span>
<div style="max-width:600px;margin:0 auto;padding:32px 20px;">
  <a href="${siteUrl()}" style="text-decoration:none;color:#111;font-weight:700;font-size:20px;letter-spacing:-0.02em;">hunt<span style="color:#FF4500">.</span></a>
  <div style="margin-top:24px;background:#fff;border:1px solid #e7e5e4;border-radius:14px;padding:28px;">${body}</div>
  <p style="margin:20px 4px 0;font-size:12px;line-height:1.6;color:#78716c;">${footer ?? ''}</p>
</div>
</body></html>`
}

export function button(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;background:#FF4500;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 18px;border-radius:10px;">${escapeHtml(label)}</a>`
}

/** Tailwind grays, as the app uses them (the default shell above is warmer). */
export const gray = { 50: '#f9fafb', 100: '#f3f4f6', 200: '#e5e7eb', 400: '#9ca3af', 500: '#6b7280', 600: '#4b5563', 700: '#374151', 900: '#111827' }
export const FONT_HEADING = "'Plus Jakarta Sans','Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
export const FONT_BODY = "'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

/** Inline Hunt wordmark. `sendEmail` attaches the PNG when the HTML references this. */
export const HUNT_MARK_CID = 'hunt-mark'
export const HUNT_MARK_SRC = `cid:${HUNT_MARK_CID}`
/** Blurred company-logo tile in the matches teaser. */
export const washCid = (companyId: string) => `wash-${companyId}`

/**
 * The app's look in an email: Inter and Plus Jakarta Sans (loaded where the client allows web fonts, otherwise the
 * system stack), neutral grays, and content sitting directly on the page like cards in the app, not boxed in a panel.
 * `logoSrc` defaults to the inline wordmark (`cid:hunt-mark`); pass a URL only for a hosted preview.
 */
export function brandEmailLayout({
  preheader,
  body,
  footer,
  logoSrc = HUNT_MARK_SRC,
}: {
  preheader: string
  body: string
  footer?: string
  logoSrc?: string
}): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hunt</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Plus+Jakarta+Sans:wght@700;800&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:${gray[50]};font-family:${FONT_BODY};color:${gray[900]};-webkit-font-smoothing:antialiased;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</span>
<div style="max-width:560px;margin:0 auto;padding:28px 16px 36px;">
  <a href="${siteUrl()}" style="display:inline-block;text-decoration:none;color:${gray[900]};">${
    logoSrc
      ? `<img src="${escapeHtml(logoSrc)}" height="44" alt="hunt." style="display:block;height:44px;width:auto;border:0">`
      : `<span style="font-family:${FONT_HEADING};font-weight:800;font-size:22px;letter-spacing:-0.02em">hunt<span style="color:#FF4500">.</span></span>`
  }</a>
  <div style="margin-top:22px">${body}</div>
  <p style="margin:26px 2px 0;font-size:12px;line-height:1.6;color:${gray[500]};">${footer ?? ''}</p>
</div>
</body></html>`
}

/** Pill button, as on the site (rounded-full, orange, soft orange shadow). */
export function pillButton(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;background:#FF4500;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:14px 30px;border-radius:999px;box-shadow:0 8px 20px rgba(255,69,0,.25);">${escapeHtml(label)}</a>`
}

/** Footer chrome link. An `<a>`, not a `<button>` — Gmail and Apple Mail ignore buttons. */
export function unsubscribeButton(href: string, label = 'Unsubscribe'): string {
  return `<a href="${escapeHtml(href)}" style="color:${gray[400]};text-decoration:underline;font-size:11px;font-weight:400;">${escapeHtml(label)}</a>`
}

/** Note + tiny unsubscribe / settings chrome. Used on every candidate email. */
export function candidateFooter(unsubscribe: string, note: string): string {
  const settings = `<a href="${escapeHtml(siteUrl())}/app/settings" style="color:${gray[400]};text-decoration:underline;font-size:11px;font-weight:400;">Email settings</a>`
  return `${note}<br><span style="font-size:11px;color:${gray[400]}">${unsubscribeButton(unsubscribe)} · ${settings}</span>`
}

/** RFC 8058 headers so Gmail/Yahoo show their native unsubscribe control and one-click POST works. */
export function unsubscribeHeaders(url: string): Record<string, string> {
  return { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
}

const hasUnsubscribe = (s: string) => /unsubscribe/i.test(s)

/** Adds the footer and a plain-text line when a template forgot them. */
export function ensureUnsubscribe(
  html: string,
  text: string,
  unsubscribe: string,
  note = 'You get this because you signed up to Hunt.',
): { html: string; text: string } {
  const nextHtml = hasUnsubscribe(html)
    ? html
    : html.includes('</body>')
      ? html.replace('</body>', `<p style="margin:26px 2px 0;font-size:12px;line-height:1.6;color:${gray[500]}">${candidateFooter(unsubscribe, note)}</p></body>`)
      : html + candidateFooter(unsubscribe, note)
  const nextText = hasUnsubscribe(text) ? text : `${text.trimEnd()}\n\nUnsubscribe: ${unsubscribe}`
  return { html: nextHtml, text: nextText }
}
