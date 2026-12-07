import { describe, expect, it } from 'vitest'
import { embeddingText, embeddingTextHash } from './embedding-text'

const job = { title: 'Accountant', description: 'Prepare accounts. '.repeat(400), location_raw: 'London', skills: ['excel'], seniority: 'mid', role_family: 'finance' }

describe('embeddingText', () => {
  it('describes the job in a few lines and caps the description', () => {
    const text = embeddingText(job, 'Acme')
    expect(text.startsWith('Accountant at Acme\nSeniority: mid\nField: finance\nLocation: London\nSkills: excel\n')).toBe(true)
    expect(text.length).toBeLessThan(3200)
  })
})

describe('embeddingTextHash', () => {
  it('is stable for the same text and moves when any part of the text does', () => {
    const base = embeddingTextHash(embeddingText(job, 'Acme'))
    expect(embeddingTextHash(embeddingText({ ...job }, 'Acme'))).toBe(base)
    expect(embeddingTextHash(embeddingText({ ...job, title: 'Senior Accountant' }, 'Acme'))).not.toBe(base)
    expect(embeddingTextHash(embeddingText({ ...job, skills: ['excel', 'sap'] }, 'Acme'))).not.toBe(base)
    expect(embeddingTextHash(embeddingText(job, 'Other Co'))).not.toBe(base)
  })

  it('ignores text past the part the vector is built from', () => {
    const longer = { ...job, description: `${job.description}extra words that fall past the cap` }
    expect(embeddingTextHash(embeddingText(longer, 'Acme'))).toBe(embeddingTextHash(embeddingText(job, 'Acme')))
  })
})
