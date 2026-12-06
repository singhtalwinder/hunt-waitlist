import { describe, expect, it } from 'vitest'
import { ACTIONS, actionsFor, pipelineHref, reasonInfo, summarizePipeline, type PipelineRow } from './pipeline'

const rows: PipelineRow[] = [
  { entity: 'companies', bucket: 'live', reason: 'ok', n: 100 },
  { entity: 'companies', bucket: 'live', reason: 'no_jobs', n: 20 },
  { entity: 'companies', bucket: 'pending', reason: 'unevaluated', n: 30 },
  { entity: 'companies', bucket: 'stuck', reason: 'guess', n: 10 },
  { entity: 'companies', bucket: 'stuck', reason: 'unreadable', n: 40 },
  { entity: 'companies', bucket: 'rejected', reason: 'no_source', n: 500 },
  { entity: 'jobs', bucket: 'live', reason: 'embedded', n: 900 },
  { entity: 'jobs', bucket: 'stuck', reason: 'error:duplicate key', n: 3 },
  { entity: 'jobs', bucket: 'excluded', reason: 'out_of_region', n: 70 },
]

describe('summarizePipeline', () => {
  it('counts each bucket for one entity and keeps rejected companies out of the funnel', () => {
    const c = summarizePipeline(rows, 'companies')
    expect(c.live.total).toBe(120)
    expect(c.pending.total).toBe(30)
    expect(c.stuck.total).toBe(50)
    expect(c.out.total).toBe(500)
    expect(c.total).toBe(200)
  })

  it('does not mix companies and jobs', () => {
    const j = summarizePipeline(rows, 'jobs')
    expect(j.live.total).toBe(900)
    expect(j.stuck.total).toBe(3)
    expect(j.out.total).toBe(70)
    expect(j.pending.total).toBe(0)
  })

  it('lists the biggest reason first and links each to its list', () => {
    const stuck = summarizePipeline(rows, 'companies').stuck
    expect(stuck.reasons.map((r) => r.reason)).toEqual(['unreadable', 'guess'])
    expect(stuck.reasons[0].href).toBe('/admin/pipeline?entity=companies&bucket=stuck&reason=unreadable')
    expect(stuck.href).toBe('/admin/pipeline?entity=companies&bucket=stuck')
  })
})

describe('reasonInfo', () => {
  it('shows an enrichment error message', () => {
    expect(reasonInfo('jobs', 'stuck', 'error:upstream request timeout').label).toBe('Enrichment failed: upstream request timeout')
  })

  it('tells a broken scraper (retrying itself) from a paused one (needs a person)', () => {
    expect(reasonInfo('companies', 'pending', 'broken_empty').hint).toContain('retries on its own')
    expect(reasonInfo('companies', 'stuck', 'paused_empty').hint).toContain('needs a person')
  })

  it('falls back to readable text for an unknown code', () => {
    expect(reasonInfo('companies', 'stuck', 'something_new').label).toBe('something new')
  })
})

describe('pipelineHref', () => {
  it('only carries what is set', () => {
    expect(pipelineHref({ entity: 'jobs', bucket: 'pending', q: 'nurse', page: 1 })).toBe('/admin/pipeline?entity=jobs&bucket=pending&q=nurse')
    expect(pipelineHref({ entity: 'jobs', page: 3 })).toBe('/admin/pipeline?entity=jobs&page=3')
  })
})

describe('actionsFor', () => {
  it('only offers actions for the same kind of thing', () => {
    for (const entity of ['companies', 'jobs'] as const) {
      for (const bucket of ['live', 'pending', 'stuck', 'rejected', 'excluded']) {
        for (const id of actionsFor(entity, bucket)) expect(ACTIONS[id].entity).toBe(entity)
      }
    }
  })

  it('lets you push a waiting company to the front of its queue', () => {
    expect(actionsFor('companies', 'pending', 'unevaluated')).toContain('evaluate_first')
    expect(actionsFor('companies', 'pending', 'first_scrape')).toContain('scrape_now')
    expect(actionsFor('jobs', 'pending', 'enrich_backlog')).toContain('enrich_now')
  })

  it('lets you fix the stuck: approve, re-queue or reject a company, retry a failed job', () => {
    expect(actionsFor('companies', 'stuck', 'guess')).toEqual(expect.arrayContaining(['approve', 'requeue', 'reject']))
    expect(actionsFor('companies', 'stuck', 'paused_empty')).toContain('reactivate')
    expect(actionsFor('jobs', 'stuck', 'error:x')).toContain('retry_enrich')
  })
})
