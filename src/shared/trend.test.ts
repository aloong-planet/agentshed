// Trend bar segmentation: in combined mode each bar stacks the two sides (Claude/Codex), and single-side
// mode degenerates to one segment.
import { describe, it, expect } from 'vitest'
import {
  buildTrendBars, DEFAULT_TREND_CHOICE, parseTrendChoice, readTrendChoice, selectedCount, trendChoiceArg,
  trendChoiceFromArg, TREND_MODE_LABEL, withCount, type TrendChoice
} from './trend'
import { providerOf } from './provider'
import { inWindow } from './usage'
import type { DayUsage } from './domain'

const anchor = Date.parse('2026-07-30T12:00:00Z')
const day = (
  d: string,
  claude: number,
  codex: number,
  byProvider?: DayUsage['byProvider']
): DayUsage => ({
  day: d,
  bySide: { claude, codex, grok: 0, antigravity: 0 },
  byProvider: byProvider ?? { Anthropic: claude, OpenAI: codex }
})
/** Take the anchor day's local day key, so the run's time zone does not affect it */
function localDay(ms: number): string {
  const d = new Date(ms)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
const today = localDay(anchor)
const yesterday = localDay(anchor - 86_400_000)

const weeks = (trendWeeks: TrendChoice['trendWeeks']): TrendChoice => ({ ...DEFAULT_TREND_CHOICE, trendUnit: 'week', trendWeeks })
const months = (trendMonths: TrendChoice['trendMonths']): TrendChoice => ({ ...DEFAULT_TREND_CHOICE, trendUnit: 'month', trendMonths })
const days = (trendSpan: TrendChoice['trendSpan']): TrendChoice => ({ ...DEFAULT_TREND_CHOICE, trendSpan })
/** Noon of a local date, the month counted from 1 */
const at = (year: number, month: number, date: number): number => new Date(year, month - 1, date, 12).getTime()

/** Run in a time zone whose clocks change, whatever the machine's own */
function inNewYork(run: () => void): void {
  const previous = process.env.TZ
  try {
    process.env.TZ = 'America/New_York'
    run()
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
}

describe('buildTrendBars', () => {
  it('always produces 30 bars in ascending date order, with the last as the anchor day', () => {
    const bars = buildTrendBars([], anchor, 'total', [])
    expect(bars).toHaveLength(30)
    expect(bars[29]).toMatchObject({ from: today, to: today })
    expect(bars[28].from).toBe(yesterday)
  })

  it.each([
    [60, '2026-06-01', '2026-05-31'],
    [90, '2026-05-02', '2026-05-01'],
    [180, '2026-02-01', '2026-01-31']
  ] as const)('shows %i calendar days including older archived data', (span, first, before) => {
    const end = new Date(2026, 6, 30, 12).getTime()
    const bars = buildTrendBars([
      day(before, 999, 0),
      day(first, 200, 50),
      day('2026-07-30', 10, 0),
      day('2026-07-31', 999, 0)
    ], end, 'total', [first], days(span))
    expect(bars).toHaveLength(span)
    expect(bars[0]).toMatchObject({ from: first, total: 250, usedDays: 1, archivedDays: 1 })
    expect(bars[0].segments).toEqual([
      { provider: 'Anthropic', value: 200, archived: 200 }, { provider: 'OpenAI', value: 50, archived: 50 }
    ])
    expect(bars.at(-1)).toMatchObject({ from: '2026-07-30', total: 10 })
    expect(bars.filter(b => b.total > 0)).toHaveLength(2)
    expect(bars[1]).toMatchObject({ total: 0, segments: [] })
    const single = buildTrendBars([day(first, 200, 50)], end, 'Codex', [first], days(span))
    expect(single[0]).toMatchObject({ total: 50, segments: [{ provider: 'OpenAI', value: 50, archived: 50 }] })
  })

  it('uses consecutive local dates across daylight-saving changes and year boundaries', () => {
    inNewYork(() => {
      for (const [end, first, last] of [
        [new Date(2026, 10, 1, 23, 30), '2026-08-04', '2026-11-01'],
        [new Date(2026, 2, 9, 0, 30), '2025-12-10', '2026-03-09']
      ] as const) {
        const bars = buildTrendBars([], end.getTime(), 'total', [], days(90))
        expect(new Set(bars.map(b => b.from)).size).toBe(90)
        expect(bars.filter(b => inWindow(b.from, 'd7', end.getTime()))).toHaveLength(7)
        expect(bars[0].from).toBe(first)
        expect(bars.at(-1)?.from).toBe(last)
        expect(bars.every(b => b.total === 0 && b.segments.length === 0)).toBe(true)
      }
    })
  })

  it('combined mode: segments by provider in the fixed order Anthropic→OpenAI→…, with the segments summing to the total', () => {
    const bars = buildTrendBars([day(today, 300, 100)], anchor, 'total', [])
    const b = bars[29]
    expect(b.total).toBe(400)
    expect(b.segments.map((s) => s.provider)).toEqual(['Anthropic', 'OpenAI'])
    expect(b.segments.map((s) => s.value)).toEqual([300, 100])
  })

  it('splits by provider rather than agent side when one agent used several providers', () => {
    // For example, an agent using both claude-* and gemini-* (byProvider is merged by model name in the
    // engine)
    const bars = buildTrendBars(
      [day(today, 300, 0, { Anthropic: 200, Google: 100 })],
      anchor,
      'total',
      []
    )
    expect(bars[29].segments.map((s) => s.provider)).toEqual(['Anthropic', 'Google'])
    expect(bars[29].total).toBe(300)
  })

  it('combined mode: only one provider has volume → only one segment (a zero produces no empty segment)', () => {
    const bars = buildTrendBars([day(today, 300, 0)], anchor, 'total', [])
    expect(bars[29].segments).toEqual([{ provider: 'Anthropic', value: 300, archived: 0 }])
  })

  it('single-side mode (filtering by agent side) still works: only that side counts and it degenerates to one segment', () => {
    const cl = buildTrendBars([day(today, 300, 100)], anchor, 'Claude', [])
    expect(cl[29].total).toBe(300)
    expect(cl[29].segments).toEqual([{ provider: 'Anthropic', value: 300, archived: 0 }])
    const cx = buildTrendBars([day(today, 300, 100)], anchor, 'Codex', [])
    expect(cx[29].total).toBe(100)
    expect(cx[29].segments).toEqual([{ provider: 'OpenAI', value: 100, archived: 0 }])
  })

  it('Grok mode reads the grok side and degenerates to one xAI segment (D4; #124)', () => {
    const row = { day: today, bySide: { claude: 300, codex: 100, grok: 40, antigravity: 0 }, byProvider: {} }
    const gk = buildTrendBars([row], anchor, 'Grok', [])
    expect(gk[29].total).toBe(40)
    expect(gk[29].segments).toEqual([{ provider: 'xAI', value: 40, archived: 0 }])
    // The other sides' volume must not leak into Grok mode
    const empty = buildTrendBars(
      [{ day: today, bySide: { claude: 300, codex: 100, grok: 0, antigravity: 0 }, byProvider: {} }],
      anchor,
      'Grok',
      []
    )
    expect(empty[29].total).toBe(0)
    expect(empty[29].segments).toEqual([])
  })

  it('Antigravity mode reads the antigravity side and degenerates to one Google segment (D4; project-detail::REQ-002/AC-04)', () => {
    const row = { day: today, bySide: { claude: 300, codex: 100, grok: 0, antigravity: 40 }, byProvider: {} }
    const ag = buildTrendBars([row], anchor, 'Antigravity', [])
    expect(ag[29].total).toBe(40)
    expect(ag[29].segments).toEqual([{ provider: 'Google', value: 40, archived: 0 }])
    // The other sides' volume stays out of it, and its own stays out of theirs
    expect(buildTrendBars([row], anchor, 'Claude', [])[29].total).toBe(300)
    expect(TREND_MODE_LABEL['Antigravity']).toBe('Antigravity')
  })

  it('an unknown model\'s volume still enters a segment: the key is produced by providerOf and consumed by PROVIDER_ORDER', () => {
    // Since the key type was tightened to Provider, a producer and consumer that disagree on the
    // **spelling** of a key are caught by typecheck. What that cannot catch is the *runtime* question
    // this case asks: does an unrecognised model's volume actually land in a segment at all, rather
    // than being dropped on the way through? So the key is still built with providerOf rather than
    // written as a literal — the point is the pipeline, not the name.
    const key = providerOf('llama-4-70b')
    const bars = buildTrendBars(
      [{ day: today, bySide: { claude: 0, codex: 0, grok: 0, antigravity: 0 }, byProvider: { [key]: 42 } }],
      anchor,
      'total',
      []
    )
    expect(bars[29].total).toBe(42)
    expect(bars[29].segments).toEqual([{ provider: key, value: 42, archived: 0 }])
  })

  it('a day with no data: total 0, no segments', () => {
    const bars = buildTrendBars([], anchor, 'total', [])
    expect(bars[0].total).toBe(0)
    expect(bars[0].segments).toEqual([])
  })

  it('an archived day is all archived (the UI draws the hatching from it)', () => {
    const bars = buildTrendBars([day(yesterday, 5, 0)], anchor, 'total', [yesterday])
    expect(bars[28].segments).toEqual([{ provider: 'Anthropic', value: 5, archived: 5 }])
    expect(bars[29].archivedDays).toBe(0)
  })

  it('historical days outside the window do not enter the 30 bars', () => {
    const old = localDay(anchor - 60 * 86_400_000)
    const bars = buildTrendBars([day(old, 999, 0), day(today, 1, 0)], anchor, 'total', [])
    expect(bars.some((b) => b.from === old)).toBe(false)
    expect(bars[29].total).toBe(1)
  })
})

describe('buildTrendBars · weeks and months', () => {
  // token-stats::REQ-002/AC-02
  it.each([
    [13, weeks(13), [2026, 12, 16], '2026-09-21', '2026-12-14', '2026-12-20'],
    [26, weeks(26), [2026, 12, 16], '2026-06-22', '2026-12-14', '2026-12-20'],
    [52, weeks(52), [2026, 12, 16], '2025-12-22', '2026-12-14', '2026-12-20'],
    // A Sunday ends its week and a Monday starts the next
    [13, weeks(13), [2026, 12, 20], '2026-09-21', '2026-12-14', '2026-12-20'],
    [13, weeks(13), [2026, 12, 21], '2026-09-28', '2026-12-21', '2026-12-27'],
    // From a 31st, the months before include shorter ones
    [12, months(12), [2026, 3, 31], '2025-04-01', '2026-03-01', '2026-03-31'],
    [24, months(24), [2026, 3, 31], '2024-04-01', '2026-03-01', '2026-03-31'],
    [48, months(48), [2024, 2, 1], '2020-03-01', '2024-02-01', '2024-02-29']
  ] as Array<[number, TrendChoice, [number, number, number], string, string, string]>)('%i %o from %o: whole consecutive periods, the last holding the anchor day', (count, choice, [year, month, date], first, lastFrom, lastTo) => {
    inNewYork(() => {
      const bars = buildTrendBars([], at(year, month, date), 'total', [], choice)
      expect(bars).toHaveLength(count)
      expect(bars[0].from).toBe(first)
      expect(bars.at(-1)).toMatchObject({ from: lastFrom, to: lastTo })
      const gaps = bars.slice(1).map((b, i) => Date.parse(`${b.from}T00:00:00Z`) - Date.parse(`${bars[i].to}T00:00:00Z`))
      expect(new Set(gaps), 'each bar starts the day after the one before it ends').toEqual(new Set([86_400_000]))
    })
  })

  // token-stats::REQ-008/AC-01. Powers of two, so that a total names the days it holds
  it('a bar is the sum of its days, and nothing after the anchor day or before the first bar counts', () => {
    const week = buildTrendBars([
      day('2026-09-20', 32, 0), day('2026-09-21', 16, 0),
      day('2026-12-13', 8, 0), day('2026-12-14', 4, 0), day('2026-12-16', 2, 1), day('2026-12-17', 64, 0)
    ], at(2026, 12, 16), 'total', [], weeks(13))
    expect([week[0].total, week[11].total, week[12].total]).toEqual([16, 8, 7])
    expect(week[12].segments).toEqual([
      { provider: 'Anthropic', value: 6, archived: 0 }, { provider: 'OpenAI', value: 1, archived: 0 }
    ])
    const month = buildTrendBars([
      day('2025-03-31', 32, 0), day('2025-04-01', 16, 0),
      day('2026-02-28', 8, 0), day('2026-03-01', 4, 0), day('2026-03-30', 2, 0), day('2026-03-31', 64, 0)
    ], at(2026, 3, 30), 'total', [], months(12))
    expect([month[0].total, month[10].total, month[11].total]).toEqual([16, 8, 6])
  })

  // token-stats::REQ-008/AC-02
  it('`all` starts at the period of the first day with usage on any side, whichever side is shown', () => {
    inNewYork(() => {
      const rows = [
        // No date and no usage: neither is a first use
        day('0000-unknown', 9, 0), day('2025-06-01', 0, 0),
        day('2025-12-17', 0, 5), day('2026-04-15', 7, 0)
      ]
      // The clocks go forward in between, so the Mondays are an hour short of whole weeks apart
      for (const mode of ['total', 'Claude', 'Codex'] as const) {
        const bars = buildTrendBars(rows, at(2026, 4, 15), mode, [], weeks('all'))
        expect(bars, mode).toHaveLength(18)
        expect(bars[0].from, mode).toBe('2025-12-15')
      }
      const month = buildTrendBars([day('2024-11-30', 1, 0)], at(2026, 4, 15), 'total', [], months('all'))
      expect(month).toHaveLength(18)
      expect(month[0]).toMatchObject({ from: '2024-11-01', to: '2024-11-30', total: 1 })
    })
  })

  it.each([
    ['a recent first use', [day('2026-12-01', 1, 0)]],
    ['no usage', []],
    ['usage after the anchor day only', [day('2026-12-17', 1, 0)]]
  ])('`all` with %s draws the unit\'s smallest count', (_, rows) => {
    expect(buildTrendBars(rows, at(2026, 12, 16), 'total', [], weeks('all'))).toHaveLength(13)
    expect(buildTrendBars(rows, at(2026, 12, 16), 'total', [], months('all'))).toHaveLength(12)
  })

  // token-stats::REQ-008/AC-03, token-stats::REQ-008/AC-05
  it('keeps apart what archived days add to each provider, and counts the days the mode has usage on', () => {
    const rows = [day('2026-12-14', 30, 0), day('2026-12-15', 10, 5)]
    const last = (mode: 'total' | 'Codex') => buildTrendBars(rows, at(2026, 12, 16), mode, ['2026-12-14'], weeks(13)).at(-1)
    expect(last('total')).toMatchObject({
      total: 45, usedDays: 2, archivedDays: 1,
      segments: [{ provider: 'Anthropic', value: 40, archived: 30 }, { provider: 'OpenAI', value: 5, archived: 0 }]
    })
    expect(last('Codex')).toMatchObject({ total: 5, usedDays: 1, archivedDays: 0 })
  })
})

describe('the trend choice', () => {
  const chosen: TrendChoice = { trendUnit: 'month', trendSpan: 180, trendWeeks: 'all', trendMonths: 48 }

  // token-stats::REQ-002/AC-10
  it.each([
    ['trendUnit', ['hour', 1, null, undefined], 'day'],
    ['trendSpan', [45, '60', 'all', undefined], 30],
    ['trendWeeks', [12, '26', null, undefined], 13],
    ['trendMonths', [13, true, {}, undefined], 12]
  ] as const)('an invalid or absent %s falls back alone in a file, and refuses the whole choice at the process boundary', (field, bad, fallback) => {
    for (const value of bad) {
      expect(readTrendChoice({ ...chosen, [field]: value })).toEqual({ ...chosen, [field]: fallback })
      expect(parseTrendChoice({ ...chosen, [field]: value })).toBeNull()
    }
  })

  it('the process boundary takes a whole choice as a new object holding nothing else', () => {
    const raw = { ...chosen, extra: 1 }
    expect(parseTrendChoice(raw)).toEqual(chosen)
    expect(parseTrendChoice(null)).toBeNull()
    expect(parseTrendChoice(30)).toBeNull()
  })

  it('travels as one launch argument', () => {
    expect(trendChoiceFromArg(trendChoiceArg(chosen))).toEqual(chosen)
    expect(trendChoiceFromArg('week,45,26,all')).toEqual({ trendUnit: 'week', trendSpan: 30, trendWeeks: 26, trendMonths: 'all' })
    expect(trendChoiceFromArg('')).toEqual({ trendUnit: 'day', trendSpan: 30, trendWeeks: 13, trendMonths: 12 })
  })

  // token-stats::REQ-002/AC-14
  it('a count belongs to the unit shown and leaves the other units\' counts', () => {
    const week = withCount({ ...chosen, trendUnit: 'week' }, 26)
    expect(week).toEqual({ trendUnit: 'week', trendSpan: 180, trendWeeks: 26, trendMonths: 48 })
    expect(selectedCount(week)).toBe(26)
    expect(selectedCount({ ...week, trendUnit: 'day' })).toBe(180)
  })
})
