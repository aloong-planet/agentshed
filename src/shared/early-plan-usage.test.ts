import { describe, expect, it } from 'vitest'
import { emptySnapshot, type PlanUsage } from './domain'
import { withEarlyPlanUsage } from './early-plan-usage'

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
