import { useDict } from './language'
import { ChevronDown, RefreshCw, Search } from './icons'
import { useTrendChoice } from './TrendChoice'
import { barGap, useWindowLabel, TrendChoiceControl } from './TokenViz'
import { SIDE_BADGE, SIDE_CHIP_LABEL, SIDE_ORDER } from './side-badge'
import { agentTabs } from './AgentsPane'
import type { AgentSide } from '@shared/domain'
import { USAGE_WINDOWS } from '@shared/usage'
import { selectedCount, TREND_COUNTS, TREND_MODE_LABEL, type TrendMode } from '@shared/trend'

/**
 * The startup skeleton (specs agents-overview A4 family, projects-list A10–A13): what each dimension
 * renders before this launch's first snapshot. The page's real structure with its static labels, a
 * placeholder block in every data slot, and no interaction — `.sk-page` turns pointer events off
 * wholesale, so nothing here carries a handler.
 *
 * Placeholder widths and the chart's bar heights are fixed values, not random: the skeleton must
 * look the same on every launch, and staggered values are what keeps a column of placeholders
 * reading as "text of varying length will land here" rather than as a table rule.
 *
 * A placeholder standing in for a line of text must not decide its row's height — font metrics
 * differ per platform, so a pixel value measured on one OS shifts the fill on another (caught by
 * CI: the same anchors that were 0px here moved 2.5px on Linux). SkLine therefore pairs the block
 * with a zero-width space in the same inline context: the strut gives the row the current font's
 * own line box, identical to the text that will replace it, on every platform by construction.
 */

/** A placeholder block; width/height inline because each slot mirrors its own data's shape */
function Sk({ w, h, d }: { w: number; h: number; d?: number }): JSX.Element {
  return (
    <span
      className="sk-ph"
      style={{ width: w, height: h, animationDelay: d !== undefined ? `${d}s` : undefined }}
    />
  )
}

/** A placeholder for a line of text: the zero-width space is the strut that gives the row the real
 * font's line box (see the header note). Hard rule for `h`: at most ~0.75 of the line's font size —
 * an inline block taller than the platform font's ascent lifts the line box (Linux ascents run
 * ~0.93em), and a few tenths across several rows is exactly the 1px drift CI caught twice. */
function SkLine({ w, h, d }: { w: number; h: number; d?: number }): JSX.Element {
  return (
    <span className="sk-line">
      {'\u200B'}
      <Sk w={w} h={h} d={d} />
    </span>
  )
}

/** The trend chart's placeholder bar heights (%): one fixed shape, reproducible across launches */
const BARS = [
  18, 32, 24, 46, 38, 58, 42, 66, 50, 74, 60, 84, 68, 90, 72, 62, 78, 54, 70, 44, 58, 36, 48, 28,
  40, 52, 64, 46, 34, 26
]

/** The widths of a side card's figure and third line (its project count), and the rings of the sides that record
 * plan usage — a nominal count, so the fill keeps the card's height (plan-usage::REQ-010/AC-02). Total over AgentSide:
 * a list by position leaves a side past its end with no placeholder, and a width of undefined draws nothing without an
 * error */
const SIDE_WIDTHS: Record<AgentSide, { figure: number; line: number; rings: number }> = {
  claude: { figure: 58, line: 40, rings: 2 },
  codex: { figure: 46, line: 40, rings: 1 },
  grok: { figure: 50, line: 36, rings: 0 },
  antigravity: { figure: 52, line: 40, rings: 0 }
}

/** The side cards' static identity, derived from the side Record (complete by construction; the
 * figures and secondary rows are placeholders) */
const SIDES = SIDE_ORDER.map((s) => ({ cls: SIDE_BADGE[s].cls, label: SIDE_CHIP_LABEL[s], ...SIDE_WIDTHS[s] }))

/** The sidebar's placeholder rows: name widths staggered like real project names (A10) */
const ROW_WIDTHS = [128, 96, 142, 88, 150, 104, 120, 134, 92]

export function ProjectsSkeleton(): JSX.Element {
  const t = useDict()
  return (
    <>
      <aside className="side sk-page" aria-hidden="true">
        <div className="sh">
          <div className="sh-field">
            <Search size={13} />
            <input disabled placeholder={t.projects.searchPlaceholder} />
          </div>
        </div>
        <div className="opts">
          {/* The filter row's real occupants, inert: the dropdown trigger and the stale toggle */}
          <button type="button" className="dd-trigger" tabIndex={-1}>
            <span>{t.projects.filterAll}</span>
            <span className="chev">
              <ChevronDown size={11} />
            </span>
          </button>
          <label>
            <input type="checkbox" disabled />
            {t.projects.showStale}
          </label>
        </div>
        <div className="list">
          {ROW_WIDTHS.map((w, i) => (
            <div key={i} className="row">
              <span className="nm">
                <SkLine w={w} h={10} d={(i % 6) * 0.12} />
              </span>
              <span className="meta">
                <SkLine w={34} h={8} d={(i % 6) * 0.12} />
              </span>
              {/* The side-count badge's slot: the badge is a 17px rounded pill */}
              <span
                className="sk-ph"
                style={{
                  width: 26,
                  height: 17,
                  borderRadius: 9,
                  animationDelay: `${(i % 6) * 0.12}s`
                }}
              />
            </div>
          ))}
        </div>
      </aside>
      <section className="detail sk-page">
        {/* The scanning hint sits where the pick-a-project guidance will: with nothing to pick yet,
            that guidance would be false (A10) */}
        <div className="empty">
          <div className="big scan-spin">
            <RefreshCw size={26} />
          </div>
          <div className="scan-hint">{t.shell.scanning}</div>
        </div>
      </section>
    </>
  )
}

export function AgentsSkeleton(): JSX.Element {
  const t = useDict()
  const label = useWindowLabel()
  const { choice } = useTrendChoice()
  const selected = selectedCount(choice)
  // How far back `all` reaches is unknown until the scan lands
  const bars = selected === 'all' ? TREND_COUNTS[choice.trendUnit][0] : selected
  return (
    <div className="pane sk-page" aria-hidden="true">
      <header className="pane-head">
        {/* The hint shares the title's row so its disappearance causes no vertical shift (A4b) */}
        <div className="h1-row">
          <h1>Agents</h1>
          <span className="scan-hint">
            <RefreshCw size={12} />
            {t.shell.scanning}
          </span>
        </div>
        <div className="tot-row">
          {USAGE_WINDOWS.map((w, i) => (
            <div key={w} className="tot-c">
              <div className="k">{label(w)}</div>
              <div className="v">
                <SkLine w={[64, 44, 52, 52][i]} h={18} />
              </div>
            </div>
          ))}
        </div>
        {/* The composition bar's placeholder: .comp's own background is the placeholder grey, so the
            empty track is the placeholder; the legend line keeps the loaded legend's line box so the
            fill moves nothing below it (A4b) */}
        <div className="comp-block">
          <div className="comp" />
          <div className="comp-lg" style={{ alignItems: 'center' }}>
            <SkLine w={64} h={8} />
            <SkLine w={84} h={8} />
            <SkLine w={56} h={8} />
          </div>
        </div>
        <div className="stats">
          {SIDES.map((s) => (
            <div key={s.cls} className="stat">
              <div className="stat-top">
                <div className="stat-head">
                  {/* SkLine, not Sk: the loaded row carries the plan name or "not detected" at the row's own font
                      size, and the badge's smaller type alone gives the row a shorter line box off-platform */}
                  <div className="k">
                    <span className={`badge ${s.cls}`}>{s.label}</span>
                    <SkLine w={38} h={8} />
                  </div>
                  <div className="v">
                    <SkLine w={s.figure} h={13} />
                  </div>
                  <div className="s">
                    <SkLine w={s.line} h={8} />
                  </div>
                </div>
                {s.rings > 0 && (
                  <div className="quota">
                    <div className="quota-rings">
                      {Array.from({ length: s.rings }, (_, i) => (
                        <div key={i} className="quota-w">
                          <span className="quota-ring">
                            <Sk w={28} h={28} />
                          </span>
                          <span className="quota-name">
                            <SkLine w={22} h={7} />
                          </span>
                        </div>
                      ))}
                    </div>
                    <span className="quota-reset">
                      <SkLine w={56} h={7} />
                    </span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
        <nav className="tabs">
          {agentTabs(t).map(([key, label], i) => (
            <span key={key} className={`tab ${i === 0 ? 'on' : ''}`}>
              {label}
            </span>
          ))}
        </nav>
      </header>
      <div className="pane-body">
        <div className="grp-t trend-heading">
          <TrendChoiceControl choice={choice} disabled />
          <span className="seg">
            {(Object.keys(TREND_MODE_LABEL) as TrendMode[]).map((m, i) => (
              <button key={m} type="button" className={i === 0 ? 'on' : ''} tabIndex={-1}>
                {TREND_MODE_LABEL[m] ?? t.label.trendTotal}
              </button>
            ))}
          </span>
        </div>
        <div className="chart" style={{ gap: barGap(bars) }}>
          {/* Nominal heights: which amounts are labelled is unknown until the scan lands */}
          <div className="yaxis">
            {[0, 50, 100].map((at) => (
              <div key={at} className="ytick" style={{ bottom: `${at}%` }}>
                <span>
                  <Sk w={20} h={7} />
                </span>
              </div>
            ))}
          </div>
          {Array.from({ length: bars }, (_, i) => (
            <span
              key={i}
              className="sk-ph-bar"
              style={{ height: `${BARS[i % BARS.length]}%`, animationDelay: `${(i % 8) * 0.1}s` }}
            />
          ))}
        </div>
        <div className="xaxis">
          <Sk w={420} h={9} />
        </div>
        {/* minHeight on this and the title below: a placeholder bar is shorter than the text line
            box it stands in for, and the gap would shift everything under it on fill (A4b). The
            values are the measured loaded line boxes; the e2e anchor assertion re-measures them. */}
        <div className="legend">
          <SkLine w={72} h={9} />
          <SkLine w={64} h={9} />
          <SkLine w={90} h={9} />
        </div>
        {/* The row counts are nominal — how many models and projects there are is unknown until the scan lands (A4b) */}
        <div className="usage-lists">
          <UsageRowsPh cls="models" title={t.token.byModelIn(t.agents.byModel, label('all'))} names={[150, 120, 135, 100, 128]} />
          <UsageRowsPh cls="project-rows" title={t.token.byModelIn(t.agents.byProject, label('all'))} names={[70, 96, 84, 110, 62]} />
        </div>
      </div>
    </div>
  )
}

/** One of the two usage lists: its heading in words, as a column can wrap it onto a second line and the rows must not
 *  move on fill (A4b), its rows, and the empty cell of its fold line */
function UsageRowsPh({ cls, title, names }: { cls: string; title: string; names: number[] }): JSX.Element {
  return (
    <>
      <div className="grp-t">{title}</div>
      <div className={cls}>
        {names.map((w, i) => (
          <div key={i} className="m">
            <span className="nm2 mono">
              <SkLine w={w} h={9} d={i * 0.12} />
            </span>
            <span className="tr">
              <span
                className="sk-ph sk-ph-deep"
                style={{
                  display: 'block',
                  height: '100%',
                  width: `${[88, 64, 42, 20, 12][i]}%`,
                  borderRadius: 4,
                  animationDelay: `${i * 0.12}s`
                }}
              />
            </span>
            <span className="num">
              <SkLine w={40} h={9} d={i * 0.12} />
            </span>
          </div>
        ))}
      </div>
      <div className="usage-fold" />
    </>
  )
}
