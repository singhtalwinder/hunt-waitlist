import { describe, expect, it } from 'vitest'
import { buildResumePath, resumeFileName } from './resume-file'

describe('resume file names', () => {
  it('round-trips the original name', () => {
    for (const name of ['Talwinder Singh - Resume.pdf', 'CV final (2).PDF', 'résumé 履歴書.pdf']) {
      const path = buildResumePath('user-1', name)
      expect(path).toMatch(/^user-1\/\d+~[A-Za-z0-9_-]+\.pdf$/)
      expect(resumeFileName(path)).toBe(name.replace(/\.pdf$/i, '') + '.pdf')
    }
  })
  it('falls back for paths from before names were kept', () => {
    expect(resumeFileName('user-1/1764500000000.pdf')).toBe('Resume.pdf')
  })
  it('keeps very long names within a safe key length', () => {
    expect(buildResumePath('u', 'a'.repeat(400) + '.pdf').length).toBeLessThan(300)
  })
})
