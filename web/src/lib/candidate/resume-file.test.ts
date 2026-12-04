import { describe, expect, it } from 'vitest'
import { buildResumePath, isPdfBytes, resumeFileName } from './resume-file'

/** Same character set Supabase Storage uses in isValidKey. */
const STORAGE_KEY = /^(\w|\/|!|-|\.|\*|'|\(|\)| |&|\$|@|=|;|:|\+|,|\?)*$/

describe('resume file names', () => {
  it('round-trips the original name', () => {
    for (const name of ['Talwinder Singh - Resume.pdf', 'CV final (2).PDF', 'résumé 履歴書.pdf']) {
      const path = buildResumePath('user-1', name)
      expect(path).toMatch(/^user-1\/\d+-[A-Za-z0-9_-]+\.pdf$/)
      expect(STORAGE_KEY.test(path)).toBe(true)
      expect(resumeFileName(path)).toBe(name.replace(/\.pdf$/i, '') + '.pdf')
    }
  })
  it('falls back for paths from before names were kept', () => {
    expect(resumeFileName('user-1/1764500000000.pdf')).toBe('Resume.pdf')
  })
  it('still reads names from the old tilde separator', () => {
    expect(resumeFileName('user-1/1764500000000~VGFsd2luZGVyIFNpbmdoIC0gUmVzdW1l.pdf')).toBe('Talwinder Singh - Resume.pdf')
  })
  it('keeps very long names within a safe key length', () => {
    expect(buildResumePath('u', 'a'.repeat(400) + '.pdf').length).toBeLessThan(300)
  })
  it('accepts a PDF from its magic bytes, not the name', () => {
    const header = new TextEncoder().encode('%PDF-1.4' + ' '.repeat(200))
    expect(isPdfBytes(header)).toBe(true)
    expect(isPdfBytes(new Uint8Array(50))).toBe(false)
    expect(isPdfBytes(new TextEncoder().encode('PK' + ' '.repeat(200)))).toBe(false)
  })
})
