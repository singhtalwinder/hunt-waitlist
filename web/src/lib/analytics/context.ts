export type DeviceKind = 'phone' | 'tablet' | 'desktop'

export interface DeviceInfo {
  device: DeviceKind
  os: string
  browser: string
}

/** Enough of a UA parse for admin breakdowns. Not a full detector. */
export function parseUserAgent(ua: string): DeviceInfo {
  const u = ua || ''
  const os = /iPhone|iPad|iPod/.test(u)
    ? 'iOS'
    : /Android/.test(u)
      ? 'Android'
      : /CrOS/.test(u)
        ? 'Chrome OS'
        : /Mac OS X|Macintosh/.test(u)
          ? 'macOS'
          : /Windows NT/.test(u)
            ? 'Windows'
            : /Linux/.test(u)
              ? 'Linux'
              : 'Other'
  const browser = /Edg\//.test(u)
    ? 'Edge'
    : /OPR\/|Opera/.test(u)
      ? 'Opera'
      : /Firefox\/|FxiOS/.test(u)
        ? 'Firefox'
        : /Chrome\/|CriOS/.test(u)
          ? 'Chrome'
          : /Safari\//.test(u)
            ? 'Safari'
            : 'Other'
  const device: DeviceKind = /iPad|Tablet|PlayBook/.test(u)
    ? 'tablet'
    : /Android/.test(u) && !/Mobile/.test(u)
      ? 'tablet'
      : /Mobi|iPhone|iPod|Android/.test(u)
        ? 'phone'
        : 'desktop'
  return { device, os, browser }
}

export function clientContext(): Record<string, unknown> {
  if (typeof window === 'undefined') return {}
  const ua = navigator.userAgent
  const parsed = parseUserAgent(ua)
  // iPadOS 13+ reports itself as Macintosh; a touch Mac is a tablet.
  const device = parsed.os === 'macOS' && navigator.maxTouchPoints > 1 ? 'tablet' : parsed.device
  return {
    device,
    os: parsed.os,
    browser: parsed.browser,
    language: navigator.language || null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    screen: `${window.screen.width}x${window.screen.height}`,
    pixelRatio: window.devicePixelRatio,
  }
}

function decodeHeader(value: string | null): string | null {
  if (!value) return null
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return value
  }
}

function referrerHost(referer: string | null): string | null {
  if (!referer) return null
  try {
    const host = new URL(referer).host.replace(/^www\./, '')
    return host || null
  } catch {
    return null
  }
}

function compact(input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([, v]) => v != null && v !== ''))
}

/** Geo and UA from the incoming request. Vercel sets the `x-vercel-ip-*` headers at the edge. */
export async function requestContext(): Promise<Record<string, unknown>> {
  try {
    const { headers } = await import('next/headers')
    const h = await headers()
    const ua = h.get('user-agent') ?? ''
    const country = (h.get('x-vercel-ip-country') ?? h.get('cf-ipcountry') ?? '').toUpperCase()
    return compact({
      ...parseUserAgent(ua),
      country: country && country !== 'XX' ? country : null,
      region: h.get('x-vercel-ip-country-region'),
      city: decodeHeader(h.get('x-vercel-ip-city')),
      referrer: referrerHost(h.get('referer')),
    })
  } catch {
    return {}
  }
}
