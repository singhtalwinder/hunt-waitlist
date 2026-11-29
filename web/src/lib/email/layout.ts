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
