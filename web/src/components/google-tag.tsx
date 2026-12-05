import Script from 'next/script'
import { GTM_ID, gtmBootstrap, gtmEnabled } from '@/lib/analytics/gtag'
import { GoogleTagEvents } from './google-tag-events'

/** Loads the GTM snippet on every production page. Conversions fire from GoogleTagEvents / GoogleTagPurchase. */
export function GoogleTag() {
  if (!gtmEnabled()) return null
  return (
    <>
      <Script id="gtm-bootstrap" strategy="afterInteractive">
        {gtmBootstrap(GTM_ID)}
      </Script>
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
