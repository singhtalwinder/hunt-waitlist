import { describe, expect, it } from 'vitest'
import { asAttachment, huntMarkImage, washImages } from './inline'
import { HUNT_MARK_CID, washCid } from './layout'

describe('inline email images', () => {
  it('loads the Hunt wordmark as a PNG attachment', async () => {
    const image = await huntMarkImage()
    expect(image.cid).toBe(HUNT_MARK_CID)
    expect(image.contentType).toBe('image/png')
    expect(image.content.toString('hex', 0, 8)).toBe('89504e470d0a1a0a')
    expect(asAttachment(image)).toEqual({
      filename: 'hunt-mark.png',
      content: image.content,
      contentType: 'image/png',
      contentId: HUNT_MARK_CID,
    })
  })

  it('builds one wash per company, even when the same company appears twice', async () => {
    const id = '11111111-1111-4111-8111-111111111111'
    const images = await washImages([
      { id, domain: null },
      { id, domain: null },
    ])
    expect(images).toHaveLength(1)
    expect(images[0].cid).toBe(washCid(id))
    expect(images[0].content.toString('hex', 0, 8)).toBe('89504e470d0a1a0a')
  })
})
