// The plan usage read ahead of a scan (plan-usage::REQ-009/AC-03), apart from the scan it goes ahead of: a reading that
// fails, or comes once the scan has settled, never reaches the scan or the window.
import type { EarlyPlanUsage } from '@shared/domain'
import { assertEarlyPlanUsage } from '@shared/validate'

/**
 * Asks `read` for plan usage now and hands a checked reading to `show` unless `settle` was called first. A read that
 * fails, at once or later, or gives what does not pass the contract, is logged and shows nothing. Nothing is returned
 * to wait on: the scan goes on beside the read, whatever it does.
 */
export function readPlanUsageAhead(read: () => Promise<EarlyPlanUsage>, show: (early: EarlyPlanUsage) => void): { settle: () => void } {
  let settled = false
  new Promise<EarlyPlanUsage>((resolve) => resolve(read()))
    .then((early) => {
      if (settled) return
      assertEarlyPlanUsage(early)
      show(early)
    })
    .catch((e: unknown) => console.error('[plan-usage] reading plan usage ahead of the scan failed:', e))
  return { settle: () => { settled = true } }
}
