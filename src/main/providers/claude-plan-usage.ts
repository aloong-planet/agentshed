// Claude Code's plan usage: the plan it is signed in to and the limit windows it last recorded, read from what it
// wrote into ~/.claude.json (plan-usage::REQ-001/AC-01, ADR-0059). Nothing is fetched here:
// what keeps the record fresh is ../claude-usage (plan-usage::REQ-014).
//
// The file also holds the account's e-mail, organisation and identifiers. Only the keys REQ-001/AC-01 names leave this
// module, and a problem names what could not be read, never a value from the file (plan-usage, Failure modes).
import type { PlanUsage, PlanWindow } from '@shared/domain'

export interface PlanUsageRead {
  /** Absent when there is neither a plan name nor a window */
  usage?: PlanUsage
  /** What could not be read, for the app's log: each names the place, never the file's content */
  problems: string[]
}

type Rec = Record<string, unknown>
const rec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const named = (v: unknown): v is string => typeof v === 'string' && v !== ''

/** An ISO 8601 time with its zone, as Claude Code writes `resets_at` (microseconds and `+00:00` included): a time
 * without a zone would be read in the local one, so it is no reset time */
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/

/** A reset time: absent for null or no key, a number for a time, undefined-with-a-problem otherwise */
function resetTime(v: unknown): { ok: true; at?: number } | { ok: false } {
  if (v === null || v === undefined) return { ok: true }
  if (typeof v !== 'string' || !ISO_WITH_ZONE.test(v)) return { ok: false }
  const at = Date.parse(v)
  return Number.isFinite(at) ? { ok: true, at } : { ok: false }
}

/** The display name under `scope.<key>`, when the agent gives one */
function scopeName(scope: unknown, key: 'model' | 'surface'): string | undefined {
  if (!rec(scope)) return undefined
  const s = scope[key]
  return rec(s) && named(s['display_name']) ? s['display_name'] : undefined
}

/** One entry of `utilization.limits`, or the reason it is left out (plan-usage::REQ-004/AC-01 names it) */
function limitWindow(entry: unknown): PlanWindow | string {
  if (!rec(entry)) return 'is no object'
  const kind = entry['kind']
  if (typeof kind !== 'string') return 'has no kind'
  if (!finite(entry['percent'])) return 'has no numeric percent'
  const reset = resetTime(entry['resets_at'])
  if (!reset.ok) return 'has a reset time that is no ISO 8601 time with its zone'
  const timing = { usedPercent: entry['percent'], ...(reset.at === undefined ? {} : { resetsAt: reset.at }) }
  if (kind === 'session' || kind === 'weekly_all') return { kind, ...timing }
  const model = scopeName(entry['scope'], 'model')
  if (kind === 'weekly_scoped') return model === undefined ? 'is a weekly window for one model with no model name' : { kind, name: model, ...timing }
  const name = model ?? scopeName(entry['scope'], 'surface') ?? (named(entry['group']) ? entry['group'] : undefined)
  return name === undefined ? 'has no model, surface or group name' : { kind: 'other', name, ...timing }
}

/** The pair a cache without a `limits` list gives: `five_hour` and `seven_day`, each `{utilization, resets_at}` with
 * `utilization` a percentage, null for a window the account does not have */
const FALLBACK = [['five_hour', 'session'], ['seven_day', 'weekly_all']] as const

function cacheWindows(utilization: Rec, problems: string[]): PlanWindow[] {
  const limits = utilization['limits']
  const windows: PlanWindow[] = []
  // A list that is absent, or null as the API writes a value it does not have, is no list: the older pair stands in
  if (limits !== undefined && limits !== null) {
    if (!Array.isArray(limits)) {
      problems.push('the usage cache\'s limits is no list')
      return []
    }
    limits.forEach((entry: unknown, i) => {
      const w = limitWindow(entry)
      if (typeof w === 'string') problems.push(`the usage cache's limits entry ${i} ${w}, so it is left out`)
      else windows.push(w)
    })
    return windows
  }
  for (const [key, kind] of FALLBACK) {
    const v = utilization[key]
    if (v === undefined || v === null) continue
    const reset = rec(v) ? resetTime(v['resets_at']) : { ok: false as const }
    if (!rec(v) || !finite(v['utilization']) || !reset.ok) {
      problems.push(`the usage cache's ${key} is no window with a numeric utilization and a reset time, so it is left out`)
      continue
    }
    windows.push({ kind, usedPercent: v['utilization'], ...(reset.at === undefined ? {} : { resetsAt: reset.at }) })
  }
  return windows
}

/**
 * The plan usage in a parsed `~/.claude.json`. The windows show only when the cache's account is the one signed in: a
 * cache without an account, or a sign-in without one, gives none (plan-usage::REQ-001/AC-01). A cache that is malformed
 * gives no windows and a problem; an entry that is malformed is left out with a problem, and the others stay
 * (plan-usage, Failure modes).
 */
export function claudePlanUsage(config: unknown): PlanUsageRead {
  const problems: string[] = []
  if (!rec(config)) return { problems }
  const account = rec(config['oauthAccount']) ? config['oauthAccount'] : undefined
  const planName = account?.['planDisplayName']
  if (planName !== undefined && planName !== null && typeof planName !== 'string') problems.push('the plan name is no string')
  const plan = named(planName) ? planName : undefined
  const accountId = account?.['accountUuid']
  const cache = config['cachedUsageUtilization']
  let reading: { recordedAt: number; windows: PlanWindow[] } | undefined
  if (cache !== undefined) {
    if (!rec(cache)) problems.push('the usage cache is no object')
    // Recorded for another account, or for none named, the cache holds no windows of the account signed in
    else if (named(accountId) && cache['accountUuid'] === accountId) {
      const recordedAt = cache['fetchedAtMs']
      const utilization = cache['utilization']
      if (!finite(recordedAt)) problems.push('the usage cache has no reading time')
      else if (!rec(utilization)) problems.push('the usage cache\'s utilization is no object')
      else reading = { recordedAt, windows: cacheWindows(utilization, problems) }
    }
  }
  const windowed = reading !== undefined && reading.windows.length > 0 ? reading : undefined
  if (windowed === undefined && plan === undefined) return { problems }
  return { usage: { ...(plan === undefined ? {} : { plan }), ...(windowed ?? { windows: [] }) }, problems }
}
