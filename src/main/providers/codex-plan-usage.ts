// Codex's plan usage: the plan and the limit windows of the rate-limit record Codex last wrote into its rollouts on this
// machine (plan-usage::REQ-001/AC-02, ADR-0059). The token build keeps each rollout's latest record and takes the latest
// among them (token-stats.ts); this module turns that record into the snapshot's fields. The card shows it unless OpenAI's
// own reading is newer (codex-usage/, plan-usage::REQ-001/AC-05).
import type { PlanUsage, PlanWindow } from '@shared/domain'
import type { PlanUsageRead } from './claude-plan-usage'
import type { CodexReading } from './token-stats'

type Rec = Record<string, unknown>
const rec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** `plan_type` to display name, as Codex's own status line gives them (plan-usage, Implementation Decisions, "Codex
 * plan names") */
const PLAN_NAMES: Readonly<Record<string, string>> = {
  free: 'Free',
  go: 'Go',
  plus: 'Plus',
  pro: 'Pro 200',
  prolite: 'Pro 100',
  promax: 'Pro 500',
  team: 'Business',
  self_serve_business_usage_based: 'Business',
  business: 'Enterprise',
  self_serve_business_prolite: 'Business Premium',
  enterprise_cbp_automation: 'Enterprise (Automation)',
  enterprise: 'Enterprise',
  ent26: 'Enterprise',
  enterprise_cbp_usage_based: 'Enterprise',
  edu: 'Edu',
  edu_plus: 'Edu Plus',
  edu_pro: 'Edu Pro',
  sci: 'Academic Researchers',
  sci_plus: 'Academic Researchers Plus'
}

/** The plan's display name: the table's, a code not in it as given, none for null (plan-usage, Failure modes) */
export function planName(code: unknown, problems: string[], holder = 'the rate-limit record'): string | undefined {
  if (code === null || code === undefined || code === '') return undefined
  if (typeof code !== 'string') {
    problems.push(`${holder}'s plan_type is no string`)
    return undefined
  }
  return Object.hasOwn(PLAN_NAMES, code) ? PLAN_NAMES[code] : code
}

/** One of the record's windows; null for none — a null window, or one of 0 minutes — and a reason when it is left out */
function window(v: unknown): PlanWindow | null | string {
  if (v === null || v === undefined) return null
  if (!rec(v)) return 'is no object'
  const minutes = v['window_minutes']
  if (minutes === 0) return null
  if (!finite(minutes) || minutes < 0) return 'has no length in minutes'
  if (!finite(v['used_percent'])) return 'has no numeric used_percent'
  const reset = v['resets_at']
  if (reset !== null && reset !== undefined && !finite(reset)) return 'has a reset time that is no number of seconds'
  // The share used is kept as given, above 100 included (plan-usage::REQ-001/AC-02); epoch seconds become epoch ms
  return { kind: 'minutes', minutes, usedPercent: v['used_percent'], ...(finite(reset) ? { resetsAt: reset * 1000 } : {}) }
}

/**
 * The plan usage a Codex reading gives: the plan by `plan_type`, the windows `primary` then `secondary`, recorded at the
 * event's time. A window that is malformed is left out with a problem, and the other stays; no reading, or one with
 * neither a plan nor a window, gives none.
 */
export function codexPlanUsage(reading: CodexReading | null): PlanUsageRead {
  const problems: string[] = []
  if (reading === null) return { problems }
  const raw = reading.raw
  if (!rec(raw)) return { problems: ['the rate-limit record is no object'] }
  const plan = planName(raw['plan_type'], problems)
  const windows: PlanWindow[] = []
  for (const key of ['primary', 'secondary'] as const) {
    const w = window(raw[key])
    if (typeof w === 'string') problems.push(`the rate-limit record's ${key} window ${w}, so it is left out`)
    else if (w !== null) windows.push(w)
  }
  if (windows.length === 0 && plan === undefined) return { problems }
  const usage: PlanUsage = { ...(plan === undefined ? {} : { plan }), ...(windows.length > 0 ? { recordedAt: reading.at, windows } : { windows: [] }) }
  return { usage, problems }
}
