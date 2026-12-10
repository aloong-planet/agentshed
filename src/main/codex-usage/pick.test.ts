// Which Codex reading the card shows (plan-usage::REQ-001/AC-05)
import { describe, expect, it } from 'vitest'
import type { PlanUsage } from '@shared/domain'
import { shownCodexPlanUsage } from './pick'

const T = Date.UTC(2026, 11, 10, 8, 0)
const provider = (at?: number): PlanUsage => ({ plan: 'Pro 100', ...(at === undefined ? { windows: [] } : { recordedAt: at, windows: [{ kind: 'minutes', minutes: 10080, usedPercent: 10 }] }), source: 'provider' })
const record = (at?: number): PlanUsage => ({ plan: 'Plus', ...(at === undefined ? { windows: [] } : { recordedAt: at, windows: [{ kind: 'minutes', minutes: 300, usedPercent: 70 }] }) })

describe('the Codex card shows the later reading, taken whole (plan-usage::REQ-001/AC-05)', () => {
  it.each([
    ['the provider\'s is later', provider(T + 1), record(T), 'provider'],
    ['the record is later', provider(T), record(T + 1), 'record'],
    ['the times are equal', provider(T), record(T), 'provider'],
    ['only the provider\'s has a time', provider(T), record(), 'provider'],
    ['only the record has a time', provider(), record(T), 'record'],
    ['neither has a time', provider(), record(), 'provider']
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
