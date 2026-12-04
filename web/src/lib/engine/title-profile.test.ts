import { describe, expect, it } from 'vitest'
import {
  familyFromProfile,
  profileFromTitle,
  skillsetFits,
  titlesCompatible,
  type TitleProfile,
} from './title-profile'

describe('profileFromTitle', () => {
  it.each([
    ['Country Manager', 'other', 'generalist'],
    ['City Manager', 'other', 'generalist'],
    ['Regional Manager', 'other', 'generalist'],
    ['General Manager', 'other', 'generalist'],
    ['Managing Director', 'other', 'generalist'],
    ['GM, APAC', 'other', 'generalist'],
    ['CEO', 'other', 'generalist'],
    ['Chief Operating Officer', 'other', 'generalist'],
    ['Director of Operations', 'operations', 'function_manager'],
    ['Head of Operations', 'operations', 'function_manager'],
    ['Ocean Procurement Manager', 'operations', 'function_manager'],
    ['Engineering Manager', 'engineering', 'function_manager'],
    ['Site CTO', 'engineering', 'functional_exec'],
    ['Chief Technology Officer', 'engineering', 'functional_exec'],
    ['Chief Product Officer', 'product', 'functional_exec'],
    ['CFO', 'finance', 'functional_exec'],
    ['Senior Backend Engineer', 'engineering', 'ic'],
    ['Site Manager', 'other', 'generalist'],
    ['Cluster Manager', 'other', 'generalist'],
    ['Territory Manager', 'other', 'generalist'],
    ['Branch Manager', 'other', 'generalist'],
    ['Head of Commercial', 'sales', 'function_manager'],
    ['Commercial Director', 'sales', 'function_manager'],
    ['VP of Product', 'product', 'function_manager'],
    ['Product Manager', 'product', 'ic'],
    ['Account Manager', 'sales', 'ic'],
    ['Community Manager', 'marketing', 'ic'],
  ] as const)('%s → %s %s', (title, family, shape) => {
    expect(profileFromTitle(title)).toMatchObject({ family, shape })
  })

  it.each(['Vice President', 'Director', 'Unit Manager', 'Head', 'Open Application', 'Planner-X7', 'Conseiller juridique senior'])(
    'does not guess the kind of work from "%s"',
    (title) => {
      const p = profileFromTitle(title)
      // Unsure titles are left to the model label and the ranker; they never read as "operations" or a generalist.
      if (p.confidence === 'high') expect(p.family).not.toBe('other')
      else expect(familyFromProfile(p)).toBeNull()
      expect(p.shape).not.toBe('generalist')
    },
  )

  it('maps untitled P&L leadership onto operations so matching can find it', () => {
    expect(familyFromProfile(profileFromTitle('Managing Director'))).toBe('operations')
    expect(familyFromProfile(profileFromTitle('Country Manager'))).toBe('operations')
    expect(familyFromProfile(profileFromTitle('Site CTO'))).toBe('engineering')
  })
})

const targets = (...titles: string[]): TitleProfile[] => titles.map((t) => profileFromTitle(t))

describe('titlesCompatible', () => {
  const ops = targets('Director of Operations', 'Managing Director')

  it('keeps geo and P&L management with operations leadership, without listing each title', () => {
    expect(titlesCompatible(profileFromTitle('General Manager'), ops)).toBe(true)
    expect(titlesCompatible(profileFromTitle('Country Manager'), ops)).toBe(true)
    expect(titlesCompatible(profileFromTitle('City Manager'), ops)).toBe(true)
    expect(titlesCompatible(profileFromTitle('Regional Director'), ops)).toBe(true)
    expect(titlesCompatible(profileFromTitle('Head of Operations'), ops)).toBe(true)
    expect(titlesCompatible(profileFromTitle('Ocean Procurement Manager'), ops)).toBe(true)
    expect(titlesCompatible(profileFromTitle('CEO'), ops)).toBe(true)
    expect(titlesCompatible(profileFromTitle('Vice President'), ops)).toBe(true)
    expect(titlesCompatible(profileFromTitle('Site Manager'), ops)).toBe(true)
    expect(titlesCompatible(profileFromTitle('Cluster Manager'), ops)).toBe(true)
    expect(titlesCompatible(profileFromTitle('Director'), ops)).toBe(true)
  })

  it('drops a different skillset even when both roles manage people', () => {
    expect(titlesCompatible(profileFromTitle('Site CTO'), ops)).toBe(false)
    expect(titlesCompatible(profileFromTitle('Engineering Manager'), ops)).toBe(false)
    expect(titlesCompatible(profileFromTitle('Chief Marketing Officer'), ops)).toBe(false)
    expect(titlesCompatible(profileFromTitle('Head of Marketing'), ops)).toBe(false)
    expect(titlesCompatible(profileFromTitle('VP of Sales'), ops)).toBe(false)
    expect(titlesCompatible(profileFromTitle('Senior Backend Engineer'), ops)).toBe(false)
  })
})

describe('skillsetFits', () => {
  const ops = { families: ['operations'], skills: ['Logistics', 'Excel'] }

  it('lets a generalist through when the posting does not ask for a specialist craft', () => {
    expect(skillsetFits({ family: 'operations' }, ops)).toBe(true)
    expect(skillsetFits({ family: 'operations', requiredSkills: ['Excel', 'Salesforce'] }, ops)).toBe(true)
  })

  it('drops specialist families the candidate has never worked in', () => {
    expect(skillsetFits({ family: 'engineering' }, ops)).toBe(false)
    expect(skillsetFits({ family: 'engineering', requiredSkills: ['Python'] }, ops)).toBe(false)
    expect(skillsetFits({ family: 'engineering' }, { families: ['engineering'], skills: [] })).toBe(true)
  })

  it('requires a listed craft skill on an otherwise operations job', () => {
    expect(skillsetFits({ family: 'operations', requiredSkills: ['Python', 'Kubernetes'] }, ops)).toBe(false)
    expect(skillsetFits({ family: 'operations', requiredSkills: ['Python'] }, { ...ops, skills: ['Python'] })).toBe(true)
  })
})
