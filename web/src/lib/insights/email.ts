import { postLength, composeUrl } from '@/lib/social/job-tweet'
import { button, emailLayout, escapeHtml } from '@/lib/email/layout'
import type { ReportPayload } from './report-types'

export const cardUrl = (siteUrl: string, p: Pick<ReportPayload, 'kind' | 'key'>, cardId: string, query = ''): string =>
  `${siteUrl.replace(/\/$/, '')}/og/insights/${p.kind}/${p.key}/${cardId}${query}`

/**
 * The draft email: each graphic with a download link, the long post to paste (with an "open in X" button), the
 * thread as an alternative, and a link to review and publish the report page. Nothing is posted automatically.
 */
export function insightsEmail(payload: ReportPayload, o: { siteUrl: string; adminUrl: string | null; published: boolean }) {
  const { kind } = payload
  const subject = `Draft ready: ${payload.title}`
  const hasPage = kind !== 'daily'
  const cards = payload.cards
    .map(
      (c) => `<div style="margin:0 0 22px;">
<img src="${escapeHtml(cardUrl(o.siteUrl, payload, c.id))}" width="560" alt="${escapeHtml(c.title)}" style="display:block;width:100%;max-width:560px;border:1px solid #e7e5e4;border-radius:10px;" />
<p style="margin:6px 0 0;font-size:13px;"><a href="${escapeHtml(cardUrl(o.siteUrl, payload, c.id, '?download=1'))}" style="color:#FF4500;">Download PNG (1600×900)</a></p>
</div>`,
    )
    .join('')
  const thread = payload.x.thread
    .map(
      (t, i) => `<div style="margin:0 0 10px;"><div style="white-space:pre-wrap;background:#f6f6f4;border:1px solid #e7e5e4;border-radius:10px;padding:12px;font-size:14px;line-height:1.45;">${escapeHtml(t)}</div><p style="margin:4px 0 0;font-size:12px;color:#78716c;">Post ${i + 1} · ${postLength(t)} characters · <a href="${escapeHtml(composeUrl(t))}" style="color:#FF4500;">open in X</a></p></div>`,
    )
    .join('')
  const pageNote = hasPage
    ? o.published
      ? '<p style="margin:0 0 16px;font-size:13px;color:#15803d;">The report page is published, so the link in the post works.</p>'
      : '<p style="margin:0 0 16px;font-size:13px;color:#b45309;"><strong>Publish the report page before you post:</strong> the post links to it, and it is still a draft.</p>'
    : ''
  const html = emailLayout({
    preheader: payload.tldr.slice(0, 140),
    body: `<h2 style="margin:0 0 4px;font-size:18px;">${escapeHtml(payload.title)}</h2>
<p style="margin:0 0 16px;font-size:13px;color:#78716c;">${payload.coverage.roles.toLocaleString('en-US')} new roles at ${payload.coverage.employers.toLocaleString('en-US')} employers${payload.theme ? ` · theme: ${escapeHtml(payload.theme)}` : ''}. Review the numbers, then post by hand.</p>
${pageNote}
${o.adminUrl ? button(o.adminUrl, hasPage ? 'Review and publish' : 'View draft') : ''}
<h3 style="margin:26px 0 8px;font-size:15px;">Post (long, needs X Premium) · ${postLength(payload.x.post)} characters</h3>
<div style="white-space:pre-wrap;background:#f6f6f4;border:1px solid #e7e5e4;border-radius:10px;padding:16px;font-size:15px;line-height:1.5;margin-bottom:12px;">${escapeHtml(payload.x.post)}</div>
${button(composeUrl(payload.x.post), 'Open in X')}
<h3 style="margin:26px 0 8px;font-size:15px;">Graphics (attach to the post)</h3>
${cards}
<h3 style="margin:26px 0 8px;font-size:15px;">Or as a thread</h3>
${thread}`,
    footer: 'Drafts are built from the stored report, so the graphics and text always match. Nothing is posted for you.',
  })
  const text = [
    payload.title,
    '',
    payload.x.post,
    '',
    'Graphics:',
    ...payload.cards.map((c) => `${cardUrl(o.siteUrl, payload, c.id, '?download=1')}`),
    '',
    'Thread:',
    ...payload.x.thread.map((t, i) => `${i + 1}. ${t}`),
    o.adminUrl ? `\nReview: ${o.adminUrl}` : '',
  ].join('\n')
  return { subject, html, text }
}
