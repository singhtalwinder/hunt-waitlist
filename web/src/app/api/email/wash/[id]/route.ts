import { blurredLogoPng, logoPng } from '@/lib/email/wash'
import { createServiceClient } from '@/lib/supabase/service'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** A week at the edge and in mail proxies. Logos rarely change, and a stale colour wash is harmless. */
const CACHE = 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400'

/**
 * A company's logo blurred to a soft colour wash, for the "who is it?" cards in the new-matches email. Only the blurred
 * image is ever served, so this reveals the brand's colour and nothing more. Used as `<img src>` in the email.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params
  const id = raw.replace(/\.png$/i, '')
  if (!UUID.test(id)) return new Response('Not found', { status: 404 })
  const { data } = await createServiceClient().from('companies').select('logo_url').eq('id', id).maybeSingle()
  // An unknown company or one without a logo still gets a neutral tile, so the email never shows a broken image.
  const png = await blurredLogoPng(await logoPng(data?.logo_url))
  return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png', 'cache-control': CACHE } })
}
