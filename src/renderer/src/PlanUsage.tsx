// A side card's plan usage (plan-usage): a ring per limit window, its arc the share left, with its name, and when the
// windows reset — one line under the rings when every label reads the same, otherwise a label under each. The figures, labels and
// tooltips follow the display clock, so they change while the page shows with no scan (REQ-009/AC-02).
import { useEffect, useState } from 'react'
import type { AgentSide, PlanUsage } from '@shared/domain'
import { useDisplayClock } from './DisplayClock'
import { useLanguage } from './language'
import { planUsageView } from './plan-usage-view'

export function PlanUsageRings({ usage, side }: { usage: PlanUsage; side: AgentSide }): JSX.Element | null {
  const now = useDisplayClock()
  const lang = useLanguage()
  const view = planUsageView(usage, side, now, lang)
  if (view.rings.length === 0) return null
  // A window with no reset time has no label (REQ-006/AC-04); beside windows that carry one it keeps an empty line in its
  // place, since the row aligns on the labels' line and would otherwise set that window's ring a line lower (REQ-003/AC-01)
  const labelled = view.shared === undefined && view.rings.some(o => o.label !== undefined)
  return (
    <div className="quota">
      <div className="quota-rings">
        {view.rings.map((o) => (
          // Keyed by its window, so a later reading keeps each window's ring and moves its arc rather than drawing it anew
          <div key={o.key} className="quota-w" title={o.tip}>
            <Ring id={`${side}:${o.key}`} left={o.left} notStarted={o.notStarted} />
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

/** The arc's radius and its circumference, the length of a full ring */
const R = 12
const FULL = 2 * Math.PI * R
/** The arc's dash offset for a share left: 0 draws the full ring, the circumference none */
const offset = (left: number): string => (FULL * (1 - left / 100)).toFixed(2)

/** The share left each window's ring last showed, by side and window, for as long as the page's process lives: the
 * rings leave with the agents page, and on its return each starts from there (REQ-008/AC-02) */
const lastShown = new Map<string, number>()

/**
 * The ring: a track in the line colour and, over it, an arc in the side colour from the top clockwise whose length is
 * the share left, with that percentage inside. Whether it sweeps from full is settled when it is first drawn and kept
 * for its life (REQ-008/AC-02): on its window's first drawing it sweeps, unless the window is not started, which is drawn
 * full with no sweep; drawn again on the page's return it starts at the share it last showed, with no sweep; and a later
 * reading only moves the arc. A used-up window shows the track alone.
 */
function Ring({ id, left, notStarted }: { id: string; left: number; notStarted: boolean }): JSX.Element {
  const [from] = useState(() => lastShown.get(id))
  const [sweeps] = useState(from === undefined && !notStarted)
  // Drawn first at the share it last showed, then, once that frame is painted, moved to the share left by the arc's
  // transition
  const [moved, setMoved] = useState(from === undefined || from === left)
  useEffect(() => {
    if (moved) return
    const frame = requestAnimationFrame(() => setMoved(true))
    return () => cancelAnimationFrame(frame)
  }, [moved])
  useEffect(() => { lastShown.set(id, left) }, [id, left])
  const shown = moved || from === undefined ? left : from
  return (
    <span className="quota-ring">
      <svg width="28" height="28" viewBox="0 0 28 28">
        <circle className="quota-track" cx="14" cy="14" r={R} />
        {/* A round cap draws a dot even for no length, so an arc of none has butt caps and shows nothing */}
        <circle className={sweeps ? 'quota-arc' : 'quota-arc quota-arc-still'} cx="14" cy="14" r={R}
          strokeDasharray={`${FULL.toFixed(2)} ${FULL.toFixed(2)}`} strokeLinecap={shown > 0 ? 'round' : 'butt'}
          style={{ strokeDashoffset: offset(shown) }} />
        <text className="quota-pct" x="14" y="14.4" textAnchor="middle" dominantBaseline="middle">{left}%</text>
      </svg>
    </span>
  )
}
