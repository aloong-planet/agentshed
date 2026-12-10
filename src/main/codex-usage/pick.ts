// Which Codex reading the card shows (plan-usage::REQ-001/AC-05): the provider's latest or Codex's latest record, the
// later by reading time, the provider's on equal times, taken whole. Every Codex reading has a time; one saved before that held has none (plan-usage,
// "The snapshot's plan usage") and loses to one that has.
import type { PlanUsage, Snapshot } from '@shared/domain'

export function shownCodexPlanUsage(provider: PlanUsage | undefined, record: PlanUsage | undefined): PlanUsage | undefined {
  if (provider === undefined) return record
  if (record === undefined) return provider
  return (record.recordedAt ?? -Infinity) > (provider.recordedAt ?? -Infinity) ? record : provider
}

/**
 * The two Codex readings the main process holds, and the one the card shows of them: the provider's latest, from this
 * run or the restored snapshot, and the latest record, from the restored snapshot, the reading ahead of a scan or the
 * scan's. Each method answers what the card shows now.
 */
export class CodexReadings {
  private provider: PlanUsage | undefined
  private record: PlanUsage | undefined

  /** The reading a restored snapshot holds, by its source */
  restore(saved: PlanUsage | undefined): void {
    if (saved?.source === 'provider') this.provider = saved
    else this.record = saved
  }

  /** A record read from Codex's rollouts; undefined when the scan found none */
  recorded(record: PlanUsage | undefined): PlanUsage | undefined {
    this.record = record
    return this.shown()
  }

  /** A reading from OpenAI */
  provided(provider: PlanUsage): PlanUsage | undefined {
    this.provider = provider
    return this.shown()
  }

  shown(): PlanUsage | undefined {
    return shownCodexPlanUsage(this.provider, this.record)
  }
}

/** `snap` with the Codex card's plan usage replaced by `usage`, none when undefined; every other field as it was */
export function withCodexPlanUsage(snap: Snapshot, usage: PlanUsage | undefined): Snapshot {
  const codex = { ...snap.sides.codex }
  if (usage === undefined) delete codex.planUsage
  else codex.planUsage = usage
  return { ...snap, sides: { ...snap.sides, codex } }
}
