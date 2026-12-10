// The plan usage read ahead of a scan, laid onto the snapshot the window shows (plan-usage::REQ-009/AC-03). The main
// process lays it onto the snapshot it holds, the window onto the one it shows: one rule for both.
import type { EarlyPlanUsage, Snapshot } from './domain'

/** `snap` with each side the early read gave plan usage for carrying that reading; every other field as it was */
export function withEarlyPlanUsage(snap: Snapshot, early: EarlyPlanUsage): Snapshot {
  const sides = { ...snap.sides }
  for (const side of ['claude', 'codex'] as const) {
    const usage = early[side]
    if (usage) sides[side] = { ...sides[side], planUsage: usage }
  }
  return { ...snap, sides }
}

/** Whether laying `early` onto `snap` would change it: some side it read differs from what `snap` carries */
export function changesPlanUsage(snap: Snapshot, early: EarlyPlanUsage): boolean {
  return (['claude', 'codex'] as const).some((side) => {
    const usage = early[side]
    return usage !== undefined && !same(usage, snap.sides[side].planUsage)
  })
}

/** Plain data compared by value: the same keys with the same values, the order of keys aside */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}
