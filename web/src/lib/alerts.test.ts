import { describe, expect, it } from 'vitest'
import { evaluateHealth, type RunStat } from './alerts'

const stat = (method: string, total: number, ok: number, failed: number, top_error: string | null = null): RunStat => ({
  method,
  total,
  ok,
  soft: total - ok - failed,
  failed,
  top_error,
})

describe('evaluateHealth', () => {
  const base = { activeCompanies: 100, unenrichedJobs: 0, windowHours: 2 }

  it('stays quiet when things are fine, including a few broken companies', () => {
    expect(evaluateHealth({ ...base, stats: [stat('greenhouse', 100, 97, 3, 'http_4xx'), stat('lever', 30, 28, 2)] })).toEqual([])
  })

  it('alerts when the overall failure rate passes 20%', () => {
    const alerts = evaluateHealth({ ...base, stats: [stat('greenhouse', 60, 40, 20, 'network'), stat('html', 40, 25, 15, 'blocked')] })
    expect(alerts.map((a) => a.key)).toContain('failure-rate')
  })

  it('needs enough runs before judging a rate', () => {
    expect(evaluateHealth({ ...base, stats: [stat('greenhouse', 10, 5, 5)] }).map((a) => a.key)).not.toContain('failure-rate')
  })

  it('alerts when a whole method is down', () => {
    const alerts = evaluateHealth({ ...base, stats: [stat('greenhouse', 200, 198, 2), stat('ashby', 12, 0, 12, 'schema_invalid')] })
    expect(alerts.map((a) => a.key)).toEqual(['method-down:ashby'])
  })

  it('alerts when the scheduler stops producing runs', () => {
    expect(evaluateHealth({ ...base, stats: [] }).map((a) => a.key)).toEqual(['scheduler-stalled'])
    expect(evaluateHealth({ ...base, activeCompanies: 0, stats: [] })).toEqual([])
  })

  it('alerts on an enrichment backlog', () => {
    expect(evaluateHealth({ ...base, unenrichedJobs: 9000, stats: [stat('greenhouse', 50, 50, 0)] }).map((a) => a.key)).toEqual(['enrich-backlog'])
  })
})
