import { describe, expect, it } from 'vitest'
import { emptyJob } from '../types'
import { learnLinkRule } from './learn'

const page = (links: string[]) => `<html><body><nav><a href="/about">About us</a><a href="/vacatures">All vacancies</a></nav><ul>${links.map((l) => `<li><a href="${l}">Medewerker ${l.split('/').pop()}</a></li>`).join('')}</ul></body></html>`
const jobs = (paths: string[]) => paths.map((p) => emptyJob({ url: `https://acme.nl${p}`, title: 'Medewerker', location: null }))

describe('learnLinkRule', () => {
  it('finds a path rule that reproduces the model’s list', () => {
    const paths = ['/vacatures/vacature/101', '/vacatures/vacature/102', '/vacatures/vacature/103', '/vacatures/vacature/104']
    expect(learnLinkRule(page(paths), 'https://acme.nl/vacatures', jobs(paths))).toEqual({ jobPathPrefix: '/vacatures/vacature' })
  })

  it('adds an id rule when the prefix also catches pages that are not postings', () => {
    const paths = ['/werk/1001', '/werk/1002', '/werk/1003']
    const html = page([...paths, '/werk/filters', '/werk/regios'])
    expect(learnLinkRule(html, 'https://acme.nl/werk', jobs(paths))).toEqual({ jobPathPrefix: '/werk', jobSlugPattern: '\\d{3,}' })
  })

  it('gives up when no rule fits or the model found too few jobs', () => {
    const scattered = ['/a/one-job', '/b/two-job', '/c/three-job', '/d/four-job']
    expect(learnLinkRule(page(scattered), 'https://acme.nl/', jobs(scattered))).toBeNull()
    expect(learnLinkRule(page(['/vacatures/x/1']), 'https://acme.nl/', jobs(['/vacatures/x/1']))).toBeNull()
  })
})
