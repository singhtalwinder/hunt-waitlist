/**
 * Recognisable employers, most famous first. Used for the landing logo strip and for "most popular companies" on
 * role pages (ranked by this order, not by job volume). Only domains in our database with open roles are shown, so
 * the list can safely name companies we do not (yet) track. Check a company's `domain` is correct before adding it.
 */
export const POPULAR_DOMAINS = [
  'openai.com',
  'stripe.com',
  'anthropic.com',
  'airbnb.com',
  'spotify.com',
  'coinbase.com',
  'figma.com',
  'notion.so',
  'databricks.com',
  'snowflake.com',
  'cloudflare.com',
  'doordash.com',
  'linkedin.com',
  'robinhood.com',
  'canva.com',
  'discord.com',
  'duolingo.com',
  'dropbox.com',
  'asana.com',
  'twilio.com',
  'lyft.com',
  'instacart.com',
  'gitlab.com',
  'servicenow.com',
  'wise.com',
  'ramp.com',
  'brex.com',
  'plaid.com',
  'vercel.com',
  'box.com',
  'zscaler.com',
  'elastic.co',
  'affirm.com',
  'chime.com',
  'monzo.com',
  'mercury.com',
  'n26.com',
  'gusto.com',
  'scale.com',
] as const

export const LOGO_DOMAINS = POPULAR_DOMAINS

/** Favicon-service URL for a company domain. Returns 404 when no icon exists, which the logo component handles. */
export const logoFor = (domain: string, logoUrl?: string | null) =>
  logoUrl || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`
