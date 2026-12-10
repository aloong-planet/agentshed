// The provider's Codex reading: OpenAI's reply to the usage read (plan-usage::REQ-001/AC-04, REQ-011). The reply also
// holds the account's e-mail and ids; nothing but the plan and the limit windows leaves this module, and a problem names
// the place, never a value (plan-usage::REQ-011/AC-05).
import type { PlanUsage, PlanWindow } from '@shared/domain'
import type { PlanUsageRead } from '../providers/claude-plan-usage'
import { planName } from '../providers/codex-plan-usage'

type Rec = Record<string, unknown>
const rec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** One of the reply's windows; null for none — null, absent, or of 0 seconds — and a reason when it is left out */
function window(v: unknown): PlanWindow | null | string {
  if (v === null || v === undefined) return null
  if (!rec(v)) return 'is no object'
  const seconds = v['limit_window_seconds']
  if (seconds === 0) return null
  if (!finite(seconds) || seconds < 0 || seconds % 60 !== 0) return 'has no length in whole minutes'
  if (!finite(v['used_percent'])) return 'has no numeric used_percent'
  const reset = v['reset_at']
  if (reset !== null && reset !== undefined && !finite(reset)) return 'has a reset time that is no number of seconds'
  return { kind: 'minutes', minutes: seconds / 60, usedPercent: v['used_percent'], ...(finite(reset) && reset !== 0 ? { resetsAt: reset * 1000 } : {}) }
}

/**
 * The plan usage OpenAI's reply gives, read at `at` (when the reply arrived): the plan by `plan_type`, the windows
 * `rate_limit.primary_window` then `secondary_window`, marked as the provider's. A malformed window is left out with a
 * problem and the other stays; a reply with no `rate_limit` object, or with neither a plan nor a window, gives none.
 */
export function providerPlanUsage(reply: unknown, at: number): PlanUsageRead {
  const problems: string[] = []
  if (!rec(reply)) return { problems: ['the usage reply is no object'] }
  const limits = reply['rate_limit']
  if (!rec(limits)) return { problems: ['the usage reply has no rate_limit object'] }
  const plan = planName(reply['plan_type'], problems, 'the usage reply')
  const windows: PlanWindow[] = []
  for (const key of ['primary_window', 'secondary_window'] as const) {
    const w = window(limits[key])
    if (typeof w === 'string') problems.push(`the usage reply's ${key} ${w}, so it is left out`)
    else if (w !== null) windows.push(w)
  }
  if (windows.length === 0 && plan === undefined) return { problems }
  const usage: PlanUsage = { ...(plan === undefined ? {} : { plan }), ...(windows.length > 0 ? { recordedAt: at, windows } : { windows: [] }), source: 'provider' }
  return { usage, problems }
}
