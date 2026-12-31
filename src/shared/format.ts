// Localised date and number formatting (ticket 12).
//
// Always go through the platform's built-in `Intl` and **never hand-roll a rule table** — the same
// judgement as plurals (ADR-0014):
// grouping separators, date orders and relative-time wording differ enormously between languages, so
// writing them by hand is bound to be wrong and cannot be exhaustive.
//
// **Unit symbols (B / KB / MB / ms) are not translated**: they are notation rather than natural
// language, handled the same way as type notation
// (`string|null`) and provider names, and do not enter the dictionaries. Token amounts are the exception, by the
// owner's ruling of 2026-12-31: Chinese writes them in its own units (`formatTokens`).
import { dictOf, type Language } from './i18n'

/**
 * A local-time-zone day key, YYYY-MM-DD. **The join key** between a usage row, a trend bar and a time
 * window — the three have to cut days the same way or a window silently drops a day, so the rule is
 * stated once rather than copied into each consumer.
 *
 * Deliberately hand-built rather than `Intl`: this is a key, not a display string. `Intl` would give a
 * localised rendering that changes with the interface language, which is precisely what a key must not
 * do.
 */
export function localDay(ms: number): string {
  const d = new Date(ms)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** The uniform degraded representation for a missing value or a non-finite number — NaN is never shown */
const DASH = '—'

const isFinite_ = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** The locale tag Intl uses shares its source with the dictionaries' htmlLang, so it is not written twice */
const tag = (lang: Language): string => dictOf(lang).htmlLang

/**
 * Relative time: today / yesterday / N days ago / N months ago.
 *
 * Uses `Intl.RelativeTimeFormat` rather than concatenating "N + days ago": the position of the measure
 * word and the plural form differ per language
 * (Russian "5 дней назад" vs "1 день назад"), so concatenation is bound to be wrong. `numeric: 'auto'` lets
 * 0 and 1 day fall to each language's idiomatic words (today/yesterday) rather than a robotic "0 days ago".
 */
export function relativeDays(lang: Language, days: number | null): string {
  if (!isFinite_(days)) return DASH
  const d = Math.max(0, Math.floor(days))
  const rtf = new Intl.RelativeTimeFormat(tag(lang), { numeric: 'auto' })
  if (d < 30) return rtf.format(-d, 'day')
  return rtf.format(-Math.floor(d / 30), 'month')
}

/**
 * The date group label (month/day + weekday).
 *
 * **Must be stable for the same day within one language**: `dayGroups` uses it as the grouping key, and
 * a churning label would split one day
 * into two groups. So it takes only the date part, with no time.
 */
export function dayLabel(lang: Language, ms: number): string {
  if (!isFinite_(ms)) return DASH
  return new Intl.DateTimeFormat(tag(lang), {
    month: 'long',
    day: 'numeric',
    weekday: 'short'
  }).format(new Date(ms))
}

/** Large number grouping (1,234 / 1 234 / 1.234), following the current language */
export function formatCount(lang: Language, n: number): string {
  if (!isFinite_(n)) return DASH
  return new Intl.NumberFormat(tag(lang)).format(n)
}

/**
 * An amount in Chinese's own units, ten thousand (wan) and a hundred million (yi), with at most one decimal; plain below
 * ten thousand. Rounding up to the next unit takes that unit: 99,999,999 is 1.0 yi, never 10000.0 wan.
 */
export function inMyriads(n: number, minDecimals: 0 | 1): string {
  return new Intl.NumberFormat(tag('zh'), {
    notation: 'compact',
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: 1
  }).format(n)
}

/**
 * A token amount, rounded to be read at a glance (i18n::REQ-004): in Chinese's own units in Chinese; `12k`, `3.4M`
 * and `1.2B` in every other language, as notation of the same kind as KB / MB.
 */
export function formatTokens(lang: Language, n: number): string {
  if (!isFinite_(n)) return DASH
  if (lang === 'zh') return inMyriads(n, n < 10_000 ? 0 : 1)
  // The billions tier must be checked before the millions tier: otherwise 12.4B displays as 12400.0M, and
  // five digits do not read as a magnitude
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(n)
}

/**
 * Byte sizes: the number is formatted by language and **the unit symbol is not translated**.
 * A negative is treated as meaningless input rather than "negative bytes", degrading as a non-finite
 * value does.
 */
export function formatBytes(lang: Language, n: number): string {
  if (!isFinite_(n) || n < 0) return DASH
  const nf = (v: number, digits = 0): string =>
    new Intl.NumberFormat(tag(lang), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    }).format(v)
  if (n < 1024) return `${nf(n)} B`
  if (n < 1024 * 1024) return `${nf(n / 1024, 1)} KB`
  return `${nf(n / (1024 * 1024), 1)} MB`
}

/**
 * The "month/day" used by axis labels, following the language's order (ticket 12).
 *
 * The arguments are the month and day as **numbers** rather than a timestamp: the axis's candidate
 * labels are sliced out of `YYYY-MM-DD` in the first place,
 * and reassembling a timestamp just to format it would introduce time zone problems for nothing. A date
 * in 2001 is fabricated purely to obtain the order —
 * the year never appears in the output (only the month and day fields are requested).
 */
export function monthDay(lang: Language, mon: number, dom: number): string {
  if (!isFinite_(mon) || !isFinite_(dom)) return DASH
  return new Intl.DateTimeFormat(tag(lang), { month: 'numeric', day: 'numeric' }).format(
    new Date(2001, mon - 1, dom)
  )
}

/** A month's name, for an axis label whose year is already known: "Dec" */
export function monthName(lang: Language, mon: number): string {
  if (!isFinite_(mon)) return DASH
  return new Intl.DateTimeFormat(tag(lang), { month: 'short' }).format(new Date(2001, mon - 1, 1))
}

/** A month with its year: "Dec 2026" */
export function monthYear(lang: Language, year: number, mon: number): string {
  if (!isFinite_(year) || !isFinite_(mon)) return DASH
  return new Intl.DateTimeFormat(tag(lang), { year: 'numeric', month: 'short' }).format(new Date(year, mon - 1, 1))
}

/** A date with its year, in figures: "12/22/2025" */
export function fullDate(lang: Language, year: number, mon: number, dom: number): string {
  if (!isFinite_(year) || !isFinite_(mon) || !isFinite_(dom)) return DASH
  return new Intl.DateTimeFormat(tag(lang), { year: 'numeric', month: 'numeric', day: 'numeric' }).format(
    new Date(year, mon - 1, dom)
  )
}

/**
 * A moment as weekday, date and time — "Tuesday, Dec 15, 2:00 AM" — in the language's own order and clock, for a
 * limit window's reset (plan-usage::REQ-007/AC-01)
 */
export function weekdayDateTime(lang: Language, ms: number): string {
  if (!isFinite_(ms)) return DASH
  return new Intl.DateTimeFormat(tag(lang), {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(new Date(ms))
}
