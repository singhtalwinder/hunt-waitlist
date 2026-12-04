import { AsyncLocalStorage } from 'node:async_hooks'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { ScrapeError } from './errors'

/**
 * Keeps the crawler off private networks. A person can paste any address into "add an employer", and every page the
 * engine reads can link anywhere, so a request must never reach loopback, link-local (cloud metadata at 169.254.169.254),
 * private ranges, or an internal-only name.
 *
 * Two layers:
 *  - Always on (no network): the host as written. `localhost`, internal-only suffixes, single-label names and any IP
 *    literal in a private range are refused. `new URL` has already turned hex/octal/decimal IPv4 spellings into dotted form.
 *  - Strict mode (`withPublicOnly`): also resolves the name and refuses it if ANY answer is private (so `evil.com` pointing
 *    at 127.0.0.1 fails), and follows redirects by hand so every hop is checked. Used for submitted URLs.
 * Not covered: a DNS answer that changes between our check and the connection (rebinding). Strict mode narrows that to a
 * few milliseconds; closing it fully needs a pinned-address dispatcher.
 */

function ipv4Parts(ip: string): number[] | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN))
  return nums.every((n) => n >= 0 && n <= 255) ? nums : null
}

function privateIpv4(ip: string): boolean {
  const p = ipv4Parts(ip)
  if (!p) return true
  const [a, b, c] = p
  return (
    a === 0 || // "this" network
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // IETF protocol assignments, TEST-NET-1
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) || // TEST-NET-2
    (a === 203 && b === 0 && c === 113) || // TEST-NET-3
    a >= 224 // multicast, reserved, broadcast
  )
}

/** Expands an IPv6 literal to eight 16-bit groups, or null when it isn't one. Handles `::` and a trailing dotted IPv4. */
function ipv6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split('%')[0]
  const dotted = s.match(/(\d+\.\d+\.\d+\.\d+)$/)
  if (dotted) {
    const v4 = ipv4Parts(dotted[1])
    if (!v4) return null
    s = `${s.slice(0, -dotted[1].length)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail].map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN))
  return groups.length === 8 && groups.every((g) => g >= 0) ? groups : null
}

function privateIpv6(ip: string): boolean {
  const g = ipv6Groups(ip)
  if (!g) return true
  const first = g[0]
  if (g.every((x) => x === 0) || (g.slice(0, 7).every((x) => x === 0) && g[7] === 1)) return true // :: and ::1
  // IPv4 carried inside IPv6: ::ffff:a.b.c.d (mapped), ::a.b.c.d (compatible), 64:ff9b::/96 (NAT64), 2002::/16 (6to4).
  const embedded = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return privateIpv4(embedded(g[6], g[7]))
  if (first === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return privateIpv4(embedded(g[6], g[7]))
  if (first === 0x2002) return privateIpv4(embedded(g[1], g[2]))
  return (
    (first & 0xfe00) === 0xfc00 || // unique local fc00::/7
    (first & 0xffc0) === 0xfe80 || // link-local fe80::/10
    (first & 0xffc0) === 0xfec0 || // deprecated site-local
    (first & 0xff00) === 0xff00 || // multicast
    (first === 0x2001 && g[1] === 0x0db8) // documentation
  )
}

/** True for an IP literal that is not a public address. Anything unparseable counts as private. */
export function isPrivateIp(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) return privateIpv4(ip)
  if (kind === 6) return privateIpv6(ip)
  return true
}

/** Names that only exist on a local or corporate network. */
const INTERNAL_SUFFIX = /\.(localhost|local|localdomain|internal|intranet|lan|home|home\.arpa|corp|private|onion|arpa)$/i

/** Why a hostname must not be fetched, or null when it looks like a public site. Offline; the name is not resolved. */
export function blockedHostReason(hostname: string): string | null {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host) return 'empty host'
  if (host.includes(':')) return isPrivateIp(host) ? 'private address' : null
  if (/^[\d.]+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return isIP(host) === 4 && !privateIpv4(host) ? null : 'private or malformed address'
  if (host === 'localhost' || INTERNAL_SUFFIX.test(host)) return 'internal host name'
  if (!host.includes('.')) return 'host name has no domain'
  return null
}

/** Offline check on a URL: http(s) only, no credentials, and a host that isn't private. */
export function blockedUrlReason(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return 'not a URL'
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'not an http(s) URL'
  if (u.username || u.password) return 'URL carries credentials'
  return blockedHostReason(u.hostname)
}

const publicOnly = new AsyncLocalStorage<true>()

/** Runs `fn` with strict network checks (DNS answers and every redirect hop are verified) on everything it fetches. */
export function withPublicOnly<T>(fn: () => Promise<T>): Promise<T> {
  return publicOnly.run(true, fn)
}

export const publicOnlyActive = (): boolean => publicOnly.getStore() === true

/** Cached for a minute so a crawl of one site doesn't resolve its name on every request. */
const dnsVerdicts = new Map<string, { at: number; reason: string | null }>()
const DNS_TTL_MS = 60_000

type Resolver = (hostname: string) => Promise<string[]>
const defaultResolver: Resolver = async (hostname) => (await lookup(hostname, { all: true, verbatim: true })).map((a) => a.address)

/** Why this host's DNS answers are unsafe, or null when every address is public. A host that doesn't resolve is refused too. */
export async function dnsBlockedReason(hostname: string, resolve: Resolver = defaultResolver): Promise<string | null> {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (isIP(host)) return isPrivateIp(host) ? 'private address' : null
  const cached = dnsVerdicts.get(host)
  if (cached && Date.now() - cached.at < DNS_TTL_MS) return cached.reason
  let reason: string | null
  try {
    const addresses = await resolve(host)
    reason = !addresses.length ? 'does not resolve' : addresses.some(isPrivateIp) ? 'resolves to a private address' : null
  } catch {
    reason = 'does not resolve'
  }
  if (dnsVerdicts.size > 500) dnsVerdicts.clear()
  dnsVerdicts.set(host, { at: Date.now(), reason })
  return reason
}

/** Throws a non-retryable ScrapeError when the URL must not be fetched. Strict mode also checks DNS. */
export async function assertPublicUrl(url: string, options: { dns?: boolean } = {}): Promise<void> {
  const offline = blockedUrlReason(url)
  if (offline) throw new ScrapeError('config', `Refusing to fetch ${safeHost(url)}: ${offline}`)
  if (options.dns ?? publicOnlyActive()) {
    const dns = await dnsBlockedReason(new URL(url).hostname)
    if (dns) throw new ScrapeError('config', `Refusing to fetch ${safeHost(url)}: ${dns}`)
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return 'that address'
  }
}

/** Test hook. */
export function clearDnsCache(): void {
  dnsVerdicts.clear()
}
