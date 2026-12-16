// The trend choice (a unit and how many of it) and the bars it draws (pure functions shared by both ends,
// unit testable): in combined mode each bar stacks by provider, and single-side mode degenerates to one
// segment. A zero value produces no empty segment; bars are cut by local calendar days, weeks and months.
import type { AgentSide, DayUsage } from './domain'
import { PROVIDER_ORDER, type Provider } from './provider'
import { localDay } from './format'

/** The values are language-independent identifiers; for the UI text see TREND_MODE_LABEL */
export type TrendMode = 'total' | 'Claude' | 'Codex' | 'Grok' | 'Antigravity'

/**
 * Display names. Claude / Codex are product names and are the same in every language;
 * **only `total` varies with the UI language**, so it is left null here and the renderer takes it from
 * the dictionaries (ticket 07).
 */
export const TREND_MODE_LABEL: Record<TrendMode, string | null> = {
  total: null,
  Claude: 'Claude',
  Codex: 'Codex',
  Grok: 'Grok',
  Antigravity: 'Antigravity'
}

/** Which side each single-side mode reads (typecheck-complete over the non-total modes) */
const MODE_SIDE: Record<Exclude<TrendMode, 'total'>, AgentSide> = {
  Claude: 'claude',
  Codex: 'codex',
  Grok: 'grok',
  Antigravity: 'antigravity'
}

/** A side's primary provider, for the degenerate single-segment colour (ADR-0021: the side's
 * identifying colour is its provider colour) */
const SIDE_PRIMARY_PROVIDER: Record<AgentSide, Provider> = {
  claude: 'Anthropic',
  codex: 'OpenAI',
  grok: 'xAI',
  antigravity: 'Google'
}

/** The counts each unit offers, in display order. `all` reaches back to the period of the first recorded use */
export const TREND_COUNTS = {
  day: [30, 60, 90, 180],
  week: [13, 26, 52, 'all'],
  month: [12, 24, 48, 'all']
} as const
export type TrendUnit = keyof typeof TREND_COUNTS
export type TrendCount<U extends TrendUnit = TrendUnit> = (typeof TREND_COUNTS)[U][number]
/** In display order */
export const TREND_UNITS = Object.keys(TREND_COUNTS) as TrendUnit[]

/**
 * What the trend charts draw: a unit, and for each unit the count last chosen for it. Flat and under these
 * names because it is also how the preference file holds it: `trendSpan` is the count of days, the one field
 * builds that know only days read and write.
 */
export interface TrendChoice {
  trendUnit: TrendUnit
  trendSpan: TrendCount<'day'>
  trendWeeks: TrendCount<'week'>
  trendMonths: TrendCount<'month'>
}

export const DEFAULT_TREND_CHOICE: TrendChoice = {
  trendUnit: 'day',
  trendSpan: 30,
  trendWeeks: 13,
  trendMonths: 12
}

const isOneOf = <T>(values: readonly T[], v: unknown): v is T => values.some((x) => x === v)

/** Read a choice out of a preference file: a missing or invalid field falls back on its own */
export function readTrendChoice(r: Record<string, unknown>): TrendChoice {
  const { trendUnit, trendSpan, trendWeeks, trendMonths } = r
  return {
    trendUnit: isOneOf(TREND_UNITS, trendUnit) ? trendUnit : DEFAULT_TREND_CHOICE.trendUnit,
    trendSpan: isOneOf(TREND_COUNTS.day, trendSpan) ? trendSpan : DEFAULT_TREND_CHOICE.trendSpan,
    trendWeeks: isOneOf(TREND_COUNTS.week, trendWeeks) ? trendWeeks : DEFAULT_TREND_CHOICE.trendWeeks,
    trendMonths: isOneOf(TREND_COUNTS.month, trendMonths) ? trendMonths : DEFAULT_TREND_CHOICE.trendMonths
  }
}

/** The process boundary's check: one bad field refuses the whole choice. Returns an object of its own. */
export function parseTrendChoice(raw: unknown): TrendChoice | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { trendUnit, trendSpan, trendWeeks, trendMonths } = raw as Record<string, unknown>
  if (!isOneOf(TREND_UNITS, trendUnit)) return null
  if (!isOneOf(TREND_COUNTS.day, trendSpan)) return null
  if (!isOneOf(TREND_COUNTS.week, trendWeeks)) return null
  if (!isOneOf(TREND_COUNTS.month, trendMonths)) return null
  return { trendUnit, trendSpan, trendWeeks, trendMonths }
}

/** The choice as one launch argument, so the first frame draws it before any IPC */
export function trendChoiceArg(c: TrendChoice): string {
  return [c.trendUnit, c.trendSpan, c.trendWeeks, c.trendMonths].join(',')
}

export function trendChoiceFromArg(arg: string): TrendChoice {
  const [trendUnit, ...counts] = arg.split(',')
  const [trendSpan, trendWeeks, trendMonths] = counts.map((n) => (n === 'all' ? n : Number(n)))
  return readTrendChoice({ trendUnit, trendSpan, trendWeeks, trendMonths })
}

/** The field holding each unit's count */
const COUNT_FIELD = { day: 'trendSpan', week: 'trendWeeks', month: 'trendMonths' } as const

/** The count of the unit shown */
export function selectedCount(c: TrendChoice): TrendCount {
  return c[COUNT_FIELD[c.trendUnit]]
}

/** The choice with another count for the unit shown */
export function withCount(c: TrendChoice, count: TrendCount): TrendChoice {
  return { ...c, [COUNT_FIELD[c.trendUnit]]: count }
}

// Calendar arithmetic at noon keeps a 23/25-hour day from skipping or duplicating a date.
const noon = (year: number, month: number, date: number): Date => new Date(year, month, date, 12)

/** The first day of the period `back` periods before the one holding `at` */
function periodStart(unit: TrendUnit, at: Date, back = 0): Date {
  const [year, month, date] = [at.getFullYear(), at.getMonth(), at.getDate()]
  if (unit === 'month') return noon(year, month - back, 1)
  if (unit === 'week') return noon(year, month, date - ((at.getDay() + 6) % 7) - back * 7)
  return noon(year, month, date - back)
}

/** The local date of a day key */
export const dateOf = (day: string): Date => new Date(`${day}T12:00:00`)
const keyOf = (at: Date): string => localDay(at.getTime())

/** How many weeks or months run from the one holding `first` to the one holding `last`, both counted */
function periodsBetween(unit: 'week' | 'month', first: Date, last: Date): number {
  if (unit === 'month') {
    return (last.getFullYear() - first.getFullYear()) * 12 + last.getMonth() - first.getMonth() + 1
  }
  const ms = periodStart('week', last).getTime() - periodStart('week', first).getTime()
  // Rounded: the two Mondays may lie an hour's clock change apart
  return Math.round(ms / (7 * 86_400_000)) + 1
}

/** How many bars `all` draws: back to the first day with usage on any side, and at least the unit's smallest count */
function countOfAll(unit: 'week' | 'month', byDay: DayUsage[], anchor: Date): number {
  const today = keyOf(anchor)
  let first = today
  for (const d of byDay) {
    // A day key can be any text an archive file holds: one naming no date has no place on a calendar
    if (d.day < first && Object.values(d.bySide).some((n) => n > 0) && !Number.isNaN(dateOf(d.day).getTime())) first = d.day
  }
  return Math.max(periodsBetween(unit, dateOf(first), anchor), TREND_COUNTS[unit][0])
}

/** The first day the choice covers; null when it covers every recorded day */
export function trendStart(choice: TrendChoice, anchorMs: number): string | null {
  const count = selectedCount(choice)
  return count === 'all' ? null : keyOf(periodStart(choice.trendUnit, new Date(anchorMs), count - 1))
}

export interface TrendSegment {
  provider: Provider
  value: number
  /** The part of `value` from days whose source session files were cleaned up by the agent, so that the
   * figures come from the local archive */
  archived: number
}

export interface TrendBar {
  /** The local day keys of the bar's first and last day, YYYY-MM-DD */
  from: string
  to: string
  total: number
  segments: TrendSegment[]
  /** How many of its days hold usage under the mode, and how many of those are archived-only */
  usedDays: number
  archivedDays: number
}

/** A day's usage under the mode, by provider */
function dayShares(row: DayUsage, mode: TrendMode): Partial<Record<Provider, number>> {
  if (mode === 'total') return row.byProvider
  // Single-side filter: that side's total degenerates to one segment, with the provider taken as
  // that side's primary provider (both maps are Records over the mode/side unions, so a new side
  // is a compile error here rather than a silent zero)
  const side = MODE_SIDE[mode]
  return { [SIDE_PRIMARY_PROVIDER[side]]: row.bySide[side] }
}

/** The bars of the choice, oldest first; the last one holds the anchor day and counts nothing after it */
export function buildTrendBars(
  byDay: DayUsage[],
  anchorMs: number,
  mode: TrendMode,
  archivedDays: string[],
  choice: TrendChoice = DEFAULT_TREND_CHOICE
): TrendBar[] {
  const anchor = new Date(anchorMs)
  const today = keyOf(anchor)
  const archived = new Set(archivedDays)
  const unit = choice.trendUnit
  const selected = selectedCount(choice)
  // Only weeks and months offer `all`
  const count = selected === 'all' ? countOfAll(unit === 'month' ? 'month' : 'week', byDay, anchor) : selected

  const bars = Array.from({ length: count }, (_, i) => {
    const back = count - 1 - i
    const next = periodStart(unit, anchor, back - 1)
    return {
      from: keyOf(periodStart(unit, anchor, back)),
      to: keyOf(noon(next.getFullYear(), next.getMonth(), next.getDate() - 1)),
      shares: new Map<Provider, { value: number; archived: number }>(),
      usedDays: 0,
      archivedDays: 0
    }
  })
  const barOf = new Map(bars.map((b) => [b.from, b]))
  for (const row of byDay) {
    if (row.day > today) continue
    const bar = barOf.get(keyOf(periodStart(unit, dateOf(row.day))))
    if (!bar) continue
    const isArchived = archived.has(row.day)
    let used = false
    for (const [provider, value = 0] of Object.entries(dayShares(row, mode)) as Array<[Provider, number | undefined]>) {
      if (value <= 0) continue
      used = true
      const share = bar.shares.get(provider) ?? { value: 0, archived: 0 }
      share.value += value
      if (isArchived) share.archived += value
      bar.shares.set(provider, share)
    }
    if (used) bar.usedDays++
    if (used && isArchived) bar.archivedDays++
  }
  return bars.map(({ shares, ...bar }) => {
    // In a fixed order (the legend and the stacking do not churn with the data)
    const segments = PROVIDER_ORDER.flatMap((provider) => {
      const share = shares.get(provider)
      return share ? [{ provider, ...share }] : []
    })
    return { ...bar, total: segments.reduce((n, s) => n + s.value, 0), segments }
  })
}
