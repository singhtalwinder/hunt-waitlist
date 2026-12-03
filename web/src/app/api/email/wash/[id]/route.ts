import { blurredLogoPng, firstLogoPng, logoSources } from '@/lib/email/wash'
import { createServiceClient } from '@/lib/supabase/service'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** A week at the edge and in mail proxies. Logos rarely change, and a stale colour wash is harmless. */
const CACHE = 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400'

function pngResponse(png: Buffer) {
  return new Response(new Uint8Array(png), {
    headers: {
      'content-type': 'image/png',
      'cache-control': CACHE,
      'content-length': String(png.length),
      // Fetchable by Gmail's image proxy; not a page we want indexed.
      'x-robots-tag': 'noindex',
    },
  })
}

/**
 * A company's logo blurred to a soft colour wash, for the "who is it?" cards in the new-matches email. Only the blurred
 * image is ever served, so this reveals the brand's colour and nothing more. Used as `<img src>` in the email. Also
 * reachable at `/email/wash/<id>.png` (rewritten here) so mail clients aren't blocked by `Disallow: /api/` in robots.txt.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params
  const id = raw.replace(/\.png$/i, '')
  if (!UUID.test(id)) return new Response('Not found', { status: 404 })
  try {
    const { data } = await createServiceClient().from('companies').select('logo_url, domain, website').eq('id', id).maybeSingle()
    // No stored logo still gets a favicon wash when we know the domain, so the card isn't an empty grey tile.
    return pngResponse(await blurredLogoPng(await firstLogoPng(logoSources(data ?? {}))))
  } catch {
    return pngResponse(await blurredLogoPng(null))
  }
}
