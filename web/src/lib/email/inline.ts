import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { HUNT_MARK_CID, washCid } from './layout'
import { blurredLogoPng, firstLogoPng, logoSources } from './wash'

/**
 * Images packed into the message as `cid:` parts, not hosted URLs. Mail clients (Apple Mail especially) show a
 * question-mark tile for a remote `<img>` they won't fetch — blocked remote content, a localhost site URL from a
 * preview send, Gmail's proxy honouring robots.txt. The pixels travel with the email instead.
 */
export interface InlineImage {
  cid: string
  filename: string
  content: Buffer
  contentType: 'image/png'
}

export const asAttachment = (i: InlineImage) => ({
  filename: i.filename,
  content: i.content,
  contentType: i.contentType,
  contentId: i.cid,
})

const MARK_PATHS = [
  path.join(process.cwd(), 'public', 'email', 'hunt-mark.png'),
  // Trigger.dev additionalFiles copies this next to the worker.
  path.join(process.cwd(), 'email', 'hunt-mark.png'),
]

async function huntMarkPng(): Promise<Buffer> {
  for (const file of MARK_PATHS) {
    try {
      return await readFile(file)
    } catch {
      // try the next place, then the live site
    }
  }
  const res = await fetch('https://hunt.careers/email/hunt-mark.png', { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`Hunt mark missing (${res.status})`)
  return Buffer.from(await res.arrayBuffer())
}

export async function huntMarkImage(): Promise<InlineImage> {
  return { cid: HUNT_MARK_CID, filename: 'hunt-mark.png', content: await huntMarkPng(), contentType: 'image/png' }
}

export async function washImages(
  companies: { id: string; logo_url?: string | null; domain?: string | null; website?: string | null }[],
): Promise<InlineImage[]> {
  const unique = [...new Map(companies.map((c) => [c.id, c])).values()]
  return Promise.all(
    unique.map(async (c) => ({
      cid: washCid(c.id),
      filename: `wash-${c.id}.png`,
      content: await blurredLogoPng(await firstLogoPng(logoSources(c))),
      contentType: 'image/png' as const,
    })),
  )
}
