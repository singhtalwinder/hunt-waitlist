import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScrapeError } from './errors'
import { httpFetch } from './http'
import { assertPublicUrl, blockedHostReason, blockedUrlReason, clearDnsCache, dnsBlockedReason, isPrivateIp, publicOnlyActive, withPublicOnly } from './ssrf'

describe('isPrivateIp', () => {
  it.each([
    '0.0.0.0', '10.0.0.1', '10.255.255.255', '127.0.0.1', '127.1.2.3', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1',
    '192.0.0.8', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:a9fe:a9fe', '64:ff9b::7f00:1', '2002:7f00:1::1', '2001:db8::1',
    'not an ip',
  ])('treats %s as private', (ip) => expect(isPrivateIp(ip)).toBe(true))

  it.each(['8.8.8.8', '93.184.216.34', '172.15.0.1', '172.32.0.1', '100.63.0.1', '203.0.114.1', '2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:8.8.8.8'])(
    'treats %s as public',
    (ip) => expect(isPrivateIp(ip)).toBe(false),
  )
})

describe('blockedHostReason', () => {
  it.each([
    'localhost', 'LOCALHOST', 'localhost.', 'app.localhost', 'printer.local', 'metadata.google.internal', 'router.lan', 'nas.home.arpa', 'intranet', 'corp', 'db.corp',
    '127.0.0.1', '10.1.2.3', '169.254.169.254', '[::1]', '::1', '0.0.0.0', '192.168.0.10', '[fe80::1]', '', 'singlelabel',
  ])('refuses %s', (host) => expect(blockedHostReason(host)).not.toBeNull())

  it.each(['acme.com', 'careers.acme.co.uk', 'xn--bcher-kva.de', '93.184.216.34', 'acme.com.'])('allows %s', (host) => expect(blockedHostReason(host)).toBeNull())
})

describe('blockedUrlReason', () => {
  it('reads the host the way fetch will, including numeric spellings of loopback', () => {
    for (const url of ['http://2130706433/', 'http://0x7f.0.0.1/', 'http://127.1/', 'http://017700000001/', 'http://[::ffff:7f00:1]/', 'http://localhost:3000/', 'http://user:pw@acme.com/']) {
      expect(blockedUrlReason(url), url).not.toBeNull()
    }
    for (const url of ['file:///etc/passwd', 'ftp://acme.com/', 'javascript:alert(1)', 'not a url']) expect(blockedUrlReason(url), url).not.toBeNull()
    expect(blockedUrlReason('https://acme.com/careers?x=1')).toBeNull()
  })
})

describe('dnsBlockedReason', () => {
  afterEach(() => clearDnsCache())

  it('refuses a name when any answer is private, or when it does not resolve', async () => {
    expect(await dnsBlockedReason('rebind.example', async () => ['93.184.216.34', '127.0.0.1'])).toMatch(/private/)
    expect(await dnsBlockedReason('rebind6.example', async () => ['2606:4700::1111', '::1'])).toMatch(/private/)
    expect(await dnsBlockedReason('gone.example', async () => [])).toMatch(/resolve/)
    expect(
      await dnsBlockedReason('nx.example', async () => {
        throw new Error('ENOTFOUND')
      }),
    ).toMatch(/resolve/)
  })

  it('allows a name that resolves only to public addresses, and caches the answer', async () => {
    const resolve = vi.fn(async () => ['93.184.216.34'])
    expect(await dnsBlockedReason('ok.example', resolve)).toBeNull()
    expect(await dnsBlockedReason('ok.example', resolve)).toBeNull()
    expect(resolve).toHaveBeenCalledTimes(1)
  })

  it('checks IP literals without resolving them', async () => {
    const resolve = vi.fn(async () => ['93.184.216.34'])
    expect(await dnsBlockedReason('127.0.0.1', resolve)).toMatch(/private/)
    expect(await dnsBlockedReason('93.184.216.34', resolve)).toBeNull()
    expect(resolve).not.toHaveBeenCalled()
  })
})

describe('assertPublicUrl and strict mode', () => {
  it('only resolves names in strict mode', async () => {
    expect(publicOnlyActive()).toBe(false)
    await expect(assertPublicUrl('http://10.0.0.5/')).rejects.toBeInstanceOf(ScrapeError)
    await withPublicOnly(async () => {
      expect(publicOnlyActive()).toBe(true)
      await expect(assertPublicUrl('http://10.0.0.5/')).rejects.toThrow(/private/)
    })
    expect(publicOnlyActive()).toBe(false)
  })
})

describe('httpFetch guard', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('never sends a request to a private or internal address', async () => {
    const fetchMock = vi.fn(async () => new Response('secret'))
    vi.stubGlobal('fetch', fetchMock)
    for (const url of ['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://localhost:8080/admin', 'http://[::1]/', 'http://metadata.google.internal/', 'http://10.0.0.1/']) {
      await expect(httpFetch(url, { retries: 0 }), url).rejects.toMatchObject({ errorClass: 'config', retryable: false })
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('still fetches ordinary sites', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('hello', { status: 200 })))
    const res = await httpFetch('https://acme.com/careers', { retries: 0 })
    expect(res.body).toBe('hello')
  })

  it('in strict mode follows redirects by hand and refuses a hop onto a private address', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (url === 'http://93.184.216.34/start') return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } })
      return new Response('metadata', { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    await withPublicOnly(async () => {
      await expect(httpFetch('http://93.184.216.34/start', { retries: 0 })).rejects.toMatchObject({ errorClass: 'config' })
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((fetchMock.mock.calls[0] as unknown[])[1]).toMatchObject({ redirect: 'manual' })
  })

  it('in strict mode follows redirects between public addresses and reports the final URL', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) =>
        String(input) === 'http://93.184.216.34/a' ? new Response(null, { status: 301, headers: { location: '/b' } }) : new Response('done', { status: 200 }),
      ),
    )
    const res = await withPublicOnly(() => httpFetch('http://93.184.216.34/a', { retries: 0 }))
    expect(res).toMatchObject({ body: 'done', url: 'http://93.184.216.34/b' })
  })

  it('in strict mode gives up after too many redirects', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://93.184.216.34/loop' } })))
    await expect(withPublicOnly(() => httpFetch('http://93.184.216.34/loop', { retries: 0 }))).rejects.toThrow(/redirects/)
  })
})
