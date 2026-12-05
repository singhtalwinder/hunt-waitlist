import { describe, expect, it, vi } from 'vitest'
import { chunk, IN_FILTER_CHUNK, selectIn } from './paginate'

describe('chunk', () => {
  it('splits into full groups and a remainder', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunk([], 10)).toEqual([])
  })
})

describe('selectIn', () => {
  it('skips the query when there is nothing to fetch', async () => {
    const query = vi.fn()
    expect(await selectIn([], query)).toEqual([])
    expect(query).not.toHaveBeenCalled()
  })

  it('fetches one page per id chunk and concatenates', async () => {
    const query = vi.fn(async (ids: string[]) => ({ data: ids.map((id) => ({ id })), error: null }))
    const ids = Array.from({ length: IN_FILTER_CHUNK + 3 }, (_, i) => `id-${i}`)
    const rows = await selectIn(ids, query)
    expect(query).toHaveBeenCalledTimes(2)
    expect(query.mock.calls[0][0]).toHaveLength(IN_FILTER_CHUNK)
    expect(query.mock.calls[1][0]).toEqual(ids.slice(IN_FILTER_CHUNK))
    expect(rows.map((r) => r.id)).toEqual(ids)
  })

  it('throws the first PostgREST error instead of swallowing it', async () => {
    await expect(
      selectIn(['a', 'b'], async () => ({ data: null, error: { message: 'Warp: Request headers too large' } })),
    ).rejects.toEqual({ message: 'Warp: Request headers too large' })
  })
})
