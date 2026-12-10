// The plan usage a side card shows, made from the snapshot's record and the present clock (plan-usage): each window's
// share left, name, label and tooltip, and the line the rings share. Pure, so the rules are tested apart from the card.
import type { AgentSide, PlanUsage, PlanWindow } from '@shared/domain'
import { dictOf, type Language } from '@shared/i18n'
import { weekdayDateTime } from '@shared/format'
import { SIDE_FULL_NAME } from './side-badge'

const MINUTE = 60_000
const HOUR_MIN = 60
const DAY_MIN = 24 * HOUR_MIN

/** The share left: 100 minus the share used, the share used held to 0–100, rounded down to a whole percent
 * (plan-usage::REQ-003/AC-02) */
export function shareLeft(usedPercent: number): number {
  return Math.floor(100 - Math.min(100, Math.max(0, usedPercent)))
}

/** A window counts as not started once its reset time is at or before the present (plan-usage::REQ-005) */
export function notStarted(w: PlanWindow, now: number): boolean {
  return w.resetsAt !== undefined && w.resetsAt <= now
}

/** The time to a reset in its two largest units, each rounded down, at least a minute (plan-usage::REQ-006/AC-01) */
export function countdown(lang: Language, ms: number): string {
  const t = dictOf(lang).planUsage
  const m = Math.max(1, Math.floor(ms / MINUTE))
  if (m >= DAY_MIN) return t.days(Math.floor(m / DAY_MIN), Math.floor((m % DAY_MIN) / HOUR_MIN))
  if (m >= HOUR_MIN) return t.hours(Math.floor(m / HOUR_MIN), m % HOUR_MIN)
  return t.minutes(m)
}

/** How long ago a reading was recorded: "just now" under a minute, else whole minutes, hours or days
 * (plan-usage::REQ-007/AC-02) */
export function age(lang: Language, ms: number): string {
  const t = dictOf(lang).planUsage
  const m = Math.floor(ms / MINUTE)
  if (m < 1) return t.ageNow
  if (m < HOUR_MIN) return t.ageMinutes(m)
  if (m < DAY_MIN) return t.ageHours(Math.floor(m / HOUR_MIN))
  return t.ageDays(Math.floor(m / DAY_MIN))
}

/** Codex's two lengths with names of their own; any other is named by its length (plan-usage::REQ-004/AC-02) */
const SESSION_MIN = 300
const WEEK_MIN = 7 * DAY_MIN

/** A window's name under its ring (plan-usage::REQ-004); an agent-given name as given */
export function windowName(lang: Language, w: PlanWindow): string {
  const t = dictOf(lang).planUsage
  switch (w.kind) {
    case 'session': return t.nameSession
    case 'weekly_all': return t.nameWeekly
    case 'weekly_scoped': case 'other': return w.name
    case 'minutes':
      if (w.minutes === SESSION_MIN) return t.nameSession
      if (w.minutes === WEEK_MIN) return t.nameWeekly
      if (w.minutes % DAY_MIN === 0) return t.nameDays(w.minutes / DAY_MIN)
      if (w.minutes % HOUR_MIN === 0) return t.nameHours(w.minutes / HOUR_MIN)
      return t.nameMinutes(w.minutes)
  }
}

/** A window's full name in its tooltip (plan-usage::REQ-007/AC-02): one named by its group or surface keeps that name */
export function fullName(lang: Language, w: PlanWindow): string {
  const t = dictOf(lang).planUsage
  switch (w.kind) {
    case 'session': return t.fullSession
    case 'weekly_all': return t.fullWeekly
    case 'weekly_scoped': return t.fullWeeklyModel(w.name)
    case 'other': return w.name
    case 'minutes':
      if (w.minutes === SESSION_MIN) return t.fullSession
      if (w.minutes === WEEK_MIN) return t.fullWeekly
      return t.fullLength(windowName(lang, w))
  }
}

/** A window's identity in its list: its kind with its model, surface or group name or its length — not its drawn name,
 * which changes with the language */
function identity(w: PlanWindow): string {
  switch (w.kind) {
    case 'session': case 'weekly_all': return w.kind
    case 'weekly_scoped': case 'other': return `${w.kind}:${w.name}`
    case 'minutes': return `minutes:${w.minutes}`
  }
}

export interface RingView {
  /** The window's identity, a repeat numbered in order: unique in the list, and the same window keeps it from one reading
   * to the next, so its ring is kept and its arc moves rather than sweeping again (plan-usage::REQ-008/AC-02) */
  key: string
  /** The share left, whole percent: 100 for a window not started */
  left: number
  notStarted: boolean
  name: string
  /** The countdown, or "Not started"; absent for a window with no reset time (plan-usage::REQ-006/AC-04) */
  label?: string
  /** The tooltip, one line per `\n` (plan-usage::REQ-007) */
  tip: string
}
export interface PlanUsageView {
  plan?: string
  rings: RingView[]
  /** The one line under the rings when every window's label reads the same; otherwise each ring carries its own
   * (plan-usage::REQ-006/AC-02) */
  shared?: string
}

/** `signInRefused`: OpenAI has refused Codex's sign-in for good, which each Codex ring's tooltip ends by saying
 * (plan-usage::REQ-007/AC-04) */
export function planUsageView(usage: PlanUsage, side: AgentSide, now: number, lang: Language, signInRefused = false): PlanUsageView {
  const t = dictOf(lang).planUsage
  const sideName = SIDE_FULL_NAME[side]
  // Present whenever there are windows (the snapshot's contract)
  const ago = age(lang, now - (usage.recordedAt ?? now))
  // Where the reading came from: OpenAI for the provider's Codex reading, else the agent's record (plan-usage::REQ-007/AC-01)
  const read = usage.source === 'provider'
  const tail = side === 'codex' && signInRefused ? [t.tipSignInAgain] : []
  const repeats = new Map<string, number>()
  const rings = usage.windows.map((w): RingView => {
    const id = identity(w)
    const n = repeats.get(id) ?? 0
    repeats.set(id, n + 1)
    const key = `${id}#${n}`
    const name = windowName(lang, w)
    const full = fullName(lang, w)
    if (w.resetsAt !== undefined && notStarted(w, now)) {
      const at = weekdayDateTime(lang, w.resetsAt)
      return { key, left: 100, notStarted: true, name, label: t.notStarted,
        tip: [read ? t.tipResetSinceRead(full, at) : t.tipResetSince(full, at, sideName), t.tipNextPeriod,
          read ? t.tipLastRead(ago) : t.tipLastRecord(ago), ...tail].join('\n') }
    }
    const left = shareLeft(w.usedPercent)
    // The share used beside it is the agent's own rounded up to a whole percent, below 0 taken as 0 as the ring takes it:
    // within 0–100 the two make 100, and past 100 it is not held, so an overage shows while the ring stops at 0
    // (plan-usage::REQ-007/AC-01)
    const lines = [t.tipShare(full, left, Math.max(0, Math.ceil(w.usedPercent)))]
    let label: string | undefined
    if (w.resetsAt !== undefined) {
      label = countdown(lang, w.resetsAt - now)
      lines.push(t.tipReset(weekdayDateTime(lang, w.resetsAt), label))
    }
    lines.push(read ? t.tipRead(ago) : t.tipRecorded(sideName, ago), ...tail)
    return { key, left, notStarted: false, name, ...(label === undefined ? {} : { label }), tip: lines.join('\n') }
  })
  const first = rings[0]?.label
  const shared = first !== undefined && rings.every(o => o.label === first)
    ? (rings[0].notStarted ? t.startsOnUse : t.resetsIn(first))
    : undefined
  return { ...(usage.plan === undefined ? {} : { plan: usage.plan }), rings, ...(shared === undefined ? {} : { shared }) }
}
