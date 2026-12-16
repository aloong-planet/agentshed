// What the trend chart writes about a week's and a month's bar. A day's axis labels are in `./axis.test.ts`,
// where their text meets the thinning.
import { describe, it, expect } from 'vitest'
import { axisText, barTip } from './trend-labels'
import { layoutAxisLabels } from './axis'
import type { TrendBar, TrendUnit } from './trend'
import type { Language } from './i18n'

const TODAY = '2026-12-16'
/** Chinese text by code point: the repository's sources hold none outside the dictionaries */
const YEAR = String.fromCharCode(0x5e74)
const MONTH = String.fromCharCode(0x6708)

/** The labels of bars starting on these days, each given the one before it */
const labels = (unit: TrendUnit, lang: Language, days: string[]): string[] =>
  days.map((day, i) => axisText(unit, lang, TODAY, day, i ? days[i - 1] : null))

// token-stats::REQ-008/AC-06
describe('axisText', () => {
  it('a week is its Monday\'s whole date, with the year where the labels change year', () => {
    expect(labels('week', 'en', ['2026-11-30', '2026-12-07', '2026-12-14'])).toEqual(['11/30', '12/7', '12/14'])
    expect(labels('week', 'en', ['2025-12-22', '2025-12-29', '2026-01-05'])).toEqual(['12/22/2025', '12/29', '1/5/2026'])
    expect(labels('week', 'zh', ['2025-12-22', '2025-12-29', '2026-01-05'])).toEqual(['2025/12/22', '12/29', '2026/1/5'])
  })

  it('a month is its name, with the year on the first label and on the first of each new year', () => {
    expect(labels('month', 'en', ['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01'])).toEqual(['Nov 2025', 'Dec', 'Jan 2026', 'Feb'])
    expect(labels('month', 'zh', ['2025-12-01', '2026-01-01', '2026-02-01']))
      .toEqual([`2025${YEAR}12${MONTH}`, `2026${YEAR}1${MONTH}`, `2${MONTH}`])
  })

  it('a year whose first label does not fit is carried by the next one that does', () => {
    const bars = ['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01'].map((day) => ({ day, total: 1 }))
    // 6px a character: "Jan 2026" at 100 would run into "Dec" at 80, and February, at 170, is clear of it
    const out = layoutAxisLabels(bars, [25, 80, 100, 170], 400, (t) => t.length * 6, (day, prev) => axisText('month', 'en', TODAY, day, prev))
    expect(out.map((l) => l.text)).toEqual(['Nov 2025', 'Dec', 'Feb 2026'])
  })
})

describe('barTip', () => {
  const bar = (o: Partial<TrendBar>): TrendBar => ({
    from: '2026-09-28', to: '2026-10-04', total: 40, usedDays: 2, archivedDays: 0,
    segments: [{ provider: 'Anthropic', value: 30, archived: 0 }, { provider: 'OpenAI', value: 10, archived: 0 }],
    ...o
  })
  const tip = (o: Partial<TrendBar>, unit: TrendUnit, lang: Language = 'en'): string[] =>
    barTip(bar(o), unit, TODAY, lang, String).split('\n')

  // token-stats::REQ-008/AC-04
  it.each([
    ['day', { from: '2026-12-16', to: '2026-12-16' }, '12/16'],
    ['week', {}, '9/28 – 10/4'],
    ['week', { from: '2025-12-29', to: '2026-01-04' }, '12/29/2025 – 1/4'],
    ['week', { from: '2026-12-14', to: '2026-12-20' }, '12/14 – 12/20 (this week so far)'],
    ['month', { from: '2026-11-01', to: '2026-11-30' }, 'Nov 2026'],
    ['month', { from: '2026-12-01', to: '2026-12-31' }, 'Dec 2026 (this month so far)']
  ] as const)('%s %o is named %s', (unit, dates, name) => {
    expect(tip(dates, unit)).toEqual([`${name} · total 40`, 'Anthropic  30  75%', 'OpenAI  10  25%'])
  })

  it('a week that ends on the current day is still the current one', () => {
    expect(barTip(bar({}), 'week', '2026-10-04', 'en', String)).toContain('9/28 – 10/4 (this week so far)')
    expect(barTip(bar({}), 'week', '2026-10-05', 'en', String)).not.toContain('so far')
  })

  // token-stats::REQ-008/AC-05
  it('says a bar is archived when all its days with usage are, and how many are when only some are', () => {
    expect(tip({ archivedDays: 2 }, 'week')[0]).toBe('9/28 – 10/4 · total 40 · archived (source files cleaned up)')
    expect(tip({ archivedDays: 2 }, 'week')).toHaveLength(3)
    expect(tip({ archivedDays: 1 }, 'week')).toEqual([
      '9/28 – 10/4 · total 40', 'Anthropic  30  75%', 'OpenAI  10  25%', '1 day archived (source files cleaned up)'
    ])
    expect(tip({ archivedDays: 2, usedDays: 3 }, 'month').at(-1)).toBe('2 days archived (source files cleaned up)')
  })

  it('a bar with no usage says so', () => {
    expect(tip({ total: 0, segments: [], usedDays: 0 }, 'week')).toEqual(['9/28 – 10/4 · total 0', 'No usage'])
  })
})
