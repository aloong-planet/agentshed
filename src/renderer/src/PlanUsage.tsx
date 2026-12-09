// A side card's plan usage (plan-usage): an energy orb per limit window with its name, and when the windows reset —
// one line under the orbs when every label reads the same, otherwise a label under each. The figures, labels and
// tooltips follow the display clock, so they change while the page shows with no scan (REQ-009/AC-02).
import { useEffect, useId, useState, type CSSProperties } from 'react'
import type { AgentSide, PlanUsage } from '@shared/domain'
import { useDisplayClock } from './DisplayClock'
import { useLanguage } from './language'
import { planUsageView } from './plan-usage-view'

export function PlanUsageOrbs({ usage, side }: { usage: PlanUsage; side: AgentSide }): JSX.Element | null {
  const now = useDisplayClock()
  const lang = useLanguage()
  const view = planUsageView(usage, side, now, lang)
  if (view.orbs.length === 0) return null
  // A window with no reset time has no label (REQ-006/AC-04); beside windows that carry one it keeps an empty line in its
  // place, since the row aligns on the labels' line and would otherwise set that window's orb a line lower (REQ-003/AC-01)
  const labelled = view.shared === undefined && view.orbs.some(o => o.label !== undefined)
  return (
    <div className="quota">
      <div className="quota-rings">
        {view.orbs.map((o) => (
          // Keyed by its window, so a later reading keeps each window's orb and moves its level rather than drawing it anew
          <div key={o.key} className="quota-w" title={o.tip}>
            <Orb id={`${side}:${o.key}`} left={o.left} notStarted={o.notStarted} />
            <span className="quota-name">{o.name}</span>
            {labelled && (o.label !== undefined
              ? <span className="quota-reset">{o.label}</span>
              : <span className="quota-blank" aria-hidden="true">{'\u200b'}</span>)}
          </div>
        ))}
      </div>
      {view.shared !== undefined && <span className="quota-reset">{view.shared}</span>}
    </div>
  )
}

/** The surface's height: above the ball's top when full, below its bottom when empty */
const surface = (left: number): number => -2 + (1 - left / 100) * 31
/** Bubbles as [x, radius, delay in seconds] */
const BUBBLES: ReadonlyArray<readonly [number, number, number]> = [[8, 1, 0], [15, 1.3, 1.1], [20, 0.9, 2.2]]

/** The share left each window's orb last showed, by side and window, for as long as the page's process lives: the orbs
 * leave with the agents page, and on its return each starts from there (REQ-008/AC-02) */
const lastShown = new Map<string, number>()

/**
 * The orb: liquid in the side colour clipped to the ball, standing at the share left, with that percentage inside.
 * Whether it falls from full is settled when it is first drawn and kept for its life (REQ-008/AC-02): on its window's
 * first drawing it falls, unless the window is not started, which is drawn full with no fall; drawn again on the page's
 * return it starts at the level it last showed, with no fall; and a later reading only moves the level. An empty orb
 * has no bubbles.
 */
function Orb({ id, left, notStarted }: { id: string; left: number; notStarted: boolean }): JSX.Element {
  const clip = `orb${useId().replace(/:/g, '')}`
  const [from] = useState(() => lastShown.get(id))
  const [falls] = useState(from === undefined && !notStarted)
  // Drawn first at the level it last showed, then, once that frame is painted, moved to the share left by the level's
  // transition
  const [moved, setMoved] = useState(from === undefined || from === left)
  useEffect(() => {
    if (moved) return
    const frame = requestAnimationFrame(() => setMoved(true))
    return () => cancelAnimationFrame(frame)
  }, [moved])
  useEffect(() => { lastShown.set(id, left) }, [id, left])
  const y = surface(moved || from === undefined ? left : from)
  return (
    <span className="orb">
      <svg width="28" height="28" viewBox="0 0 28 28">
        <defs>
          <clipPath id={clip}>
            <circle cx="14" cy="14" r="13" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clip})`}>
          <g className={falls ? 'orb-liquid' : 'orb-liquid orb-still'} style={{ transform: `translateY(${y.toFixed(2)}px)` }}>
            <rect className="orb-front orb-bob" x="-2" y="0" width="32" height="40" />
            {left > 0 && BUBBLES.map(([x, r, delay]) => (
              <circle key={x} className="orb-bubble" cx={x} cy="0" r={r}
                style={{ '--travel': `${(29 - y).toFixed(1)}px`, animationDelay: `${delay}s` } as CSSProperties} />
            ))}
          </g>
        </g>
        <circle className="orb-shell" cx="14" cy="14" r="13.25" />
        <text className="orb-pct" x="14" y="14.4" textAnchor="middle" dominantBaseline="middle">{left}%</text>
      </svg>
    </span>
  )
}
