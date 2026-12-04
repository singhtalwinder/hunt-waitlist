import { describe, expect, it, vi } from 'vitest'
import type { ServiceClient } from '@/lib/supabase/service'
import { titleKey } from '../title-profile'
import { cachedTitleProfiles, resolveTitleProfiles } from './label'

/** Just enough of the Supabase client for `title_profiles.select().in()`. */
function fakeDb(rows: Array<{ title_key: string; family: string; shape: string; seniority: string | null; confidence: string }>) {
  const asked: string[][] = []
  const db = {
    from: vi.fn(() => ({
      select: () => ({
        in: async (_col: string, keys: string[]) => {
          asked.push(keys)
          return { data: rows.filter((r) => keys.includes(r.title_key)), error: null }
        },
      }),
    })),
  }
  return { db: db as unknown as ServiceClient, asked }
}

describe('resolveTitleProfiles', () => {
  it('reads titles the rules are sure of without touching the cache', async () => {
    const { db, asked } = fakeDb([])
    const out = await resolveTitleProfiles(db, ['Senior Backend Engineer', 'Country Manager'])
    expect(out.get(titleKey('Senior Backend Engineer'))).toMatchObject({ family: 'engineering', confidence: 'high' })
    expect(out.get(titleKey('Country Manager'))).toMatchObject({ shape: 'generalist', confidence: 'high' })
    expect(asked).toHaveLength(0)
  })

  it('uses the cached label for a title the rules cannot place, keeping a level written in the title', async () => {
    const { db } = fakeDb([{ title_key: 'conseiller juridique senior', family: 'legal', shape: 'ic', seniority: null, confidence: 'high' }])
    const out = await resolveTitleProfiles(db, ['Conseiller juridique senior'])
    expect(out.get('conseiller juridique senior')).toMatchObject({ family: 'legal', confidence: 'high', seniority: 'senior' })
  })

  it('leaves a title nobody has labelled as unsure instead of guessing', async () => {
    const { db } = fakeDb([])
    const out = await resolveTitleProfiles(db, ['Planner-X7'], { label: false })
    expect(out.get(titleKey('Planner-X7'))?.confidence).toBe('low')
  })

  it('survives a cache failure', async () => {
    const db = { from: () => ({ select: () => ({ in: async () => ({ data: null, error: new Error('down') }) }) }) } as unknown as ServiceClient
    const out = await resolveTitleProfiles(db, ['Planner-X7'])
    expect(out.get(titleKey('Planner-X7'))?.confidence).toBe('low')
    expect((await cachedTitleProfiles(db, ['Planner-X7'])).size).toBe(0)
  })
})
