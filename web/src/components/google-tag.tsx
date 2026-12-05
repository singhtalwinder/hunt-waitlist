import { GTM_ID, gtmBootstrap, gtmEnabled } from '@/lib/analytics/gtag'
import { GoogleTagEvents } from './google-tag-events'

/**
 * GTM bootstrap as a raw <script> in <head>. next/script (afterInteractive) only injects after
 * hydration, so Google Ads' tag check and Tag Assistant never see it in the page HTML.
 */
export function GoogleTagHead() {
  if (!gtmEnabled()) return null
  return <script id="gtm-bootstrap" dangerouslySetInnerHTML={{ __html: gtmBootstrap(GTM_ID) }} />
}

/** <noscript> fallback plus the conversion events. Render right after <body> opens. */
export function GoogleTag() {
  if (!gtmEnabled()) return null
  return (
    <>
      <noscript>
        <iframe
          src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
          height="0"
          width="0"
          style={{ display: 'none', visibility: 'hidden' }}
          title="Google Tag Manager"
        />
      </noscript>
      <GoogleTagEvents />
    </>
  )
}
