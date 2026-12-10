// Which Codex reading the card shows (plan-usage::REQ-001/AC-05)
import { describe, expect, it } from 'vitest'
import type { PlanUsage } from '@shared/domain'
import { emptySnapshot } from '@shared/domain'
import { CodexReadings, shownCodexPlanUsage, withCodexPlanUsage } from './pick'

const T = Date.UTC(2026, 11, 10, 8, 0)
const provider = (at?: number): PlanUsage => ({ plan: 'Pro 100', ...(at === undefined ? { windows: [] } : { recordedAt: at, windows: [{ kind: 'minutes', minutes: 10080, usedPercent: 10 }] }), source: 'provider' })
const record = (at?: number): PlanUsage => ({ plan: 'Plus', ...(at === undefined ? { windows: [] } : { recordedAt: at, windows: [{ kind: 'minutes', minutes: 300, usedPercent: 70 }] }) })

describe('the Codex card shows the later reading, taken whole (plan-usage::REQ-001/AC-05)', () => {
  it.each([
    ['the provider\'s is later', provider(T + 1), record(T), 'provider'],
    ['the record is later', provider(T), record(T + 1), 'record'],
    ['the times are equal', provider(T), record(T), 'provider'],
    ['only the provider\'s has a time (a copy saved before every Codex reading had one)', provider(T), record(), 'provider'],
    ['only the record has a time (a copy saved before every Codex reading had one)', provider(), record(T), 'record'],
    ['neither has a time (a copy saved before every Codex reading had one)', provider(), record(), 'provider'],
    ['the provider\'s later one has a plan and no window', { plan: 'Pro 100', recordedAt: T + 1, windows: [], source: 'provider' } satisfies PlanUsage, record(T), 'provider']
  ])('when %s, that one shows', (_when, p, r, shown) => {
    expect(shownCodexPlanUsage(p, r)).toBe(shown === 'provider' ? p : r)
  })

  it('with one reading, that one shows; with none, none', () => {
    const p = provider(T), r = record(T)
    expect(shownCodexPlanUsage(p, undefined)).toBe(p)
    expect(shownCodexPlanUsage(undefined, r)).toBe(r)
    expect(shownCodexPlanUsage(undefined, undefined)).toBeUndefined()
  })
})

describe('the readings the main process holds (plan-usage::REQ-001/AC-05, REQ-010/AC-01)', () => {
  it('a restored provider reading stays the provider\'s: a scan\'s older record does not replace it, a newer one does', () => {
    const r = new CodexReadings()
    r.restore(provider(T))
    expect(r.recorded(record(T - 1))?.source).toBe('provider')
    expect(r.recorded(record(T + 1))?.plan).toBe('Plus')
  })

  it('a restored record stands until a newer provider reading arrives', () => {
    const r = new CodexReadings()
    r.restore(record(T))
    expect(r.shown()?.plan).toBe('Plus')
    expect(r.provided(provider(T - 1))?.plan).toBe('Plus')
    expect(r.provided(provider(T + 1))?.source).toBe('provider')
  })

  it('a scan that finds no record leaves the provider\'s reading shown, and with none, nothing', () => {
    const r = new CodexReadings()
    r.restore(record(T))
    expect(r.recorded(undefined)).toBeUndefined()
    r.provided(provider(T))
    expect(r.recorded(undefined)?.source).toBe('provider')
  })
})

describe('the Codex card\'s plan usage laid onto a snapshot', () => {
  it('replaces it, removes it for none, and leaves every other side and field', () => {
    const snap = emptySnapshot(1)
    const withRecord = withCodexPlanUsage(snap, record(T))
    expect(withRecord.sides.codex.planUsage).toEqual(record(T))
    expect(withRecord.sides.claude).toBe(snap.sides.claude)
    expect(withRecord.sides.codex.detected).toBe(snap.sides.codex.detected)
    expect('planUsage' in withCodexPlanUsage(withRecord, undefined).sides.codex).toBe(false)
  })
})
