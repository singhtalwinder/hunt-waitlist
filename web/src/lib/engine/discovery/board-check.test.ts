import { describe, expect, it } from 'vitest'
import { boardCheckPrompt, describeHomepage, pickSample } from './board-check'

describe('pickSample', () => {
  it('returns every job when there are few', () => {
    expect(pickSample([1, 2, 3])).toEqual([1, 2, 3])
  })

  it('spreads the sample across the list instead of taking the first few', () => {
    expect(pickSample([0, 1, 2, 3, 4, 5, 6, 7], 4)).toEqual([0, 2, 4, 6])
  })
})

describe('describeHomepage', () => {
  it('gives the title, description and the start of the visible text, without scripts or navigation', () => {
    const html = `<html><head><title>Acme | Anvils</title><meta name="description" content="We make anvils."><script>var x = 1</script></head>
      <body><nav>Home Jobs</nav><p>Acme has built anvils since 1902.</p><footer>Legal</footer></body></html>`
    const out = describeHomepage(html)
    expect(out).toContain('Title: Acme | Anvils')
    expect(out).toContain('Description: We make anvils.')
    expect(out).toContain('Acme has built anvils since 1902.')
    expect(out).not.toContain('var x')
    expect(out).not.toContain('Legal')
  })

  it('is empty when the site could not be read', () => {
    expect(describeHomepage(null)).toBe('')
  })
})

describe('boardCheckPrompt', () => {
  const company = { name: 'Mercury', domain: 'mercuryhospital.org', country: 'US', industry: 'healthcare' }

  it('names the company, shows its site and the postings, and warns about shared names', () => {
    const prompt = boardCheckPrompt(company, 'Title: Mercury Hospital', [{ title: 'Nurse', location: 'Ohio', text: 'Join our ward' }], ['Nurse', 'Porter'], 2)
    expect(prompt).toContain('COMPANY: Mercury (mercuryhospital.org), country US, industry healthcare')
    expect(prompt).toContain('Title: Mercury Hospital')
    expect(prompt).toContain('2 postings. Titles: Nurse; Porter')
    expect(prompt).toContain('POSTING 1: Nurse | Ohio')
    expect(prompt).toContain('sharing a word is the usual trap')
  })

  it('says so when the website could not be read', () => {
    expect(boardCheckPrompt(company, '', [], [], 0)).toContain('ITS OWN WEBSITE: (could not be read)')
  })
})
