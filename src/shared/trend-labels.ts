// What the trend chart writes about a bar: its axis label and its tooltip (pure functions; which labels fit
// is `./axis`'s business). Dates go through `./format`, so their order follows the language.
import type { TrendBar, TrendUnit } from './trend'
import { PROVIDER_LABEL } from './provider'
import { fullDate, monthDay, monthName, monthYear } from './format'
import { dictOf, type Language } from './i18n'

const partsOf = (day: string): [year: number, month: number, date: number] => [
  Number(day.slice(0, 4)),
  Number(day.slice(5, 7)),
  Number(day.slice(8, 10))
]

/**
 * The axis label of the bar starting on `day`, given the first day of the bar labelled before it (null for
 * the first label). A day drops its month until the month changes. A week always keeps its Monday's whole
 * date, because a bare number beside "week" reads as the week's number (token-stats::REQ-008/AC-06).
 */
export function axisText(unit: TrendUnit, lang: Language, today: string, day: string, prev: string | null): string {
  const [year, month, date] = partsOf(day)
  if (unit === 'week') {
    return year === partsOf(prev ?? today)[0] ? monthDay(lang, month, date) : fullDate(lang, year, month, date)
  }
  if (unit === 'month') {
    return prev !== null && partsOf(prev)[0] === year ? monthName(lang, month) : monthYear(lang, year, month)
  }
  return prev !== null && partsOf(prev)[1] === month ? String(date) : monthDay(lang, month, date)
}

/** The days a bar covers, as its tooltip names them (token-stats::REQ-008/AC-04) */
function barName(bar: TrendBar, unit: TrendUnit, today: string, lang: Language): string {
  const { tipSoFar } = dictOf(lang).token
  const [year, month, date] = partsOf(bar.from)
  if (unit === 'day') return monthDay(lang, month, date)
  const current = bar.to >= today
  if (unit === 'month') return `${monthYear(lang, year, month)}${current ? tipSoFar.month : ''}`
  const [, toMonth, toDate] = partsOf(bar.to)
  const from = year === partsOf(today)[0] ? monthDay(lang, month, date) : fullDate(lang, year, month, date)
  return `${from} – ${monthDay(lang, toMonth, toDate)}${current ? tipSoFar.week : ''}`
}

/** The hover breakdown: the bar's total, each provider's amount and share, and how much of it is archived */
export function barTip(bar: TrendBar, unit: TrendUnit, today: string, lang: Language, amount: (n: number) => string): string {
  const t = dictOf(lang)
  const allArchived = bar.archivedDays > 0 && bar.archivedDays === bar.usedDays
  const head = t.token.tipTotal(barName(bar, unit, today, lang), amount(bar.total))
  if (bar.total === 0) return `${head}\n${t.token.tipNoUsage}`
  return [
    allArchived ? `${head}${t.token.tipArchived}` : head,
    ...bar.segments.map(
      (s) =>
        `${PROVIDER_LABEL[s.provider] ?? t.label.providerOther}  ${amount(s.value)}  ${Math.round((s.value / bar.total) * 100)}%`
    ),
    ...(bar.archivedDays > 0 && !allArchived ? [t.token.tipArchivedDays(bar.archivedDays)] : [])
  ].join('\n')
}
