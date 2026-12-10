import { describe, expect, it } from 'vitest'
import { emptySnapshot, type PlanUsage } from './domain'
import { changesPlanUsage, withEarlyPlanUsage } from './early-plan-usage'

const usage = (plan: string, usedPercent: number): PlanUsage => ({ plan, recordedAt: 1_000, windows: [{ kind: 'minutes', minutes: 300, usedPercent }] })

describe('plan usage read ahead of a scan, laid onto a snapshot (plan-usage::REQ-009/AC-03)', () => {
  it('replaces the plan usage of each side it read one for, keeps a side it read none for, and leaves the rest as it was', () => {
    const shown = emptySnapshot(5_000)
    shown.sides.claude = { ...shown.sides.claude, detected: true, planUsage: usage('Max', 10) }
    shown.sides.codex = { ...shown.sides.codex, detected: true, planUsage: usage('Pro 100', 20) }
    const laid = withEarlyPlanUsage(shown, { codex: usage('Pro 200', 90) })
    expect(laid.sides.codex).toEqual({ ...shown.sides.codex, planUsage: usage('Pro 200', 90) })
    expect(laid.sides.claude).toBe(shown.sides.claude)
    expect({ ...laid, sides: shown.sides }).toEqual(shown)
    // The shown snapshot itself is not changed
    expect(shown.sides.codex.planUsage).toEqual(usage('Pro 100', 20))
  })

  it('gives a side that showed none the plan usage read for it', () => {
    const laid = withEarlyPlanUsage(emptySnapshot(5_000), { claude: usage('Max', 10) })
    expect(laid.sides.claude.planUsage).toEqual(usage('Max', 10))
  })
})

describe('whether a reading read ahead of a scan changes the snapshot (plan-usage::REQ-009/AC-03)', () => {
  const shown = emptySnapshot(5_000)
  shown.sides.claude = { ...shown.sides.claude, detected: true, planUsage: usage('Max', 10) }

  it.each([
    ['the same reading, its keys in another order', { claude: { windows: [{ usedPercent: 10, minutes: 300, kind: 'minutes' as const }], recordedAt: 1_000, plan: 'Max' } }, false],
    ['nothing read', {}, false],
    ['another share used', { claude: usage('Max', 11) }, true],
    ['a reading for a side that showed none', { codex: usage('Pro 200', 10) }, true],
    ['a limit window more', { claude: { ...usage('Max', 10), windows: [...usage('Max', 10).windows, { kind: 'minutes' as const, minutes: 10_080, usedPercent: 3 }] } }, true]
  ])('%s', (_what, early, changes) => {
    expect(changesPlanUsage(shown, early)).toBe(changes)
  })
})
