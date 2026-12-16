// Shared token visualisation pieces: number formatting, the summary card, the trend bar chart, and
// the model breakdown bars.
// Shared by the project overview tab and the Agents page's Token section: the same data source, differing
// only in the grouping key.
import { BarTip } from './BarTip'
import { useTrendChoice } from './TrendChoice'
import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import type { ModelUsage, TokenStats, UsageRow } from '@shared/domain'
import { sliceUsage, USAGE_WINDOWS, windowStart, type UsageSlice, type UsageWindow } from '@shared/usage'

/**
 * Compact notation for token counts. **Deliberately not localised** (settled 2026-08-09): k / M / B are
 * notation of the same kind as KB / MB / ms
 * and are common to every language; switching to Intl's compact form would render other languages in
 * their own myriad-based groupings, which is a separate product decision.
 */
export function fmtTok(n: number): string {
  // The billions tier must be checked before the millions tier: otherwise 12.4B displays as 12400.0M, and
  // five digits do not read as a magnitude
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(n)
}

/**
 * The four time windows **are** the selector (spec G1): each card shows that window's total and
 * clicking it scopes the page. Below them, outside any card, the composition of whichever window is
 * selected — it cuts the same number the side figures cut, along a different axis, so the two are
 * siblings rather than one containing the other (G8).
 *
 * The window is cut against `anchor` — the shared current display clock, so "today"
 * always means the same day as the trend chart's last bar (G2).
 */
/** The window's own label, so a caller can name the selected window outside the card row */
export function useWindowLabel(): (w: UsageWindow) => string {
  const t = useDict()
  const { choice } = useTrendChoice()
  return (w) =>
    w === 'all' ? t.token.winAll : w === 'today' ? t.token.winToday : w === 'd7' ? t.token.winD7 : spanLabel(choice, t)
}

/** What the trend charts span, as the fourth card names it */
function spanLabel(choice: TrendChoice, t: Locale): string {
  const { trendUnit, trendSpan, trendWeeks, trendMonths } = choice
  if (trendUnit === 'week') return trendWeeks === 'all' ? t.token.winAllWeeks : t.token.winWeeks(trendWeeks)
  if (trendUnit === 'month') return trendMonths === 'all' ? t.token.winAllMonths : t.token.winMonths(trendMonths)
  return t.token.winDays(trendSpan)
}

export function TotalsCards({
  slice,
  rows,
  anchor,
  window: win,
  onWindow
}: {
  /** The selected window's figures; passed in because the caller also renders them elsewhere */
  slice: UsageSlice
  rows: UsageRow[]
  anchor: number
  window: UsageWindow
  onWindow: (w: UsageWindow) => void
}): JSX.Element {
  const t = useDict()
  const label = useWindowLabel()
  const { choice } = useTrendChoice()
  // Every window's own total, so a card can show it without being selected. Cheap on the measured
  // data (hundreds of rows), and it keeps "what does that window hold" answerable before clicking.
  const totals = useMemo(
    () => Object.fromEntries(USAGE_WINDOWS.map((w) => [w, sliceUsage(rows, w, anchor, choice).total])) as Record<UsageWindow, number>,
    [rows, anchor, choice]
  )
  const c = slice.composition
  const pct = (v: number): number => (slice.total ? (v / slice.total) * 100 : 0)
  // A bucket at exactly zero draws **nothing**. The segments carry a minimum width so the smallest
  // non-zero one survives rounding, and that floor turns a zero into a visible sliver — a drawing of
  // usage that does not exist. "Small" and "none" have to stay distinguishable.
  const seg = (v: number, cls: string): JSX.Element | null =>
    v > 0 ? <i className={cls} style={{ width: `${pct(v).toFixed(4)}%` }} /> : null
  // Two decimals only where one would round a real share to 0.0% — on real data output sits near
  // 0.28%. Above 1% the extra digit just makes the three legend figures look inconsistent.
  const share = (v: number): string => `${pct(v).toFixed(pct(v) < 1 ? 2 : 1)}%`
  return (
    <>
      <div className="tot-row">
        {USAGE_WINDOWS.map((w) => (
          <button
            key={w}
            type="button"
            className={`tot-c ${w === win ? 'on' : ''} ${totals[w] ? '' : 'zero'}`}
            aria-pressed={w === win}
            onClick={() => onWindow(w)}
          >
            <div className="k">{label(w)}</div>
            <div className="v">{fmtTok(totals[w])}</div>
          </button>
        ))}
      </div>
      {/* A window with no usage draws no bar: a zero-width bar is a drawing of nothing (G5) */}
      {slice.total > 0 && (
        <div className="comp-block">
          <div className="comp">
            {seg(c.cacheRead, 'comp-rd')}
            {seg(c.uncachedInput, 'comp-in')}
            {seg(c.output, 'comp-ou')}
          </div>
          {/* The smallest bucket is a fraction of a percent on real data, so the legend — not the
              width — is where its number can actually be read (G9) */}
          <div className="comp-lg">
            <span title={t.token.compTipCacheRead(fmtTok(c.cacheRead))}>
              <i className="comp-rd" />
              {t.token.compCacheRead} <b>{share(c.cacheRead)}</b>
            </span>
            <span title={t.token.compTipUncached(fmtTok(c.uncachedInput))}>
              <i className="comp-in" />
              {t.token.compUncached} <b>{share(c.uncachedInput)}</b>
            </span>
            <span title={t.token.compTipOutput(fmtTok(c.output))}>
              <i className="comp-ou" />
              {t.token.compOutput} <b>{share(c.output)}</b>
            </span>
          </div>
        </div>
      )}
    </>
  )
}

import {
  buildTrendBars,
  selectedCount,
  TREND_COUNTS,
  TREND_MODE_LABEL,
  TREND_UNITS,
  withCount,
  type TrendBar,
  type TrendChoice,
  type TrendMode
} from '@shared/trend'
import { axisText, barTip } from '@shared/trend-labels'
import { layoutAxisLabels } from '@shared/axis'
import { valueTicks } from '@shared/value-axis'
import { PROVIDER_ORDER, PROVIDER_LABEL, providerOf } from '@shared/provider'
import type { Locale } from '@shared/i18n'
import { localDay } from '@shared/format'
import { useDict, useLanguage } from './language'

/** provider → a CSS class suffix (the colours are in theme.css) */
const PROVIDER_CLASS: Record<string, string> = {
  Anthropic: 'anthropic',
  OpenAI: 'openai',
  Google: 'google',
  xAI: 'xai',
  other: 'other'
}

/**
 * The heading's choice of what the chart draws: the unit, the count of it, and how a bar is cut. Shared
 * geometry for live charts and the disabled startup placeholder.
 */
export function TrendChoiceControl({ choice, onChoice, disabled = false }: {
  choice: TrendChoice
  onChoice?: (choice: TrendChoice) => void
  disabled?: boolean
}): JSX.Element {
  const t = useDict()
  const unit = choice.trendUnit
  return (
    <>
      <span className="seg trend-units" role="group" aria-label={t.token.trendUnits}>
        {TREND_UNITS.map((u) => (
          <button key={u} type="button" className={u === unit ? 'on' : ''} aria-pressed={u === unit}
            disabled={disabled} onClick={() => onChoice?.({ ...choice, trendUnit: u })}>{t.token.trendUnit[u]}</button>
        ))}
      </span>
      <span className="trend-span-label">
        {t.token.trendPrefix}
        <span className="trend-span-options" role="group" aria-label={t.token.trendCounts[unit]}>
          {TREND_COUNTS[unit].map((count, i) => (
            // By position, so that the focus stays where it was when another unit's counts take the places
            <Fragment key={i}>
              {i > 0 && <span className="trend-span-separator" aria-hidden="true">/</span>}
              <button type="button" className="trend-span-choice" aria-pressed={count === selectedCount(choice)}
                disabled={disabled} onClick={() => onChoice?.(withCount(choice, count))}>
                {count === 'all' ? t.token.trendAll : count}
              </button>
            </Fragment>
          ))}
        </span>
        {t.token.trendSuffix[unit]}
      </span>
      <span>{t.token.trendContext[unit]}</span>
    </>
  )
}

/** The gap between bars closes as they grow many. `All` can draw hundreds, whose gaps may take a fifth of the
 * chart at most: a whole pixel each would leave the bars no width at all. */
export function barGap(count: number): string {
  if (count <= 13) return '10px'
  if (count <= 26) return '5px'
  if (count <= 30) return '3px'
  if (count <= 60) return '2px'
  return `min(1px, ${20 / count}%)`
}

/** The chosen days, weeks or months up to the common display clock; combined mode stacks providers. */
export function TrendChart({
  stats,
  anchor,
  archivedDays = [],
  window: win = 'all',
  choice,
  onChoice
}: {
  stats: TokenStats
  anchor: number
  /** Days whose source session files the agent cleaned up, with values from the local archive */
  archivedDays?: string[]
  /** Bars with no day inside the totals window are dimmed. */
  window?: UsageWindow
  choice: TrendChoice
  onChoice: (choice: TrendChoice) => void
}): JSX.Element {
  const lang = useLanguage()
  const t = useDict()
  const [mode, setMode] = useState<TrendMode>('total')
  const bars = useMemo(
    () => buildTrendBars(stats.byDay, anchor, mode, archivedDays, choice),
    [stats, anchor, mode, archivedDays, choice]
  )
  const unit = choice.trendUnit
  const today = localDay(anchor)
  const tips = new Map(bars.map((b) => [b.from, barTip(b, unit, today, lang, fmtTok)]))
  // The hovered bar, by its first day; a scan or another choice can take the bar away under the pointer
  const [hovered, setHovered] = useState<string | null>(null)
  const tip = hovered === null ? undefined : tips.get(hovered)
  const point = (e: MouseEvent): void =>
    setHovered((e.target as Element).closest<HTMLElement>('.col')?.dataset['day'] ?? null)
  const start = windowStart(win, anchor, choice)
  const largest = Math.max(...bars.map((b) => b.total))
  // A view with no usage has nothing to scale: 1 only keeps the division below defined
  const max = largest || 1
  const chartRef = useRef<HTMLDivElement>(null)
  const axisRef = useRef<HTMLDivElement>(null)
  // Axis labels are pinned to real bar centres, so the layout is measured from the DOM after the bars
  // render; a width change re-lays out only the axis (the bars flex on their own)
  useEffect(() => {
    const chart = chartRef.current
    const axis = axisRef.current
    if (!chart || !axis) return
    const relayout = (): void => {
      renderAxisInto(axis, chart, bars, (day, prev) => axisText(unit, lang, today, day, prev))
    }
    relayout()
    const ro = new ResizeObserver(relayout)
    ro.observe(chart)
    return () => ro.disconnect()
  }, [bars, lang, unit, today])
  // The legend lists only providers that actually appear within the window (in the fixed order)
  const usedProviders = PROVIDER_ORDER.filter((p) => bars.some((b) => b.segments.some((s) => s.provider === p)))

  return (
    <div>
      <div className="grp-t trend-heading">
        <TrendChoiceControl choice={choice} onChoice={onChoice} />
        <span className="seg">
          {/* Derived from the label Record rather than written out, so the mode bar is complete by
              construction — a new mode lands in TREND_MODE_LABEL (typecheck-forced) and appears here */}
          {(Object.keys(TREND_MODE_LABEL) as TrendMode[]).map((m) => (
            <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
              {TREND_MODE_LABEL[m] ?? t.label.trendTotal}
            </button>
          ))}
        </span>
      </div>
      <div
        className="chart"
        ref={chartRef}
        style={{ gap: barGap(bars.length) }}
        // Over: the bars changing under a resting pointer. Move: the tooltip again, after a scroll took it away.
        onMouseOver={point}
        onMouseMove={point}
        onMouseLeave={() => setHovered(null)}
      >
        {/* First, so that the bars paint over its lines */}
        <div className="yaxis">
          {valueTicks(largest).map((tick) => (
            <div key={tick.value} className="ytick" style={{ bottom: `${(tick.value / max) * 100}%` }}>
              <span>{tick.text}</span>
            </div>
          ))}
        </div>
        {bars.map((b) => (
          <div
            key={b.from}
            className={`col ${start !== null && b.to < start ? 'out' : ''}`}
            style={{ height: `${Math.max(1.5, Math.round((b.total / max) * 100))}%` }}
            data-tip={tips.get(b.from)}
            data-day={b.from}
          >
            {/* From the bottom up: within a provider, the archived part lies below the rest */}
            {b.segments.flatMap((sg) =>
              [
                { amount: sg.archived, hatched: true },
                { amount: sg.value - sg.archived, hatched: false }
              ]
                .filter((part) => part.amount > 0)
                .map((part) => (
                  <div
                    key={`${sg.provider}${part.hatched}`}
                    className={`sp ${PROVIDER_CLASS[sg.provider] ?? 'other'} ${part.hatched ? 'arch' : ''}`}
                    style={{ height: `${(part.amount / b.total) * 100}%` }}
                  />
                ))
            )}
          </div>
        ))}
      </div>
      <div className="xaxis" ref={axisRef} />
      {hovered !== null && tip !== undefined && (
        <BarTip key={hovered} chart={chartRef} bars={bars} day={hovered} text={tip} onDismiss={() => setHovered(null)} />
      )}
      {mode === 'total' && usedProviders.length > 0 && (
        <div className="legend">
          {usedProviders.map((p) => (
            <span className="lg" key={p}>
              <span className={`sw ${PROVIDER_CLASS[p] ?? 'other'}`} />
              {PROVIDER_LABEL[p] ?? t.label.providerOther}
            </span>
          ))}
          <span className="lg-note">
            {t.token.legendNote[unit]}
            {win !== 'all' && t.token.legendDimNote[unit]}
          </span>
        </div>
      )}
    </div>
  )
}

// Text measurement reuses a single canvas, with the font taken from the axis container's computed style
// (a single truth with the CSS)
let measureCtx: CanvasRenderingContext2D | null = null
function axisMeasurer(axis: HTMLElement): (text: string) => number {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')
  const cs = getComputedStyle(axis)
  const ctx = measureCtx
  if (!ctx) return (t) => t.length * 6
  ctx.font = `${cs.fontSize} ${cs.fontFamily}`
  return (t) => ctx.measureText(t).width
}

/** Write the label layout into the axis container (absolutely positioned spans whose data-day matches a
 * bar) */
function renderAxisInto(
  axis: HTMLElement,
  chart: HTMLElement,
  bars: TrendBar[],
  textOf: (day: string, prev: string | null) => string
): void {
  const width = axis.clientWidth
  const cols = Array.from(chart.querySelectorAll<HTMLElement>('.col'))
  if (!width || cols.length !== bars.length) return
  // Bar centres are converted from rects relative to the axis container — not relying on offsetParent
  // (a bar's positioned ancestor is not the chart)
  const axisLeft = axis.getBoundingClientRect().left
  const centers = cols.map((c) => {
    const r = c.getBoundingClientRect()
    return r.left + r.width / 2 - axisLeft
  })
  const labels = layoutAxisLabels(
    bars.map((b) => ({ day: b.from, total: b.total })),
    centers,
    width,
    axisMeasurer(axis),
    textOf
  )
  axis.innerHTML = labels
    .map((l) => `<span style="left:${l.left.toFixed(1)}px" data-day="${bars[l.index].from}">${l.text}</span>`)
    .join('')
}

/** One row of a usage list: a name, a bar in proportion to the list's largest row, and the figure */
export function BarRow({ cls, mono, name, title, total, max }: {
  cls: string
  mono?: boolean
  name: ReactNode
  title?: string
  total: number
  max: number
}): JSX.Element {
  return (
    <div className={`m ${cls}`}>
      <span className={mono ? 'nm2 mono' : 'nm2'} title={title}>{name}</span>
      <span className="tr">
        <i style={{ width: `${Math.max(1, Math.round((total / max) * 100))}%` }} />
      </span>
      <span className="num">{fmtTok(total)}</span>
    </div>
  )
}

export function ModelRow({ model, max, title }: { model: ModelUsage; max: number; title?: string }): JSX.Element {
  return (
    <BarRow
      cls={PROVIDER_CLASS[providerOf(model.model)] ?? 'other'}
      mono
      name={model.model}
      title={title}
      total={model.total}
      max={max}
    />
  )
}

/** Takes the models of whichever window is selected, not the whole-history projection (G3) */
export function ModelBars({ models }: { models: ModelUsage[] }): JSX.Element {
  const t = useDict()
  if (models.length === 0) return <div className="none">{t.token.noModelData}</div>
  const max = Math.max(...models.map((m) => m.total), 1)
  return (
    <div className="models">
      {models.map((m) => (
        <ModelRow key={`${m.side}:${m.model}`} model={m} max={max} />
      ))}
    </div>
  )
}
