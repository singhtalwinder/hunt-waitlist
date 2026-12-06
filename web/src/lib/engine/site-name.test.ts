import { describe, expect, it } from 'vitest'
import { siteName } from './site-name'

const page = (title: string, og?: string) => `<html><head><title>${title}</title>${og ? `<meta property="og:site_name" content="${og}">` : ''}</head></html>`

describe('siteName', () => {
  it('takes the title part that matches the domain, umlauts folded', () => {
    expect(siteName(page('Garagentore, Haustüren und Innentüren | Hörmann'), 'hoermann.de', 'Hoermann')).toBe('Hörmann')
    expect(siteName(page('netgo group » Gemeinsam die digitale Zukunft gestalten'), 'netgo.de', 'Netgo')).toBe('netgo group')
  })

  it('never takes a generic title or a bot wall', () => {
    expect(siteName(page('Client Challenge'), 'rossmann.de', 'Rossmann')).toBe('Rossmann')
    expect(siteName(page('Home'), 'rbi.org.in', 'Rbi')).toBe('Rbi')
    expect(siteName(page('Startseite'), 'gs-stahl.de', 'Gs-stahl')).toBe('Gs-stahl')
  })

  it('rejects slogans that do not name the company', () => {
    expect(siteName(page('Supporting your unique breastfeeding journey'), 'breastfeeding.asn.au', 'Breastfeeding')).toBe('Breastfeeding')
    expect(siteName(page('Studienkreis Nachhilfe in der Nähe & online für alle Klassen'), 'studienkreis.de', 'Studienkreis')).toBe('Studienkreis')
  })

  it('keeps a declared site name and short titles', () => {
    expect(siteName(page('Careers and more - Welcome', 'Panini'), 'panini.de', 'Panini')).toBe('Panini')
    expect(siteName(page('Volksbank Stuttgart eG'), 'volksbank-stuttgart.de', 'Volksbank-stuttgart')).toBe('Volksbank Stuttgart eG')
    expect(siteName(page('Which? | Independent reviews'), 'which.co.uk', 'Which')).toBe('Which?')
  })
})
