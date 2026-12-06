import { describe, expect, it } from 'vitest'
import { ashbyLogoUrls, boardPageUrls, logoUrlsFromBoardPage, parseWorkableAccount } from './board-logo'

describe('logos on a board page', () => {
  it('takes the logo a Greenhouse customer uploaded, not the vendor icon', () => {
    const html = `<link rel="apple-touch-icon" href="/apple-touch-icon.png">
      <meta property="og:image" content="https://s8-recruiting.cdn.greenhouse.io/external_greenhouse_job_boards/logos/400/100/100/original/Acme_logo.png?1792702413">
      <img src="https://s8-recruiting.cdn.greenhouse.io/external_greenhouse_job_boards/logos/400/100/100/original/Acme_logo.png?1792702413">`
    expect(logoUrlsFromBoardPage('greenhouse', html)).toEqual(['https://s8-recruiting.cdn.greenhouse.io/external_greenhouse_job_boards/logos/400/100/100/original/Acme_logo.png?1792702413'])
  })

  it('keeps parentheses that are part of the uploaded file name, but stops at the one closing a CSS url()', () => {
    const file = 'https://s3-recruiting.cdn.greenhouse.io/external_greenhouse_job_boards/logos/400/157/100/original/Teneo_Logo_(Full_Color)_(3).png?1710450761'
    expect(logoUrlsFromBoardPage('greenhouse', `<img src="${file}">`)).toEqual([file])
    expect(logoUrlsFromBoardPage('greenhouse', `<div style="background:url(${file})">`)).toEqual([file])
  })

  it('finds nothing on a Greenhouse board that has only the default icon', () => {
    expect(logoUrlsFromBoardPage('greenhouse', '<link rel="icon" href="https://job-boards.greenhouse.io/favicon.ico">')).toEqual([])
  })

  it('takes a Personio customer logo and ignores the vendor favicon', () => {
    const html = `<link rel="icon" href="https://assets.cdn.personio.de/rebrand/favicon.svg">
      <img src="https://assets.cdn.personio.de/logos/282105/social/00bf315c.jpg" alt="Acme">`
    expect(logoUrlsFromBoardPage('personio', html)).toEqual(['https://assets.cdn.personio.de/logos/282105/social/00bf315c.jpg'])
  })

  it('takes a Teamtailor company logo, not the vendor favicon', () => {
    const html = `<img src="https://images.teamtailor-cdn.com/images/s3/teamtailor-production/logotype-v3/image_uploads/4212d857/original.png">
      <link rel="icon" href="https://images.teamtailor-cdn.com/images/s3/teamtailor-production/favicon-v1/x.png">`
    expect(logoUrlsFromBoardPage('teamtailor', html)).toEqual(['https://images.teamtailor-cdn.com/images/s3/teamtailor-production/logotype-v3/image_uploads/4212d857/original.png'])
  })

  it('reads the logo out of HTML-escaped markup', () => {
    const html = '<meta content="https://assets.cdn.personio.de/logos/1/social/a.jpg?x=1&amp;y=2">'
    expect(logoUrlsFromBoardPage('personio', html)).toEqual(['https://assets.cdn.personio.de/logos/1/social/a.jpg?x=1&y=2'])
  })

  it('has no verified place for logos on other vendors, so it takes none', () => {
    expect(logoUrlsFromBoardPage('lever', '<img src="/img/lever-logo-full.svg">')).toEqual([])
  })

  it('knows where each page vendor keeps its board', () => {
    expect(boardPageUrls({ method: 'greenhouse', atsSlug: 'acme' })[0]).toBe('https://job-boards.greenhouse.io/acme')
    expect(boardPageUrls({ method: 'personio', atsSlug: 'acme' })).toEqual(['https://acme.jobs.personio.de/', 'https://acme.jobs.personio.com/'])
    expect(boardPageUrls({ method: 'lever', atsSlug: 'acme' })).toEqual([])
  })
})

describe('vendor records', () => {
  it('reads the logo and website of a Workable account', () => {
    expect(parseWorkableAccount({ logo: 'https://workablehr.s3.amazonaws.com/uploads/account/logo/1/logo', url: 'http://master-works.sa', name: 'x' })).toEqual({
      logo: 'https://workablehr.s3.amazonaws.com/uploads/account/logo/1/logo',
      website: 'http://master-works.sa',
    })
    expect(parseWorkableAccount({ logo: '', url: null })).toEqual({ logo: null, website: null })
    expect(parseWorkableAccount(null)).toEqual({ logo: null, website: null })
  })

  it('reads Ashby theme logos, square first, and skips missing ones', () => {
    const data = { data: { organization: { theme: { logoSquareImageUrl: 'https://app.ashbyhq.com/a.png', logoWordmarkImageUrl: 'https://app.ashbyhq.com/b.png' } } } }
    expect(ashbyLogoUrls(data)).toEqual(['https://app.ashbyhq.com/a.png', 'https://app.ashbyhq.com/b.png'])
    expect(ashbyLogoUrls({ data: { organization: { theme: { logoSquareImageUrl: null, logoWordmarkImageUrl: null } } } })).toEqual([])
    expect(ashbyLogoUrls({ data: { organization: null } })).toEqual([])
  })
})
