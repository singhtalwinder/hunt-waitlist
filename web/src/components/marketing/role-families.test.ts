import { describe, expect, it } from 'vitest'
import { ROLE_FAMILIES } from '@/lib/engine/classify'
import { ROLE_FAMILY_ICONS } from './role-families'

describe('role family icons', () => {
  it('covers every family except other', () => {
    expect(Object.keys(ROLE_FAMILY_ICONS).sort()).toEqual([...ROLE_FAMILIES.filter((f) => f !== 'other')].sort())
  })
})
