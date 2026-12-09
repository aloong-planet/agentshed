// The plan usage read ahead of a scan, laid onto the snapshot the window shows (plan-usage::REQ-009/AC-03). The main
// process lays it onto the snapshot it holds and saves, the window onto the one it shows: one rule for both.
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
