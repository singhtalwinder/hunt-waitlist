import { describe, expect, it } from 'vitest'
import { brandEmailLayout, candidateFooter, ensureUnsubscribe, HUNT_MARK_SRC, unsubscribeButton, unsubscribeHeaders, washCid } from './layout'

describe('branded layout', () => {
  it('inlines the Hunt wordmark so mail clients do not have to fetch it', () => {
    const html = brandEmailLayout({ preheader: 'Hi', body: '<p>Hi</p>' })
    expect(html).toContain(`src="${HUNT_MARK_SRC}"`)
    expect(html).not.toContain('/email/hunt-mark.png')
  })

  it('names each blurred logo after its company', () => {
    expect(washCid('11111111-1111-4111-8111-111111111111')).toBe('wash-11111111-1111-4111-8111-111111111111')
  })
})

describe('unsubscribe in email', () => {
  it('renders a small text link, not a pill', () => {
    const html = unsubscribeButton('https://hunt.careers/api/unsubscribe?c=1&t=2')
    expect(html).toContain('<a href="https://hunt.careers/api/unsubscribe?c=1&amp;t=2"')
    expect(html).toContain('Unsubscribe')
    expect(html).toContain('font-size:11px')
    expect(html).not.toContain('border-radius:999px')
    expect(html).not.toContain('padding:12px')
  })

  it('puts unsubscribe next to email settings in the footer', () => {
    const html = candidateFooter('https://x/u', 'We email when something new matches.')
    expect(html).toContain('href="https://x/u"')
    expect(html).toContain('/app/settings')
    expect(html).toContain('Unsubscribe</a> · ')
  })

  it('adds a footer when the template left unsubscribe out', () => {
    const { html, text } = ensureUnsubscribe('<body><p>Hi</p></body>', 'Hi', 'https://x/u')
    expect(html).toContain('href="https://x/u"')
    expect(html).toContain('Unsubscribe')
    expect(text).toContain('Unsubscribe: https://x/u')
  })

  it('sets one-click List-Unsubscribe headers', () => {
    expect(unsubscribeHeaders('https://x/u')).toEqual({
      'List-Unsubscribe': '<https://x/u>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    })
  })
})
