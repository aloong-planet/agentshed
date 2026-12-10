// Which Codex reading the card shows (plan-usage::REQ-001/AC-05): the provider's latest or Codex's latest record, the
// later by reading time, the provider's on equal times, taken whole. A reading with no limit windows has no time
// (plan-usage, "The snapshot's plan usage") and loses to one that has.
import type { PlanUsage } from '@shared/domain'

export function shownCodexPlanUsage(provider: PlanUsage | undefined, record: PlanUsage | undefined): PlanUsage | undefined {
  if (provider === undefined) return record
  if (record === undefined) return provider
  return (record.recordedAt ?? -Infinity) > (provider.recordedAt ?? -Infinity) ? record : provider
}
