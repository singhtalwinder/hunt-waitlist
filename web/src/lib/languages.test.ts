import { describe, expect, it } from 'vitest'
import { languagesIn } from './languages'

describe('languagesIn', () => {
  it.each([
    ['fluent English', ['english']],
    ['c1 english', ['english']],
    ['advanced written and spoken english', ['english']],
    ['english/french', ['english', 'french']],
    ['Deutsch auf C2-Niveau', ['german']],
    ['sehr gute Deutschkenntnisse', ['german']],
    ['verhandlungssicheres Deutsch', ['german']],
    ['anglais courant', ['english']],
    ['flytande svenska', ['swedish']],
    ['nederlandse taal', ['dutch']],
    ['engels', ['english']],
    ['Mandarin Chinese', ['mandarin']],
    ['日本語', ['japanese']],
    ['native-level German', ['german']],
    ['Lithuanian', ['lithuanian']],
  ])('%s → %j', (phrase, expected) => {
    expect(languagesIn(phrase).sort()).toEqual([...expected].sort())
  })

  it('names nothing for what is not a language', () => {
    expect(languagesIn('local language')).toEqual([])
    expect(languagesIn('Germany office')).toEqual([])
    expect(languagesIn('Thailand and Malaysia')).toEqual([])
    expect(languagesIn('')).toEqual([])
    expect(languagesIn(null)).toEqual([])
  })
})
