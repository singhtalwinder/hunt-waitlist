/**
 * Recognisable employers for the landing-page logo strip, in display order.
 * Only domains that exist in our database with open roles are shown, so this list can safely
 * name companies we do not (yet) track. Keep to companies whose domain is correct in `companies`.
 */
export const LOGO_DOMAINS = [
  'stripe.com',
  'openai.com',
  'anthropic.com',
  'databricks.com',
  'cloudflare.com',
  'coinbase.com',
  'airbnb.com',
  'figma.com',
  'notion.so',
  'snowflake.com',
  'doordash.com',
  'gitlab.com',
  'ramp.com',
  'plaid.com',
  'brex.com',
  'robinhood.com',
  'wise.com',
  'spotify.com',
  'canva.com',
  'twilio.com',
  'vercel.com',
  'lyft.com',
  'discord.com',
  'asana.com',
] as const

/** Favicon-service URL for a company domain. Returns 404 when no icon exists, which the logo component handles. */
export const logoFor = (domain: string, logoUrl?: string | null) =>
  logoUrl || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`
